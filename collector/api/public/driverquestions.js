/* DRIVERS › DRIVERS' QUESTIONS — what drivers say is wrong with their pay, and
   the settings of the page they say it on.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 6; api/driver_page_routes.js. A driver presses "This
   is wrong" beside a line of his own page and writes a few words. It lands here
   with a named person and a day to answer by, and he is told both.

   AN ANSWER CHANGES NO FIGURE. Correcting a trip, a toll or a charge is done
   where that money is kept, by whoever may do it there; the form says so before
   it saves, because the quiet mistake here is "answered, so it is fixed".

   THE LINE ITSELF (2026-12-28, RUN finding P19). Where the question is about a
   line of the driver's account, it is named here with its number and undone from
   here by whoever may record money; a line that is one part of a payslip or a
   cost links to the page that undoes all of it. A question is marked corrected
   when its line is, and an answer that promised a correction stays marked until
   then (api/question_line.js).

   Three tabs. The questions. The drivers' page: whether it is open, the one
   switch that opens it and who may sign in. The languages: every word of the
   page beside its translation, for the person who reads it and puts his name to
   it. The page (api/public/me) is off until an Owner turns it on. */
import { el, esc, panel, note, tableFrom, tabBar, glance, pageFoot, countOf, dayStr, pill, entity, fmt } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { whoField, input, area, choice, select } from './garage_ui.js';
import { sendCost, checkLine, reasonForm, whoName, mustRead, plainDays, aed, read, mayRecordCost, cap1 } from './cost_ui.js';
import { openUnder } from './recordcost.js';
import { submitEntry } from './deposit_core.js';
import { again, begin, closedPage, lead, monthWords, none, payLink } from './pay_ui.js';

const TABS = [{ id: 'list', label: 'Questions' }, { id: 'page', label: 'The drivers\u2019 page' }, { id: 'languages', label: 'Languages' }];
const mayRules = () => canDo('cost.policy');
const PART = { pay: 'His pay', trip: 'A trip', charging: 'Charging', toll: 'A toll', account: 'Advances and deductions', fine: 'A fine', payslip: 'A payslip', paper: 'His papers' };
const REASON = { amount: 'The amount is not right', not_mine: 'It is not his', missing: 'Something is missing', twice: 'It is counted twice', other: 'Something else' };
const LANG = { en: null, ar: 'written in Arabic', ur: 'written in Urdu' };
const act = (id, d, label, prime = false) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${d}" data-id="${esc(id)}">${esc(label)}</button>`;
const keep = (html) => `<div class="dim" data-fx="keep">${html}</div>`;

export async function renderDriverQuestions(root, param) {
  const tab = TABS.some((t) => t.id === param) ? param : 'list';
  root.innerHTML = ''; root.append(tabBar(TABS, tab, (id) => href('driver-questions', id === 'list' ? null : id))); const host = el('div', 'stack'); root.append(host);
  await (tab === 'page' ? thePage : tab === 'languages' ? theLanguages : theList)(host);
}

