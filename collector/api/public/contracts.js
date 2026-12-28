/* DRIVERS › CONTRACTS — what is on file for each driver, and what is missing.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; api/work_routes.js. Five facts that leave, end
   of service and the salary bank file all stand on: the day he joined, his basic
   wage, the leave he had left when leave was first recorded here, his worker
   number and his bank account. Typed once here, counted once a second person has
   approved it, and never changed: a new line replaces the one before.

   A NUMBER OF HIS IS TYPED AND NEVER SHOWN AGAIN. The page gets the last four and
   nothing more, whoever is reading. Accounts stay closed until signing in is
   required for everybody, whatever is switched on in Pay rules. */
import { el, esc, panel, note, tableFrom, statement, glance, pageFoot, countOf, dayStr, entity, fmt, andList } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { whoField, input, select, digits, today } from './garage_ui.js';
import { defaultRecorder } from './deposit_core.js';
import { aed, sendCost, checkLine, checksList, reasonForm, whoName, mayApprove, mayRecordCost, mustRead, plainDays, asked } from './cost_ui.js';
import { openUnder, nameForm } from './recordcost.js';
import { again, begin, closedPage, lead, none } from './pay_ui.js';
import { recordHref } from './driver_record_ui.js';

const mayType = () => canDo('drivers.categorise');
const btn = (d, id, label, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${d}" data-id="${id}">${label}</button>`;
const ends = (v) => (v ? `ends in ${esc(v)}` : none('missing'));

export async function renderContracts(root) {
  const who = /^\d{1,9}$/.test(asked().get('person') || '') ? asked().get('person') : null;
  const at = await begin(root, `/api/pay/contracts${who ? `?person=${who}` : ''}`, 'What is on file'); if (!at) return;
  const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Contracts', steps: false, shows: ['The day each driver joined, his basic wage and the leave he had left', 'The last four of his worker number and of his bank account', 'What is missing for whom, and the form to type it'] }); return; }
  const redraw = again(() => renderContracts(root), root); const here = d.people.filter((p) => !p.left); const lack = here.filter((p) => p.missing.length); const count = (k) => here.filter((p) => p.missing.includes(k)).length;
  const top = d.kinds.filter((k) => here.some((p) => p.missing.includes(k.code))).map((k) => ({ ...k, n: count(k.code) })).sort((a, b) => b.n - a.n); const most = top.filter((k) => k.n === top[0].n).map((k) => `${k.label[0].toLowerCase()}${k.label.slice(1)}`);
  lead(vHost, { claim: !here.length ? 'No driver is on the company\u2019s plans yet.' : !lack.length ? `Everything is on file for all ${countOf(here.length, 'driver')}.` : `Something is missing for ${fmt(lack.length)} of ${countOf(here.length, 'driver')}.`,
    sub: top.length ? `Missing most often: ${andList(most)}, ${most.length > 1 ? 'each ' : ''}for ${countOf(top[0].n, 'driver')}. Until it is typed, what depends on it is shown as missing and never as zero.` : here.length ? null : 'A driver comes on this list when HR sets his category.' });
  glance(tilesHost, [
    { key: 'ct-all', label: 'Drivers the company pays', value: here.length, sub: 'by their category today', href: href('driver-category') },
    { key: 'ct-join', label: 'Without the day he joined', value: count('joined'), sub: 'no leave and no end of service without it' },
    { key: 'ct-wage', label: 'Without a basic wage', value: count('basic_wage'), sub: 'end of service is worked out on it' },
    { key: 'ct-wait', label: 'Waiting for a second person', value: d.waiting.length + d.company_waiting.length, sub: d.waiting.length + d.company_waiting.length ? 'they count once approved' : 'nothing waits' },
  ]);
  if (d.sheet_waiting) { const w = d.sheet_waiting; root.append(mustRead(`<b>A driver sheet with ${countOf(w.drivers, 'driver')} waits for a second person</b>, loaded by ${esc(whoName(w.entered_by))} on ${esc(dayStr(w.entered_on))}. Its facts are not in the lists below yet. <a class="lnk" href="${esc(href('driver-sheet'))}">Open the sheet</a>`, 'c-says')); }
  if (d.waiting.length) waitingPanel(root, d, redraw);
  form(root, d, who, redraw);
  onFile(root, d);
  if (d.history?.length) history(root, d);
  company(root, d, redraw);
  pageFoot({ basis: 'Typed from the contract, the labor card and the bank\u2019s letter. No platform tells us any of it.', colophon: [countOf(here.length, 'driver'), 'Whole account and worker numbers are never shown'] }, root);
}

/* MANY AT ONCE (2026-12-28): 26 lines were 26 forms, each opened, named and
   sent. An approver ticks the lines, or all of them, and answers once; the
   server takes all of the ticked ones or none (api/work_routes.js answerMany). */
function waitingPanel(root, d, redraw) {
  const p = panel('Waiting for a second person', 'Whoever typed it cannot approve it.', 'contracts-wait'); root.append(p.panel);
  /* Signed in, own lines have no box. A name chosen on a shared screen is not the reader's: the next one there may be the second person, and the server refuses own lines anyway. */
  const me = defaultRecorder(); const own = (r) => !!me && String(me).toLowerCase() === String(r.entered_by).toLowerCase(); const ticked = new Set(); const may = mayApprove();
  const t = tableFrom(d.waiting, [
    ...(may ? [{ label: 'Tick', key: 'tick', render: (r) => (own(r) ? none('typed by you') : `<label class="pay-tick"><input type="checkbox" data-tick="${r.id}" aria-label="${esc(`${r.name}, ${r.label}`)}"></label>`) }] : []),
    { label: 'Driver', key: 'name', render: (r) => (r.ext_id ? entity('driver', r.ext_id, r.name) : `<a class="lnk" href="${esc(recordHref(r.person_id))}">${esc(r.name)}</a>`) }, { label: 'What', key: 'label' }, { label: 'What was typed', key: 'value', render: (r) => esc(plainDays(r.value)) },
    { label: 'Where it is written', key: 'note', render: (r) => `<span data-fx="keep">${esc(r.note)}</span>` }, { label: 'Typed by', key: 'entered_by', render: (r) => `${esc(whoName(r.entered_by))}<div class="dim" data-fx="keep">${esc(dayStr(r.entered_on))}</div>` },
    { label: 'Action', render: (r) => (may ? `<div class="g-acts">${btn('approve', r.id, 'Approve', true)}${btn('refuse', r.id, 'Turn down')}</div>` : none('needs another permission')) }], { cards: true, cardLead: 'name' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = d.waiting.find((x) => String(x.id) === b.dataset.id); const what = `${r.name}: ${r.label[0].toLowerCase()}${r.label.slice(1)}, ${plainDays(r.value)}`;
    openUnder(t, b, (host, cancel) => (b.dataset.do === 'approve' ? nameForm(host, { title: `Approve ${what}`, save: 'Approve', send: (x) => sendCost('/api/pay/contract/answer', { ...x, id: r.id, answer: 'approve' }), done: redraw, cancel })
      : whoField(reasonForm(host, { title: `Turn down ${what}`, save: 'Turn it down', send: (x) => sendCost('/api/pay/contract/answer', { ...x, id: r.id, answer: 'refuse' }), done: redraw, cancel }).who))); });
  const can = d.waiting.filter((r) => !own(r));
  if (may && can.length > 1) {
    const bar = el('div', 'depactions ct-many'); const host = el('div'); const says = el('span', 'cap'); says.setAttribute('role', 'status'); const shut = () => { host.innerHTML = ''; };
    const all = el('button', 'btn', `Tick all ${fmt(can.length)}`); const yes = el('button', 'btn primary', 'Approve the ticked'); const nope = el('button', 'btn', 'Turn down the ticked'); for (const b of [all, yes, nope]) b.type = 'button';
    const boxes = () => [...t.querySelectorAll('input[data-tick]')]; const words = () => { const people = new Set(d.waiting.filter((r) => ticked.has(r.id)).map((r) => r.person_id)).size; return `${countOf(ticked.size, 'line')} of ${countOf(people, 'driver')}`; };
    const tell = () => { shut(); yes.disabled = nope.disabled = !ticked.size; says.textContent = ticked.size ? `${words()} ticked` : 'Nothing is ticked'; all.textContent = ticked.size === can.length ? 'Untick all' : `Tick all ${fmt(can.length)}`; };
    all.onclick = () => { const on = ticked.size !== can.length; ticked.clear(); if (on) for (const r of can) ticked.add(r.id); for (const b of boxes()) b.checked = ticked.has(Number(b.dataset.tick)); tell(); };
    t.addEventListener('change', (ev) => { const b = ev.target.closest('input[data-tick]'); if (!b) return; if (b.checked) ticked.add(Number(b.dataset.tick)); else ticked.delete(Number(b.dataset.tick)); tell(); });
    yes.onclick = () => { shut(); nameForm(host, { title: `Approve ${words()}`, save: 'Approve them', cancel: shut, done: redraw, send: (x) => sendCost('/api/pay/contract/answer', { ...x, ids: [...ticked], answer: 'approve' }) }); };
    nope.onclick = () => { shut(); whoField(reasonForm(host, { title: `Turn down ${words()}`, save: 'Turn them down', cancel: shut, done: redraw, send: (x) => sendCost('/api/pay/contract/answer', { ...x, ids: [...ticked], answer: 'refuse' }) }).who); };
    bar.append(all, yes, nope, says); p.body.append(bar, host); tell();
  }
  p.body.append(t);
}

/* What each kind asks for. The words of the number boxes say it is not kept in
   sight, so nobody types it a second time to see it. */
const ASKS = {
  joined: (g) => { const a = input(g, 'The day he joined', { type: 'date', max: today(), key: 'from_day', hint: 'The first day of his contract.' }); return { miss: () => (a.value ? null : 'Choose the day.'), body: () => ({ from_day: a.value }) }; },
  basic_wage: (g) => { const v = input(g, 'Basic wage a month (AED)', { mode: 'decimal', key: 'amount', hint: 'Without housing, transport or any other allowance.' }); const a = input(g, 'From this day', { type: 'date', key: 'from_day' }); return { miss: () => [digits(v.value) ? null : 'Type the basic wage.', a.value ? null : 'Choose the day it starts.'].filter(Boolean).join(' ') || null, body: () => ({ amount: v.value.trim(), from_day: a.value }) }; },
  leave_left: (g) => { const v = input(g, 'Days of annual leave he had left', { mode: 'decimal', key: 'amount', hint: '0 is an answer.' }); const a = input(g, 'At the end of this day', { type: 'date', max: today(), key: 'from_day' }); return { miss: () => [digits(v.value) == null ? 'Type the days.' : null, a.value ? null : 'Choose the day.'].filter(Boolean).join(' ') || null, body: () => ({ amount: v.value.trim(), from_day: a.value }) }; },
  unpaid_before: (g) => { const v = input(g, 'Days without pay since he joined', { mode: 'decimal', key: 'amount', hint: 'They do not count as service.' }); const a = input(g, 'Up to this day', { type: 'date', max: today(), key: 'from_day' }); return { miss: () => [digits(v.value) == null ? 'Type the days.' : null, a.value ? null : 'Choose the day.'].filter(Boolean).join(' ') || null, body: () => ({ amount: v.value.trim(), from_day: a.value }) }; },
  worker_no: (g) => { const v = input(g, 'Worker number', { key: 'number', hint: '14 digits, on his labor card. Only the last four are shown after this.' }); v.autocomplete = 'off'; return { miss: () => (v.value.trim() ? null : 'Type the number.'), body: () => ({ number: v.value }) }; },
  bank_account: (g) => { const v = input(g, 'His account (IBAN)', { key: 'number', hint: 'AE and 21 digits. Only the last four are shown after this.' }); v.autocomplete = 'off'; const c = input(g, 'His bank\u2019s code', { key: 'route_code', mode: 'numeric', hint: '9 digits. The bank gives it.' }); return { miss: () => [v.value.trim() ? null : 'Type the account.', c.value.trim() ? null : 'Type the bank\u2019s code.'].filter(Boolean).join(' ') || null, body: () => ({ number: v.value, route_code: c.value }) }; },
};
function form(root, d, who, redraw) {
  const p = panel('Type what his papers say', 'One fact at a time. It counts once a second person has approved it.', 'contracts-form'); root.append(p.panel);
  if (!mayType()) { p.body.append(note('You can read this page. Typing a fact needs another permission.')); return; }
  p.body.append(mustRead(`Many drivers at once? <a class="lnk" href="${esc(href('driver-sheet'))}">Load them from one Excel</a>.`, 'depnote'));
  const f = el('div', 'depform g-form'); p.body.append(f); const g0 = el('div', 'g-grid'); f.append(g0);
  /* The drivers of the list below, and not every record on file: a link from a line
     of it must always open the form with him in it. */
  const two = new Map(); for (const x of d.people) two.set(x.name, (two.get(x.name) || 0) + 1);
  const person = select(g0, 'Driver', [{ code: '', label: 'Choose a driver' }, ...d.people.map((x) => ({ code: x.person_id, label: two.get(x.name) > 1 ? `${x.name} (record ${x.person_id})` : x.name }))], { value: who || '', key: 'person' }); const kinds = d.kinds.filter((k) => d.bank_shown || !k.number); const kind = select(g0, 'What you are typing', kinds, { value: 'joined', key: 'kind' });
  const g = el('div', 'g-grid'); f.append(g); let part = null; const draw = () => { g.innerHTML = ''; part = ASKS[kind.value](g); }; kind.addEventListener('change', draw); draw();
  const n = input(f, 'Where it is written', { key: 'note', hint: 'Such as his contract, or the letter of his bank. Never a number here: a note is shown whole.' }); whoField(f);
  checkLine(f, { check: 'Check it', save: 'Send it for approval', asks: { same_account: ['Both are paid into that account', { same_account: true }] },
    missing: () => [person.value ? null : 'Choose the driver.', part.miss(), n.value.trim().length < 3 ? 'Say where it is written.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/pay/contract', { ...m, person_id: Number(person.value), kind: kind.value, note: n.value.trim(), ...part.body() }), show: (box, o) => box.append(note(plainDays(o.sentence)), checksList(o.checks || [])), done: redraw });
  if (!d.bank_shown) p.body.append(mustRead(`${esc(d.bank_why)} ${esc(d.bank_when)}`, 'depnote'));
}

function onFile(root, d) {
  const p = panel('What is on file', `Leave is recorded in this app from ${dayStr(d.record_from)}. For a driver who joined before that, the days he had left are typed once.`, 'contracts-list'); root.append(p.panel);
  if (!d.people.length) { p.body.append(note('No driver is on the company\u2019s plans yet.')); return; }
  p.body.append(tableFrom(d.people, [
    { label: 'Driver', key: 'name', render: (r) => `${r.ext_id ? entity('driver', r.ext_id, r.name) : `<a class="lnk" href="${esc(recordHref(r.person_id))}">${esc(r.name)}</a>`}<div class="dim" data-fx="keep">${esc(r.left ? `left on ${dayStr(r.left)}` : r.fleet_name || '')}</div>` },
    { label: 'Joined', key: 'joined', render: (r) => (r.joined ? esc(dayStr(r.joined)) : `${none('missing')}${r.paid_to ? `<div class="dim" data-fx="keep">he was paid for his service up to ${esc(dayStr(r.paid_to))} and came back</div>` : ''}`) },
    { label: 'Basic wage', key: 'basic_wage', num: true, render: (r) => (r.basic_wage == null ? none('missing') : `${esc(aed(r.basic_wage))}${r.basic_from === 'pay_rules' ? '<div class="dim" data-fx="keep">his salary on Pay rules</div>' : ''}`) },
    { label: 'Leave he had left', key: 'leave_left', render: (r) => (r.leave_left ? `${esc(`${Number(r.leave_left.days).toLocaleString('en-US', { maximumFractionDigits: 1 })} ${Number(r.leave_left.days) === 1 ? 'day' : 'days'}`)}<div class="dim" data-fx="keep">${esc(dayStr(r.leave_left.day))}</div>` : r.needs_leave_left ? none('missing') : r.joined ? none('not needed') : none('missing')) },
    ...(d.bank_shown ? [{ label: 'Worker number', key: 'worker_no', render: (r) => ends(r.worker_no) }, { label: 'Bank account', key: 'bank_account', render: (r) => (r.bank_account ? `${ends(r.bank_account.last4)}<div class="dim" data-fx="keep">bank code ${esc(r.bank_account.route_code)}</div>` : none('missing')) }] : []),
    { label: 'Still to type', key: 'missing', sortValue: (r) => r.missing.length, render: (r) => (r.missing.length ? `<span data-fx="keep">${esc(r.missing_words)}</span><div class="g-acts"><a class="btn g-act" href="${href('contracts', null, null, { person: r.person_id })}">Type it</a></div>` : 'nothing') },
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'contracts' }));
}
function history(root, d) {
  const p = panel(`Everything typed for ${d.history[0].name}`, 'The newest approved line counts. Nothing is deleted.', 'contracts-history'); root.append(p.panel);
  p.body.append(tableFrom(d.history, [{ label: 'What', key: 'label' }, { label: 'What was typed', key: 'value', render: (r) => esc(plainDays(r.value)) }, { label: 'Where it is written', key: 'note', render: (r) => `<span data-fx="keep">${esc(r.note)}</span>` },
    { label: 'Where it stands', key: 'state', render: (r) => `${esc({ agreed: 'Counts', waiting: 'Waits for a second person', 'turned down': 'Turned down' }[r.state])}<div class="dim" data-fx="keep">${esc(r.refused_by ? `${whoName(r.refused_by)}: ${r.refused_why}` : r.approved_by ? `typed by ${whoName(r.entered_by)}, approved by ${whoName(r.approved_by)}` : `typed by ${whoName(r.entered_by)}`)}</div>` }], { cards: true, cardLead: 'label' }));
}

function company(root, d, redraw) {
  const p = panel('The company\u2019s own line in the salary bank file', 'The file the bank reads has one line for each driver and one for the company.', 'contracts-company'); root.append(p.panel);
  if (!d.bank_shown) { p.body.append(note(`${d.bank_why} ${d.bank_when}`)); return; }
  const c = d.company; p.body.append(c ? statement([{ label: 'Employer number', value: c.employer_no, note: 'From the ministry' }, { label: 'The company\u2019s bank code', value: c.route_code }, { label: 'Reference', value: c.reference || 'none', note: `Typed by ${whoName(c.entered_by)}, approved by ${whoName(c.approved_by)}` }]) : note('Nothing is on file, so no bank file can be made.', 'warn'));
  for (const w of d.company_waiting) {
    const box = el('div', 'g-form'); p.body.append(box); box.append(mustRead(`Waiting: employer number ${esc(w.employer_no)}, bank code ${esc(w.route_code)}, typed by ${esc(whoName(w.entered_by))} from ${esc(w.note)}.`, 'depnote')); const host = el('div');
    if (mayApprove()) { const row = el('div', 'depactions'); const a = el('button', 'btn primary', 'Approve'); a.type = 'button'; const r = el('button', 'btn', 'Turn down'); r.type = 'button'; row.append(a, r); box.append(row, host); const shut = () => { host.innerHTML = ''; };
      a.onclick = () => { shut(); nameForm(host, { title: 'Approve the company\u2019s line', save: 'Approve', send: (x) => sendCost('/api/pay/contract/answer', { ...x, company_id: w.id, answer: 'approve' }), done: redraw, cancel: shut }); };
      r.onclick = () => { shut(); whoField(reasonForm(host, { title: 'Turn down the company\u2019s line', save: 'Turn it down', send: (x) => sendCost('/api/pay/contract/answer', { ...x, company_id: w.id, answer: 'refuse' }), done: redraw, cancel: shut }).who); }; }
  }
  if (!mayRecordCost() || d.company_waiting.length) return;
  const row = el('div', 'g-next'); p.body.append(row); const open = el('button', 'btn', c ? 'Change it' : 'Type it'); open.type = 'button'; row.append(open);
  open.onclick = () => { row.innerHTML = ''; const f = el('div', 'depform g-form'); row.append(f); const g = el('div', 'g-grid'); f.append(g);
    const e = input(g, 'Employer number', { key: 'employer_no', hint: '13 digits, on the establishment card.' }); const r = input(g, 'The company\u2019s bank code', { key: 'route_code', mode: 'numeric', hint: '9 digits.' }); const t = input(g, 'Reference, if the bank wants one', { key: 'reference', hint: 'At most 35 characters.' }); const n = input(g, 'Where it is written', { key: 'note' }); whoField(f);
    checkLine(f, { check: 'Check it', save: 'Send it for approval', cancel: () => { row.innerHTML = ''; row.append(open); }, missing: () => [e.value.trim() ? null : 'Type the employer number.', r.value.trim() ? null : 'Type the bank code.', n.value.trim().length < 3 ? 'Say where it is written.' : null].filter(Boolean),
      ask: (m) => sendCost('/api/pay/contract/company', { ...m, employer_no: e.value, route_code: r.value, reference: t.value.trim() || null, note: n.value.trim() }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw }); };
}
