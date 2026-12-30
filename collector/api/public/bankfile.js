/* THE SALARY BANK FILE, on the Pay run page — made from an approved run, given to
   the bank by a person, and what the bank answered.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; api/bank_file_routes.js; the layout is
   src/pay/bank_layout.js. A panel and not a page of its own: it is the step
   between "approved" and "paid", so it stands between those two on the run.

   All or nothing: whoever has no worker number, no bank code or a wrong account
   stops the whole file, and the panel names him before anybody presses. Closed
   with the reason until signing in is required, because the file holds every
   driver's account. */
import { el, esc, panel, note, tableFrom, statement, countOf, dayStr, fmt } from './ui.js';
import { href } from './data.js';
import { whoField, input, area, select, today } from './garage_ui.js';
import { aed, read, sendCost, checkLine, whoName, mayRecordCost, mustRead, plainDays } from './cost_ui.js';
import { near, none, dayOf } from './pay_ui.js';

const contractLink = (id, name) => `<a class="lnk" href="${esc(href('contracts', null, null, { person: id }))}">${esc(name)}</a>`;
const say = (box, o) => box.append(note(plainDays(o.sentence)));
const opener = (host, words, draw, prime = true) => { const w = el('div'); const b = el('button', `btn${prime ? ' primary' : ''}`, esc(words)); b.type = 'button'; w.append(b); host.append(w); b.onclick = () => { w.innerHTML = ''; const f = el('div', 'depform g-form'); w.append(f); draw(f, () => { w.innerHTML = ''; w.append(b); }); }; };

export async function bankPanel(host, run, redraw) {
  const p = panel('The salary bank file', 'One file for the bank, with a line for each driver to be paid. Making it moves no money.', 'run-bank'); host.append(p.panel);
  let d; try { d = await read(`/api/pay/bank-file?run=${run.id}`); } catch (e) { if (e?.name === 'WithheldError') { p.panel.remove(); return; } p.body.append(note(`The bank file could not be read: ${e.message}`, 'err')); return; }
  if (!p.panel.isConnected) return;
  if (d.shown === false) { p.body.append(note(d.why), mustRead(esc(d.opens_when), 'depnote')); return; }
  p.body.append(mustRead(`The layout is from ${esc(d.guide.name)}. <b>That guide is from ${esc(d.guide.year)}</b>, and no newer one was found on ${esc(dayStr(d.guide.read_on))}. Ask the bank for its current format before the first real file. <a class="lnk" href="${esc(d.guide.url)}" target="_blank" rel="noopener">The guide</a>`, 'depnote'));
  if (d.sums && d.people.length) {
    const s = d.sums; const more = s.paid || s.accepted;
    p.body.append(statement([{ label: 'To transfer in this run', value: aed(s.run) }, s.paid ? { label: 'Less already recorded as paid', value: aed(-s.paid), note: countOf(s.paid_drivers, 'driver') } : null, s.accepted ? { label: 'Less accepted by the bank', value: aed(-s.accepted), note: countOf(s.accepted_drivers, 'driver') } : null, { label: 'In the next file', value: aed(s.file), kind: 'total', note: `${countOf(d.people.length, 'driver')}${more ? '' : '. The whole run, to the fils'}` }]));
    const who = d.stops.filter((x) => x.run_person_id); const co = d.stops.filter((x) => x.company);
    if (d.stops.length) {
      p.body.append(note(`No file can be made yet. ${[who.length ? `${countOf(who.length, 'driver')} ${who.length === 1 ? 'stops' : 'stop'} it` : null, co.length ? 'the company\u2019s own line is not ready' : null].filter(Boolean).join(', and ')}. Nobody is left out to make the rest go through.`, 'warn'));
      const id = new Map(d.people.map((x) => [x.run_person_id, x.person_id]));
      p.body.append(tableFrom([...co, ...who], [{ label: 'Who', key: 'name', render: (x) => (x.company ? `<a class="lnk" href="${esc(href('contracts'))}">${esc(x.name)}</a>` : contractLink(id.get(x.run_person_id), x.name)) }, { label: 'What is wrong', key: 'wrong', render: (x) => `<span data-fx="keep">${x.wrong.map(esc).join('<br>')}</span>` }], { cards: true, cardLead: 'name' }));
    } else if (mayRecordCost()) make(p.body, d, run, redraw); else p.body.append(note('Making the file needs another permission.'));
    everyLine(p.body, d);
  } else if (d.why_not) p.body.append(note(d.why_not));
  for (const f of [...d.files].reverse()) file(p.body, d, f, redraw);
}