/* ── the questions ────────────────────────────────────────────────────── */
async function theList(root) {
  const at = await begin(root, '/api/driver-questions', 'The questions'); if (!at) return; const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Drivers\u2019 questions', shows: ['Every line a driver says is wrong, in his own words, with the figure he saw', 'Who answers it, and by which day', 'The answer he was given, and the day he read it'] }); return; }
  const redraw = again(() => theList(root), root); const t = d.totals; const open = d.rows.filter((r) => r.state !== 'answered'); const done = d.rows.filter((r) => r.state === 'answered');
  const [first] = open;
  lead(vHost, { claim: !open.length ? 'No driver is waiting for an answer.' : t.late ? `${countOf(t.late, 'answer')} ${t.late === 1 ? 'is' : 'are'} late.` : `${countOf(t.open, 'question')} from ${countOf(t.drivers, 'driver')} ${t.open === 1 ? 'waits' : 'wait'} for an answer.`,
    sub: 'Drivers ask from their own page. They were told who answers and by which day.' });
  glance(tilesHost, [
    { key: 'dq-open', label: 'Waiting for an answer', value: t.open, sub: t.open ? `from ${countOf(t.drivers, 'driver')}` : 'nobody is waiting' },
    { key: 'dq-late', label: 'Late', value: t.late, sub: t.late ? 'the day they were given has passed' : 'none' },
    { key: 'dq-next', label: 'First one due', value: first ? dayStr(first.answer_by) : null, na: first ? null : 'nothing is open', sub: first ? `${first.name}, with ${first.with}` : null },
    { key: 'dq-done', label: 'Answered', value: t.answered, sub: t.to_correct ? `${fmt(t.to_correct)} still to correct` : 'of the last 500' },
  ]);
  const line = (r) => `${esc(r.line_label)}${keep([PART[r.about], r.month ? monthWords(r.month) : r.line_day ? dayStr(r.line_day) : null].filter(Boolean).map(esc).join(', '))}${r.amount == null ? '' : keep(`he saw ${esc(aed(r.amount))}`)}`;
  /* The line on the account: what became of it, or where it is undone. */
  const mayUndo = canDo('cash.record');
  const to = (r) => (r.place ? `<a class="lnk" href="${esc(href(r.place.page, r.place.page === 'driver' ? r.ext_id : r.place.param || null, r.place.sub, r.place.page === 'pay-run' && r.month ? { key: { month: r.month } } : undefined))}">${esc(r.place.label)}</a>` : '');
  const stand = (r) => { const l = r.line; if (!l) return r.place ? keep(`kept on ${to(r)}`) : '';
    const which = `Entry ${l.entry_id} on their account: ${esc(aed(l.amount))}, ${esc(dayStr(l.on))}`;
    return l.corrected_by ? `<div data-fx="keep">${pill('corrected', 'ok')} <span class="dim">by ${esc(whoName(l.corrected_who))}, ${esc(dayStr(l.corrected_on))}: entry ${l.entry_id} is undone by entry ${l.corrected_by}</span></div>`
      : `${keep(which)}${r.outcome === 'will_correct' ? `<div data-fx="keep">${pill('still to correct', 'warn')}</div>` : ''}${l.why_not ? keep(`${esc(l.why_not)}${r.place ? ` Open ${to(r)}` : ''}`) : ''}`; };
  const undo = (r) => (r.line?.undo && mayUndo ? act(r.id, 'undo', 'Undo this line') : '');
  const press = (tb, rows) => tb.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = rows.find((x) => String(x.id) === b.dataset.id);
    openUnder(tb, b, (h, cancel) => (b.dataset.do === 'answer' ? answerForm(h, r, d, redraw, cancel) : b.dataset.do === 'undo' ? undoForm(h, r, redraw, cancel) : passForm(h, r, d, redraw, cancel))); });
  const words = (r) => `${esc(REASON[r.reason])}<div class="dq-note" dir="auto" data-fx="keep">${esc(r.note)}</div>${LANG[r.lang] ? keep(LANG[r.lang]) : ''}`;
  const p = panel('Waiting for an answer', null, 'dq-open'); root.append(p.panel);
  if (!open.length) p.body.append(note('Nothing is waiting.'));
  else {
    const tb = tableFrom(open, [
      { label: 'Driver', key: 'name', render: (r) => payLink(r, r.month) }, { label: 'Line', key: 'line_label', render: (r) => `${line(r)}${stand(r)}` }, { label: 'What he says', key: 'reason', render: words },
      { label: 'Asked', key: 'asked_on', render: (r) => esc(dayStr(r.asked_on)) },
      { label: 'Who answers', key: 'with', render: (r) => `${esc(r.with)}${r.passed_by ? keep(`passed on by ${esc(r.passed_by)}: ${esc(r.passed_why)}`) : ''}` },
      { label: 'Answer by', key: 'answer_by', render: (r) => `${esc(dayStr(r.answer_by))}${r.state === 'late' ? ` ${pill('late', 'warn')}` : ''}` },
      { label: 'Action', render: (r) => (mayRecordCost() || undo(r) ? `<div class="g-acts">${mayRecordCost() ? `${act(r.id, 'answer', 'Answer', true)}${act(r.id, 'pass', 'Pass on')}` : ''}${undo(r)}</div>` : none('you may read these')) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'dq' });
    press(tb, open);
    p.body.append(tb);
  }
  const l = panel('Answered', null, 'dq-done'); root.append(l.panel);
  if (!done.length) l.body.append(note('No question has been answered yet.'));
  else { const rows = [...done].reverse(); const tb = tableFrom(rows, [
    { label: 'Driver', key: 'name', render: (r) => payLink(r, r.month) }, { label: 'Line', key: 'line_label', render: (r) => `${line(r)}${stand(r)}` }, { label: 'What he said', key: 'reason', render: words },
    { label: 'Answer', key: 'answer', render: (r) => `${esc(d.outcomes.find((o) => o.code === r.outcome)?.label)}<div class="dq-note" dir="auto" data-fx="keep">${esc(r.answer)}</div>` },
    { label: 'Answered by', key: 'answered_on', render: (r) => `${esc(r.answered_by)}${keep(esc(dayStr(r.answered_on)))}` }, { label: 'He read it', key: 'seen_on', render: (r) => (r.seen_on ? esc(dayStr(r.seen_on)) : none('not yet')) },
    ...(done.some(undo) ? [{ label: 'Action', render: (r) => (undo(r) ? `<div class="g-acts">${undo(r)}</div>` : none('nothing to do')) }] : [])], { cards: true, cardLead: 'name', sortable: true, sortId: 'dq-done' }); press(tb, rows); l.body.append(tb); }
  root.append(mustRead('An answer changes no figure. Where the driver is right, undo the line first, here or where that money is kept, and then answer.', 'depnote'));
  pageFoot({ basis: 'Written by drivers on their own page. The amount is the one he saw when he asked, and it may have moved since.', colophon: [countOf(d.rows.length, 'question'), 'Dubai time'] }, root);
}
function undoForm(host, r, done, cancel) {
  const l = r.line; const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(`Undo entry ${l.entry_id}: ${l.label}, ${aed(l.amount)}, ${dayStr(l.on)}`)));
  f.append(el('p', 'cap', 'A second line undoes it, on the same day. Both stay on the account. The driver is not told by this: answer the question after it.'));
  const why = input(f, 'What was wrong with it', { key: 'why', hint: 'For example: another driver, or counted twice.' }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Undo this line', cancel, missing: () => [why.value.trim().length < 3 ? 'Say what was wrong with it.' : null].filter(Boolean),
    ask: async (x) => { const out = await submitEntry({ reverses_id: l.entry_id, amount: l.amount, note: why.value.trim(), entered_by: x.by, question_id: r.id }, { commit: x.dry_run === false }); return out.error ? { ok: false, error: out.error } : { ok: true, ...out }; },
    show: (box, out) => box.append(note(plainDays(out.sentence))), done });
}
function answerForm(host, r, d, done, cancel) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(`${r.name}: ${r.line_label}`)));
  const stands = r.line && !r.line.corrected_by; const o = choice(f, 'Your answer', d.outcomes.filter((x) => x.code !== 'corrected' || !stands), { key: 'outcome', ...(r.line?.corrected_by ? { value: 'corrected' } : {}) }); const a = area(f, 'What he will read', { key: 'answer', hint: 'He reads this on his phone, exactly as you write it. Do not name another driver.' }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Send the answer', cancel, missing: () => [o.value ? null : 'Say whether the line is right or he is.', a.value.trim().length < 5 ? 'Write the answer he will read.' : null].filter(Boolean),
    ask: (x) => sendCost('/api/driver-questions/answer', { ...x, id: r.id, outcome: o.value, answer: a.value.trim() }), show: (box, out) => box.append(note(plainDays(out.sentence))), done });
}
function passForm(host, r, d, done, cancel) {
  let to = null;
  const x = reasonForm(host, { title: `Pass ${r.name}\u2019s question on`, hint: `It is with ${r.with}. The new person has a new day to answer by, and the driver is told both.`, save: 'Pass it on', done, cancel, send: (b) => sendCost('/api/driver-questions/pass', { ...b, id: r.id, to: to.value }) });
  to = select(x.who, 'Who answers it', [{ code: '', label: 'Choose a person' }, ...d.supervisors.filter((s) => whoName(s) !== r.with).map((s) => ({ code: s, label: whoName(s) }))], { key: 'to' }); whoField(x.who);
}