function make(host, d, run, redraw) {
  const last = d.files.at(-1) || null; const row = el('div', 'g-next'); host.append(row);
  opener(row, last ? 'Make another file' : 'Make the file', (f, back) => {
    f.append(el('p', 'g-formhead', last ? `File ${fmt(last.file_no)} of this run was made by ${esc(whoName(last.made_by))} on ${esc(dayOf(last.made_at))}.` : `${esc(countOf(d.people.length, 'driver'))}, ${esc(near(d.sums.file))}.`)); const g = el('div', 'g-grid'); f.append(g);
    const who = last && d.rejected ? select(g, 'Who is in it', [{ code: 'rejected', label: `Only the ${fmt(d.rejected)} the bank rejected` }, { code: 'everybody', label: 'Everybody still to be paid' }], { value: 'rejected', key: 'who' }) : null;
    const why = last ? input(g, 'Why another file is needed', { key: 'why' }) : null; whoField(f);
    checkLine(f, { self: false, check: 'See what it holds', save: 'Make it', cancel: back, asks: { ask_not_sent: ['What has no answer was never sent to the bank', { not_sent: true }] }, missing: () => (why && why.value.trim().length < 3 ? ['Say why another file is needed.'] : []),
      ask: (m) => sendCost('/api/pay/bank-file', { ...m, run_id: run.id, who: who ? who.value : 'everybody', why: why ? why.value.trim() : null }), show: say, done: redraw });
  }, !last);
}
function everyLine(host, d) {
  const w = el('details', 'g-more'); w.append(el('summary', null, `The ${esc(countOf(d.people.length, 'line'))} of the next file`)); host.append(w);
  w.append(tableFrom(d.people, [{ label: 'Driver', key: 'name', render: (x) => contractLink(x.person_id, x.name) }, { label: 'Fixed pay', key: 'fixed', num: true, render: (x) => aed(x.fixed) }, { label: 'Variable pay', key: 'variable', num: true, render: (x) => aed(x.variable) }, { label: 'Days', key: 'days', num: true, render: (x) => `${fmt(x.days)}${x.unpaid_days ? `<div class="dim" data-fx="keep">${esc(countOf(x.unpaid_days, 'day'))} without pay</div>` : ''}` },
    { label: 'Worker number', key: 'worker_no', render: (x) => (x.worker_no ? `ends in ${esc(x.worker_no)}` : none('missing')) }, { label: 'Account', key: 'bank_account', render: (x) => (x.bank_account ? `ends in ${esc(x.bank_account)}` : none('missing')) }], { cards: true, cardLead: 'name', foot: { fixed: aed(d.people.reduce((a, x) => a + x.fixed, 0)), variable: aed(d.people.reduce((a, x) => a + x.variable, 0)) } }));
  w.append(mustRead('A salary is fixed pay. A share, tips and what is left of a salary after deductions are as the run transfers them: a driver paid by share has no fixed pay, so all of his is variable. Ask the bank whether it wants that another way.', 'depnote'));
}
function file(host, d, f, redraw) {
  const yes = f.lines.filter((l) => l.answer === 'accepted'); const no = f.lines.filter((l) => l.answer === 'rejected'); const quiet = f.lines.filter((l) => !l.answer);
  const box = el('section', 'bank-file'); box.dataset.file = f.file_no; host.append(box);
  box.append(el('h4', null, `File ${fmt(f.file_no)}: ${esc(countOf(f.people, 'driver'))}, ${esc(aed(f.total))}`), mustRead(`Made by ${esc(whoName(f.made_by))} on ${esc(dayOf(f.made_at))} at ${esc(f.made_at.slice(11))}.${f.why ? ` Reason: ${esc(f.why)}.` : ''} ${mayRecordCost() ? `<a class="lnk" href="/api/pay/bank-file/text?id=${f.id}" download>Download it for the bank</a>. It holds whole accounts, so keep it nowhere else.` : ''}`, 'depnote'));
  box.append(note(quiet.length === f.lines.length ? 'The bank\u2019s answer is not recorded yet.' : `The bank accepted ${countOf(yes.length, 'driver')}${no.length ? ` and rejected ${countOf(no.length, 'driver')}` : ''}.${quiet.length ? ` ${countOf(quiet.length, 'driver')} ${quiet.length === 1 ? 'has' : 'have'} no answer yet.` : ''}`, no.length ? 'warn' : quiet.length ? null : 'ok'));
  if (no.length) { box.append(tableFrom(no, [{ label: 'Rejected', key: 'name', render: (x) => contractLink(x.person_id, x.name) }, { label: 'What the bank said', key: 'answer_why', render: (x) => `<span data-fx="keep">${esc(x.answer_why)}</span>` }, { label: 'Not paid', key: 'amount', num: true, render: (x) => `${aed(x.amount)}${x.next === 'undo' ? `<div class="dim" data-fx="keep">recorded as paid on ${esc(dayStr(x.paid_on))}: undo his line</div>` : ''}` }, { label: 'Answered', key: 'answered_on', render: (x) => esc(dayStr(x.answered_on)) }], { cards: true, cardLead: 'name', foot: { amount: aed(no.reduce((a, x) => a + x.amount, 0)) } }));
    if (no.some((x) => x.next === 'another_file')) box.append(el('p', 'cap', 'Put right on Contracts what the bank said. Then make another file for them.'));
    if (no.some((x) => x.next === 'undo')) box.append(mustRead('Put right on Contracts what the bank said. Who is recorded as paid can be in no other file: undo his line below, and he comes in the next run of the month.', 'depnote')); }
  if (!mayRecordCost()) return; const row = el('div', 'g-next'); box.append(row);
  opener(row, 'Type or load the bank\u2019s answer', (g, back) => answer(g, back, f, redraw), !yes.length && !no.length);
}
function answer(f, back, file, redraw) {
  const quiet = file.lines.filter((l) => !l.answer).length;
  const g = el('div', 'g-grid'); f.append(g); const on = input(g, 'Day the bank answered', { type: 'date', value: today(), max: today(), key: 'answered_on' });
  const how = select(g, 'How it answered', [...(quiet ? [{ code: 'all', label: quiet === file.lines.length ? 'It accepted everybody' : `It accepted the other ${fmt(quiet)}` }] : []), { code: 'one', label: 'One driver at a time' }, { code: 'list', label: 'With a list or a file' }], { value: quiet ? 'all' : 'one', key: 'how' }); const h = el('div'); f.append(h); let part = null;
  const draw = () => { h.innerHTML = '';
    if (how.value === 'all') { part = { miss: () => null, body: () => ({ all_accepted: true }) }; return; }
    if (how.value === 'one') { const k = el('div', 'g-grid'); h.append(k); const p = select(k, 'Driver', file.lines.map((l) => ({ code: l.id, label: `${l.name}, ${aed(l.amount)}` })), { value: file.lines[0].id, key: 'line' }); const a = select(k, 'The answer', [{ code: 'rejected', label: 'Rejected' }, { code: 'accepted', label: 'Accepted' }], { value: 'rejected', key: 'answer' }); const w = input(k, 'What the bank said', { key: 'why', hint: 'Needed when he is rejected. No account number in it.' });
      part = { miss: () => (a.value === 'rejected' && w.value.trim().length < 3 ? 'Type what the bank said.' : null), body: () => ({ rows: [{ id: Number(p.value), answer: a.value, why: w.value.trim() || null }] }) }; return; }
    const t = area(h, 'The list', { key: 'list', hint: 'One driver on a line: his worker number or account, then accepted or rejected, then the reason. The columns can be split by a comma, a semicolon or a tab.' }); t.maxLength = 200000; t.rows = 6;
    const u = input(h, 'Or load it from a file', { type: 'file', key: 'file' }); u.accept = '.csv,.txt,text/csv,text/plain'; u.onchange = async () => { const x = u.files?.[0]; if (x) { t.value = (await x.text()).slice(0, 200000); t.dispatchEvent(new Event('input', { bubbles: true })); } };
    part = { miss: () => (t.value.trim() ? null : 'Paste the list or choose the file.'), body: () => ({ list: t.value }) }; };
  how.addEventListener('change', draw); draw(); whoField(f);
  checkLine(f, { check: 'See what it records', save: 'Record it', cancel: back, missing: () => [on.value ? null : 'Choose the day.', part.miss()].filter(Boolean), ask: (m) => sendCost('/api/pay/bank-file/answers', { ...m, file_id: file.id, answered_on: on.value, ...part.body() }), show: say, done: redraw });
}