/* ── the drivers' page ────────────────────────────────────────────────── */
async function thePage(root) {
  const at = await begin(root, '/api/driver-page', 'The settings of the drivers\u2019 page'); if (!at) return; const { vHost, tilesHost, d } = at; const s = d.setting; const redraw = again(() => thePage(root), root);
  lead(vHost, { claim: d.open ? 'The drivers\u2019 page is open.' : 'The drivers\u2019 page is closed.', sub: d.open ? `It is at /me on this address. A driver signs in with a code sent to his phone, and sees only himself.` : d.why_not });
  glance(tilesHost, [
    { key: 'dp-open', label: 'The switch', value: s.open ? 'On' : 'Off', sub: s.on ? `${whoName(s.set_by)}, ${dayStr(s.on)}: ${s.why}` : 'never turned on' },
    { key: 'dp-list', label: 'On the list to try it', value: d.listed, sub: s.audience === 'everyone' ? 'not used: every driver may sign in' : 'only these can sign in' },
    { key: 'dp-in', label: 'Signed in', value: d.signed_in, sub: 'drivers with a phone signed in now' },
    { key: 'dp-with', label: 'Who answers', value: s.answers_by ? whoName(s.answers_by) : null, na: s.answers_by ? null : 'nobody is named yet', sub: s.answers_by ? `within ${countOf(s.answer_days, 'day')}` : null },
  ]);
  const w = panel(s.open ? 'Turn it off, or change how it works' : 'Turn it on', null, 'dp-switch'); root.append(w.panel);
  w.body.append(mustRead('Drivers can open the page when three things are true: this switch is on, pay by driver is shown, and staff have to sign in. While staff do not have to sign in, anybody with this address could open the office\u2019s own pages, so it stays closed.', 'depnote'));
  if (!d.may_switch) w.body.append(note('Only an Owner who is signed in can turn it on or off.'));
  else {
    const f = el('div', 'depform g-form'); w.body.append(f);
    const on = choice(f, 'The drivers\u2019 page', [{ code: 'on', label: 'On' }, { code: 'off', label: 'Off' }], { value: s.open ? 'on' : 'off', key: 'open' }); const aud = choice(f, 'Who can sign in', [{ code: 'listed', label: 'Only drivers on the list below' }, { code: 'everyone', label: 'Every driver whose number is his alone' }], { value: s.audience, key: 'audience' });
    const g = el('div', 'g-grid'); f.append(g); const by = select(g, 'Who answers their questions', [{ code: '', label: 'Choose a person' }, ...d.supervisors.map((x) => ({ code: x, label: whoName(x) }))], { value: s.answers_by || '', key: 'answers_by' }); const days = input(g, 'Days to answer in', { value: String(s.answer_days), mode: 'numeric', key: 'answer_days' }); const why = input(f, 'Why', { key: 'why' });
    checkLine(f, { check: 'See what it will do', save: 'Save it', missing: () => [why.value.trim().length < 3 ? 'Say why, in a few words.' : null, on.value === 'on' && !by.value ? 'Choose who answers their questions.' : null].filter(Boolean),
      ask: (x) => sendCost('/api/driver-page/setting', { ...x, open: on.value === 'on', audience: aud.value, answers_by: by.value || null, answer_days: days.value, why: why.value.trim() }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw });
  }
  const p = panel('Who can sign in', 'A driver signs in with the number the company holds for him. Where two drivers have one number, neither can.', 'dp-people'); root.append(p.panel);
  let list; try { list = await read('/api/driver-page/people'); } catch (e) { if (e?.name === 'WithheldError') throw e; p.body.append(note(`The list of drivers could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return;
  if (list.shown === false) { p.body.append(mustRead(esc(list.why), 'depnote')); foot(root, []); return; }
  const rows = list.people; const stuck = rows.filter((r) => !r.can);
  p.body.append(el('p', 'cap', `${esc(countOf(rows.length - stuck.length, 'driver'))} could sign in. ${esc(countOf(stuck.length, 'driver'))} could not, and the list says why.`));
  const t = tableFrom([...rows].sort((a, b) => Number(b.listed) - Number(a.listed) || a.name.localeCompare(b.name)), [
    { label: 'Driver', key: 'name', render: (r) => entity('driver', r.ext_id, r.name) }, { label: 'Category', key: 'category', render: (r) => (r.category ? esc(cap1(r.category)) : none('none set')) },
    { label: 'His number', key: 'number', render: (r) => (r.number ? `<span class="mono">${esc(r.number)}</span>` : none('none he can use')) },
    { label: 'Can he sign in', key: 'can', render: (r) => (r.can ? 'Yes' : `No${keep(esc(r.why_not))}`) },
    { label: 'Charging account', key: 'wallet', render: (r) => (r.wallet ? 'Matched' : none('not matched')) },
    { label: 'Last opened it', key: 'last_seen', render: (r) => (r.last_seen ? esc(dayStr(r.last_seen)) : none('not signed in')) },
    { label: 'On the list', key: 'listed', render: (r) => (mayRules() ? `<div class="g-acts">${r.listed ? 'Yes ' : ''}${act(r.person_id, r.listed ? 'off' : 'on', r.listed ? 'Take him off' : 'Put him on')}</div>` : r.listed ? 'Yes' : none('no')) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'dp' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = rows.find((x) => String(x.person_id) === b.dataset.id); const allowed = b.dataset.do === 'on';
    openUnder(t, b, (h, cancel) => { const f = el('div', 'depform g-form'); h.append(f); f.append(el('p', 'g-formhead', esc(allowed ? `Put ${r.name} on the list` : `Take ${r.name} off the list`))); whoField(f);
      checkLine(f, { check: 'See what it will do', save: 'Save it', cancel, ask: (x) => sendCost('/api/driver-page/person', { ...x, person_ids: [r.person_id], allowed }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw }); }); });
  p.body.append(t); foot(root, [countOf(rows.length, 'driver')]);
}
const foot = (root, colophon) => pageFoot({ basis: 'Numbers come from HR\u2019s list and the platforms, the same ones the cash reminders use. Only the last two digits are shown here.', colophon: [...colophon, 'Dubai time'] }, root);

/* ── the languages ────────────────────────────────────────────────────── */
async function theLanguages(root) {
  const at = await begin(root, '/api/driver-page', 'The languages'); if (!at) return; const { vHost, tilesHost, d } = at; const redraw = again(() => theLanguages(root), root);
  const { WORDS } = await import('./driver_words.js'); if (!root.isConnected) return; const others = d.languages.filter((l) => l.code !== 'en'); const shown = others.filter((l) => l.shown); const all = Object.keys(WORDS.en).length;
  lead(vHost, { claim: shown.length ? `Drivers can read their page in English${shown.length > 1 ? ', Arabic and Urdu' : ` and ${shown[0].english}`}.` : 'Drivers read their page in English only.', sub: 'Arabic and Urdu were prepared by a computer and not checked by a person yet. Each stays hidden until somebody who reads it has read every word and is named here.' });
  glance(tilesHost, others.map((l) => ({ key: `dl-${l.code}`, label: l.english, value: l.shown ? 'Shown' : 'Hidden', sub: l.shown ? `read by ${whoName(l.checked_by)}, ${dayStr(l.on)}${l.stale.length ? `. ${countOf(l.stale.length, 'sentence')} changed since` : ''}` : l.checked_by ? `taken off on ${dayStr(l.on)}` : 'not checked by a person yet' })));
  for (const l of others) {
    const p = panel(`${l.english}: ${countOf(all, 'sentence')} to read`, null, `dl-${l.code}`); root.append(p.panel);
    if (l.stale.length) p.body.append(mustRead(`${esc(countOf(l.stale.length, 'sentence'))} changed after ${esc(whoName(l.checked_by))} read them. Drivers see those in English until they are read again.`, 'depnote'));
    if (!mayRules()) p.body.append(note('Showing a language to drivers needs another permission.'));
    else {
      const f = el('div', 'depform g-form'); p.body.append(f);
      if (l.shown && !l.stale.length) { const h = el('div'); const x0 = reasonForm(h, { title: `Hide ${l.english} from drivers`, hint: 'Drivers who used it see English.', save: 'Hide it', cancel: () => redraw(), done: redraw, send: (x) => sendCost('/api/driver-page/language', { ...x, lang: l.code, shown: false }) }); whoField(x0.who); f.replaceWith(h); }
      else {
        const who = input(f, `Who read the ${l.english} words`, { key: `who-${l.code}`, hint: 'The name of the person. It is kept with the words he read.' }); const r = choice(f, `Has he read every sentence below?`, [{ code: 'yes', label: 'Yes, all of them, and they are right' }, { code: 'no', label: 'Not yet' }], { key: `read-${l.code}` }); whoField(f);
        checkLine(f, { check: 'See what it will do', save: `Show ${l.english} to drivers`, missing: () => [who.value.trim().length < 2 ? 'Type the name of the person who read it.' : null, r.value === 'yes' ? null : 'It can be shown when every sentence has been read.'].filter(Boolean),
          ask: (x) => sendCost('/api/driver-page/language', { ...x, lang: l.code, shown: true, checked_by: who.value.trim(), read_all: r.value === 'yes' }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw });
      }
    }
    const box = el('details', 'dq-words'); box.dataset.fx = 'keep'; box.innerHTML = `<summary>Read the ${esc(l.english)} words beside the English</summary>`; p.body.append(box);
    box.addEventListener('toggle', () => { if (box.open && !box.querySelector('table')) { const st = new Set(l.stale); box.append(tableFrom(Object.keys(WORDS.en).map((k) => ({ k, en: WORDS.en[k], to: WORDS[l.code][k] })), [
      { label: 'English', key: 'en', render: (x) => `${esc(x.en)}${st.has(x.k) ? ` ${pill('changed since', 'warn')}` : ''}` }, { label: l.english, key: 'to', render: (x) => `<div class="dq-word" dir="${l.dir}" lang="${l.code}">${esc(x.to)}</div>` }], { cards: true, cardLead: 'en' })); } });
  }
  root.append(mustRead('Figures and dates are the same in every language. A word in brackets such as {date} is where the page puts one: it must stay as it is.', 'depnote'));
  pageFoot({ basis: 'What a person read is kept word for word. A sentence changed later is shown in English until somebody reads it again.', colophon: [countOf(all, 'sentence')] }, root);
}
