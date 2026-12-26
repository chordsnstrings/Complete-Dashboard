/* FINANCE › END OF SERVICE — what builds up for each driver, one month of it as
   a cost, and what is paid to those who left.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; api/service_routes.js; the sum is
   src/pay/service.js. The law owes a driver who leaves a number of days of his
   basic wage for every year he served. It is owed from the day he has served one
   whole year, so it is a cost of the months it builds up in, not of the month he
   goes.

   THREE TABS. What builds up, with the months in the cost book; who left and what
   he was paid; and the rules of the law for this and for leave, each with where
   it was read. Until the company's adviser confirms them the page says so, on
   every tab. A driver without a joining date or a basic wage is named with what
   is missing and is in no total. */
import { el, esc, panel, note, tableFrom, statement, glance, tabBar, pageFoot, countOf, dayStr, entity, fmt } from './ui.js';
import { href } from './data.js';
import { T } from './terms.js';
import { canDo } from './access.js';
import { whoField, input, select, digits, today } from './garage_ui.js';
import { aed, sendCost, checkLine, checksList, reasonForm, whoName, mayApprove, mayRecordCost, mustRead, plainDays } from './cost_ui.js';
import { openUnder, nameForm } from './recordcost.js';
import { again, begin, closedPage, lead, near, none, monthWords } from './pay_ui.js';

const TABS = [['build', 'What builds up'], ['left', 'Who left'], ['rules', 'The rules']];
const btn = (d, id, label, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${d}" data-id="${id}">${label}</button>`;
/* Under his name and not under the number: a number's cell does not wrap, and the
   words ran past the edge at 390. */
const lacks = (r) => (r.missing_words ? `<div class="dim" data-fx="keep">missing: ${esc(r.missing_words)}</div>` : '');
const adviser = (c) => (c?.whole ? `Rules confirmed by ${esc(c.adviser)} on ${esc(dayStr(c.confirmed_on))}.` : `<b>To be confirmed by the company\u2019s adviser.</b> ${c ? 'A rule changed after he confirmed them.' : 'The rules were read from the text of the law, not from advice.'} <a class="lnk" href="${href('end-of-service', 'rules')}">The rules, and where each was read</a>.`);
const opener = (host, words, draw, prime = true) => { const w = el('div'); const b = el('button', `btn${prime ? ' primary' : ''}`, esc(words)); b.type = 'button'; w.append(b); host.append(w); b.onclick = () => { w.innerHTML = ''; const f = el('div', 'depform g-form'); w.append(f); draw(f, () => { w.innerHTML = ''; w.append(b); }); }; };

export async function renderEndOfService(root, param = null) {
  const tab = TABS.some(([k]) => k === param) ? param : 'build'; const tabs = tabBar(TABS.map(([id, label]) => ({ id, label })), tab, (id) => href('end-of-service', id === 'build' ? null : id));
  const at = await begin(root, tab === 'rules' ? '/api/pay/work-rules' : '/api/pay/service', 'End of service'); if (!at) return; const redraw = again(() => renderEndOfService(root, param), root);
  if (tab === 'rules') { rules(root, at, tabs, redraw); return; }
  if (at.d.shown === false) { root.append(tabs); await closedPage(root, at, at.d, { title: T.END_OF_SERVICE, steps: false, shows: ['What each driver would be owed if he left today, and what is missing for whom', 'Each month\u2019s cost, as one total in the cost book', 'What a driver who left is owed, and what he was paid'], still: `The rules of the law it goes by name nobody, and <a class="lnk" href="${href('end-of-service', 'rules')}">can be read now</a>.` }); return; }
  (tab === 'left' ? left : build)(root, at, tabs, redraw);
}

/* ── 1 · what builds up ─────────────────────────────────────────────────── */
function build(root, { vHost, tilesHost, d }, tabs, redraw) {
  const t = d.totals; const lack = d.people.filter((p) => p.missing.length); const last = d.months[0] || null; const R = d.rules;
  lead(vHost, { claim: !t.people ? 'No driver is on the company\u2019s plans yet.' : !t.known ? `End of service cannot be worked out yet: something is missing for all ${countOf(t.people, 'driver')}.` : t.known === t.under ? `Nobody would be owed end of service today: ${t.known === 1 ? 'the one driver counted has' : `none of the ${fmt(t.known)} drivers counted has`} not served a whole year.` : `If everybody left today, ${near(t.owed)} of end of service would be owed to ${countOf(t.known - t.under, 'driver')}.`,
    sub: [t.under && t.known !== t.under ? `${countOf(t.under, 'driver')} ${t.under === 1 ? 'has' : 'have'} not served a whole year, so nothing is owed yet.` : null, lack.length ? `${countOf(lack.length, 'driver')} ${lack.length === 1 ? 'is' : 'are'} not in it: the day he joined or his basic wage is not on file.` : null].filter(Boolean).join(' ') || null });
  glance(tilesHost, [
    { key: 'es-owed', label: 'Built up to today', value: t.known ? near(t.owed) : null, na: t.known ? null : 'nobody can be counted yet', sub: t.known ? `${countOf(t.known - t.under, 'driver')}${t.under ? `; ${fmt(t.under)} more ${t.under === 1 ? 'has' : 'have'} not served a year` : ''}` : null },
    { key: 'es-month', label: `In ${monthWords(d.today)} so far`, value: t.known ? near(t.this_month) : null, na: t.known ? null : 'nobody can be counted yet', sub: 'what this month has added so far' },
    { key: 'es-rec', label: 'Last month recorded', value: last ? monthWords(last.month) : null, na: last ? null : 'none yet', sub: last ? `${aed(last.cost)}${last.counted ? '' : ', waits for a second person'}` : 'so it is in no month\u2019s cost' },
    { key: 'es-miss', label: 'Drivers not counted', value: lack.length, sub: lack.length ? 'something is not on file' : d.people.length ? 'everybody is counted' : 'there is nobody to count', href: href('contracts') },
  ]);
  root.append(tabs); root.append(mustRead(adviser(d.confirmed), 'depnote'));
  month(root, d, redraw); months(root, d, redraw);
  const p = panel('Each driver', `The end of service he would be owed if ${dayStr(d.today)} were his last day. Leave he did not use would come on top.`, 'service-people'); root.append(p.panel);
  if (!d.people.length) p.body.append(note('A driver comes on this list when HR sets his category.'));
  else p.body.append(tableFrom(d.people, [
    { label: 'Driver', key: 'name', render: (r) => `${entity('driver', r.ext_id, r.name)}<div class="dim" data-fx="keep">${esc(r.joined ? `joined ${dayStr(r.joined)}` : '')}</div>${lacks(r)}` },
    { label: 'Owed today', key: 'amount', num: true, render: (r) => (r.amount == null ? none('missing') : r.under ? `${none('nothing yet')}<div class="dim" data-fx="keep">a whole year on ${esc(dayStr(r.year_on))}</div>` : `<b>${esc(aed(r.amount))}</b>${r.capped ? '<div class="dim" data-fx="keep">at the most the law allows</div>' : ''}`) },
    { label: 'Days served', key: 'days', num: true, render: (r) => (r.days == null ? none('missing') : `${fmt(r.days)}${r.unpaid ? `<div class="dim" data-fx="keep">after ${esc(countOf(r.unpaid, 'day'))} without pay</div>` : ''}`) },
    { label: 'Days of wage', key: 'wage_days', num: true, render: (r) => (r.wage_days == null ? none('missing') : fmt(r.wage_days, 2)) }, { label: 'Basic wage', key: 'basic_wage', num: true, render: (r) => (r.basic_wage == null ? none('missing') : aed(r.basic_wage)) },
    { label: 'This month', key: 'this_month', num: true, render: (r) => (r.this_month == null ? none('missing') : r.this_month ? aed(r.this_month) : none('nothing')) },
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'service', foot: { amount: aed(t.owed), this_month: aed(t.this_month) } }));
  const said = d.people.filter((r) => r.not_said).length; if (said) p.body.append(mustRead(`For ${esc(countOf(said, 'driver'))} who joined before ${esc(dayStr(d.record_from))}, nobody typed the days without pay he had before that day, so none are taken off here. If one had some, type them on <a class="lnk" href="${href('contracts')}">Contracts</a> and his amount comes down.`, 'depnote'));
  const o = panel('How it is counted', null, 'service-rule'); root.append(o.panel);
  o.body.append(statement([{ label: 'Each of the first years', value: `${fmt(R.first_days)} days`, note: `Of his basic wage, for the first ${fmt(R.first_years)} years. A part of a year counts by the day` }, { label: 'Each year after', value: `${fmt(R.after_days)} days`, note: 'Of his last basic wage, by the day too' }, { label: 'When his wage goes up', value: 'all his years', note: 'Every year before is counted again at the new wage, so the month of a raise costs more' }, { label: 'Before one whole year', value: 'nothing', note: 'It starts to be owed on the day the year is complete, and that month carries all of it' }, { label: 'At most', value: `${fmt(R.most_years)} years`, note: 'Of his basic wage. The law says of his wage, which can be more' }, { label: 'Days without pay', value: 'left out', note: 'Unpaid leave, absence, and sick days past the paid ones' }]));
  foot(root, d);
}
/* ── a month of it, in the cost book ────────────────────────────────────── */
function month(root, d, redraw) {
  const n = d.next; const p = panel(d.months.length ? `Record ${n.month_name}` : 'Record the first month', 'One total for the whole company goes into the cost book. The amounts for each driver stay on this page.', 'service-month'); root.append(p.panel);
  if (n.why_not) { p.body.append(note(n.why_not)); return; }
  if (!mayRecordCost()) { p.body.append(note('You can read this page. Recording a month needs another permission.')); return; }
  const f = el('div', 'depform g-form'); p.body.append(f);
  const pick = d.choices ? select(f, 'Which month is the first', d.choices.map((c) => ({ code: c.month, label: c.name })), { value: n.month, key: 'month', hint: 'What had built up before it is shown, and is in no month\u2019s cost. After it, the months are recorded in order.' }) : null; whoField(f);
  checkLine(f, { check: 'See what it costs', save: 'Record it', ask: (m) => sendCost('/api/pay/service/month', { ...m, month: pick ? pick.value : n.month }), done: redraw,
    show: (box, o) => { box.append(note(plainDays(o.sentence)), statement([...(d.months.length ? [{ label: 'Had built up at the end of the month before', value: aed(o.opening) }, o.found ? { label: 'Had built up before, for drivers not counted until now', value: aed(o.found), note: 'In no month\u2019s cost' } : null] : [{ label: 'Had built up before it', value: aed(o.opening + o.found), note: 'In no month\u2019s cost' }]), ...(o.leave_paid ? [{ label: 'Built up in this month', value: aed(Math.round((o.cost - o.leave_paid) * 100) / 100), note: 'With anything paid that was not what he was owed' }, { label: 'Leave not used, paid to those who left', value: aed(o.leave_paid), note: 'It builds up in no month, so it is a cost of the month it is paid in' }] : []), { label: 'The month\u2019s cost', value: aed(o.cost), kind: 'total', note: o.leave_paid ? null : 'What built up in this month' }, o.settled ? { label: 'Less what was paid to those who left', value: aed(-o.settled) } : null, { label: 'Built up at the end of the month', value: aed(o.closing), kind: 'total' }]));
      if (o.lacks?.length) { const ul = el('ul', 'c-checks'); ul.innerHTML = o.lacks.slice(0, 12).map((x) => `<li class="look" data-fx="keep">${esc(x.name)}: ${esc(x.words)} not on file</li>`).join('') + (o.without > 12 ? `<li class="look" data-fx="keep">and ${fmt(o.without - 12)} more</li>` : ''); box.append(el('p', 'cap', 'Not in this month:'), ul); } } });
}
function months(root, d, redraw) {
  if (!d.months.length) return;
  const p = panel('Months recorded', 'Each starts where the one before it ended.', 'service-months'); root.append(p.panel); const top = d.months[0].id;
  const t = tableFrom(d.months, [
    { label: 'Month', key: 'month', render: (m) => esc(m.month_name) }, { label: 'The month\u2019s cost', key: 'cost', num: true, render: (m) => `<b>${esc(aed(m.cost))}</b>` }, { label: 'Paid to those who left', key: 'settled', num: true, render: (m) => (m.settled ? aed(m.settled) : none('nobody')) }, { label: 'Built up at its end', key: 'closing', num: true, render: (m) => aed(m.closing) },
    { label: 'Drivers', key: 'people', num: true, render: (m) => `${fmt(m.people)}${m.without ? `<div class="dim" data-fx="keep">without ${esc(countOf(m.without, 'driver'))}</div>` : ''}` },
    { label: 'Where it stands', key: 'counted', render: (m) => `${m.counted ? 'In the Income Statement' : 'Waits for a second person'}<div class="dim" data-fx="keep">${esc(`recorded by ${whoName(m.recorded_by)}, ${dayStr(m.recorded_on)}`)}</div>` },
    { label: 'Action', render: (m) => (!mayApprove() ? none('needs another permission') : !m.cost_entry_id ? (m.id === top ? `<div class="g-acts">${btn('undo', m.id, 'Undo')}</div>` : none('it came to nothing')) : `<div class="g-acts">${m.counted ? '' : btn('approve', m.id, 'Approve', true) + btn('refuse', m.id, 'Turn down')}${m.counted && m.id === top ? btn('undo', m.id, 'Undo') : m.counted ? none('undo the later month first') : ''}</div>`) }], { cards: true, cardLead: 'month' });
  acts(t, d.months, 'month_id', (m) => `end of service for ${m.month_name}, ${aed(m.cost)}`, redraw); p.body.append(t);
}
/* The three answers a recorded line can get, the same for a month and a payment. */
function acts(t, rows, key, words, redraw) {
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = rows.find((x) => String(x.id) === b.dataset.id); const w = words(r); const to = (path, more) => (x) => sendCost(path, { ...x, [key]: r.id, ...more });
    openUnder(t, b, (host, cancel) => (b.dataset.do === 'approve' ? nameForm(host, { title: `Approve ${w}`, save: 'Approve', send: to('/api/pay/service/answer', { answer: 'approve' }), done: redraw, cancel })
      : whoField(reasonForm(host, b.dataset.do === 'refuse' ? { title: `Turn down ${w}`, save: 'Turn it down', send: to('/api/pay/service/answer', { answer: 'refuse' }), done: redraw, cancel } : { title: `Undo ${w}`, hint: 'The line stays on the list as undone.', save: 'Undo it', send: to('/api/pay/service/undo', {}), done: redraw, cancel }).who))); });
}

/* ── 2 · who left ───────────────────────────────────────────────────────── */
function left(root, { vHost, tilesHost, d }, tabs, redraw) {
  const L = d.leavers; const open = L.filter((p) => !p.payment); const late = open.filter((p) => p.late); const known = open.filter((p) => p.total != null); const sum = known.reduce((a, p) => a + p.total, 0);
  lead(vHost, { claim: !L.length ? `Nobody has left since ${dayStr(d.record_from)}.` : !open.length ? `Everybody who left has his payment recorded.` : known.length ? `${near(sum)} is owed to ${countOf(known.length, 'driver')} who left.` : `${countOf(open.length, 'driver')} left, and what is owed cannot be worked out yet.`,
    sub: [late.length ? `${countOf(late.length, 'driver')} ${late.length === 1 ? 'is' : 'are'} past the ${fmt(d.rules.within)} days the law gives to pay.` : null, open.length - known.length ? `${countOf(open.length - known.length, 'driver')} ${open.length - known.length === 1 ? 'is' : 'are'} not in that number: something is not on file.` : null].filter(Boolean).join(' ') || (L.length ? null : 'A driver comes here when Category says Cancelled, with his last working day.') });
  tilesHost.remove(); root.append(tabs); root.append(mustRead(adviser(d.confirmed), 'depnote'));
  const p = panel('Who left', `Since ${dayStr(d.record_from)}. He is paid within ${fmt(d.rules.within)} days of his last working day.`, 'service-left'); root.append(p.panel);
  if (!L.length) p.body.append(note('Nobody is on this list.'));
  else {
    const t = tableFrom(L, [
      { label: 'Driver', key: 'name', render: (r) => `${entity('driver', r.ext_id, r.name)}<div class="dim" data-fx="keep">last day ${esc(dayStr(r.last_day))}</div>${lacks(r)}` },
      { label: 'End of service', key: 'service_amount', num: true, render: (r) => (r.service_amount == null ? none('missing') : r.under ? `${aed(0)}<div class="dim" data-fx="keep">he had not served a whole year</div>` : aed(r.service_amount)) },
      { label: 'Leave he did not use', key: 'leave_amount', num: true, render: (r) => (r.leave_amount == null ? none('missing') : `${aed(r.leave_amount)}<div class="dim" data-fx="keep">${esc(`${Number(r.leave_days).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${r.leave_days === 1 ? 'day' : 'days'}`)}</div>`) }, { label: 'Owed in all', key: 'total', num: true, render: (r) => (r.total == null ? none('missing') : `<b>${esc(aed(r.total))}</b>`) },
      { label: 'To be paid by', key: 'pay_by', render: (r) => (r.payment ? `${esc({ agreed: 'Paid', waiting: 'Recorded, waits for a second person' }[r.payment.state])}${r.payment.last_day === r.last_day ? '' : `<div class="dim" data-fx="keep">for a last day of ${esc(dayStr(r.payment.last_day))}. Undo it and record it again if the day changed</div>`}` : `${esc(dayStr(r.pay_by))}${r.late ? '<div class="dim" data-fx="keep">that day has passed</div>' : ''}`) },
      { label: 'Action', render: (r) => (r.payment ? none('see below') : !mayRecordCost() ? none('needs another permission') : r.total == null ? `<div class="g-acts"><a class="btn g-act" href="${href('contracts', null, null, { person: r.person_id })}">Type what is missing</a></div>` : `<div class="g-acts">${btn('paid', r.person_id, 'Record what he was paid', true)}</div>`) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'service-left' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = L.find((x) => String(x.person_id) === b.dataset.id); openUnder(t, b, (host, cancel) => pay(host, r, redraw, cancel)); }); p.body.append(t);
  }
  if (d.payments.length) {
    const q = panel('Payments recorded', 'What was paid goes against what had built up.', 'service-paid'); root.append(q.panel);
    const t = tableFrom(d.payments, [
      { label: 'Driver', key: 'name', render: (r) => `${entity('driver', r.ext_id, r.name)}<div class="dim" data-fx="keep">last day ${esc(dayStr(r.last_day))}</div>` }, { label: 'End of service', key: 'service_amount', num: true, render: (r) => aed(r.service_amount) }, { label: 'Leave', key: 'leave_amount', num: true, render: (r) => aed(r.leave_amount) },
      { label: 'Taken off', key: 'taken_off', num: true, render: (r) => (r.taken_off ? `${aed(-r.taken_off)}<div class="dim" data-fx="keep">${esc(r.taken_off_why)}</div>` : none('nothing')) }, { label: 'Paid', key: 'paid', num: true, render: (r) => `<b>${esc(aed(r.paid))}</b>${r.difference_why ? `<div class="dim" data-fx="keep">${esc(r.difference_why)}</div>` : ''}` },
      { label: 'When', key: 'paid_on', render: (r) => `${esc(dayStr(r.paid_on))}<div class="dim" data-fx="keep">${esc(r.bank_ref)}</div>` },
      { label: 'Where it stands', key: 'state', render: (r) => `${esc({ agreed: 'Counts', waiting: 'Waits for a second person', 'turned down': 'Turned down', undone: 'Undone' }[r.state])}<div class="dim" data-fx="keep">${esc(r.undone_by ? `${whoName(r.undone_by)}: ${r.undone_why}` : r.refused_by ? `${whoName(r.refused_by)}: ${r.refused_why}` : `recorded by ${whoName(r.entered_by)}`)}</div>` },
      { label: 'Action', render: (r) => (!mayApprove() ? none('needs another permission') : r.state === 'waiting' ? `<div class="g-acts">${btn('approve', r.id, 'Approve', true)}${btn('refuse', r.id, 'Turn down')}</div>` : r.state === 'agreed' ? `<div class="g-acts">${btn('undo', r.id, 'Undo')}</div>` : none('\u2014')) }], { cards: true, cardLead: 'name' });
    acts(t, d.payments, 'payment_id', (r) => `${aed(r.paid)} to ${r.name}`, redraw); q.body.append(t);
  }
  foot(root, d);
}
function pay(host, r, redraw, cancel) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', `${esc(aed(r.total))} is owed to ${esc(r.name)}: ${esc(aed(r.service_amount))} end of service and ${esc(aed(r.leave_amount))} for leave.`)); const g = el('div', 'g-grid'); f.append(g);
  const a = input(g, 'What was paid (AED)', { mode: 'decimal', value: String(r.total), key: 'paid' }); const on = input(g, 'Day it was paid', { type: 'date', value: today(), max: today(), key: 'paid_on' }); const ref = input(g, 'The bank\u2019s reference, or how it was paid', { key: 'ref' });
  const off = input(g, 'Taken off for what he owed (AED)', { mode: 'decimal', key: 'taken_off', hint: 'Leave it empty if nothing was.' }); const offWhy = input(g, 'What he owed', { key: 'taken_off_why', hint: 'Such as an advance.' }); const why = input(g, 'Why it is not the same, if it is not', { key: 'why' }); whoField(f);
  checkLine(f, { check: 'See what it records', save: 'Send it for approval', cancel, missing: () => [digits(a.value) == null ? 'Type what was paid.' : null, on.value ? null : 'Choose the day.', ref.value.trim() ? null : 'Type the reference.'].filter(Boolean),
    ask: (m) => sendCost('/api/pay/service/paid', { ...m, person_id: r.person_id, paid: a.value.trim(), paid_on: on.value, ref: ref.value.trim(), taken_off: off.value.trim() || null, taken_off_why: offWhy.value.trim() || null, why: why.value.trim() || null }), show: (box, o) => box.append(note(plainDays(o.sentence)), checksList(o.checks)), done: redraw });
}

/* ── 3 · the rules of the law ───────────────────────────────────────────── */
function rules(root, { vHost, tilesHost, d }, tabs, redraw) {
  const wait = d.earlier.filter((r) => r.state === 'waiting'); const law = d.rules.filter((r) => r.source_url); const read = law.map((r) => r.read_on).sort()[0];
  lead(vHost, { claim: d.confirmed?.whole ? `The company\u2019s adviser confirmed these rules on ${dayStr(d.confirmed.confirmed_on)}.` : 'These rules are to be confirmed by the company\u2019s adviser.', sub: read ? `Read from the text of the labor law on the ministry\u2019s site, ${dayStr(read)}. The law can have changed since.` : null });
  tilesHost.remove(); root.append(tabs);
  if (d.open.some((o) => !o.decided)) { const p = panel('Open questions for the owner', 'Until each is answered, a driver it touches waits in the pay run.', 'service-open'); root.append(p.panel);
    p.body.append(tableFrom(d.open, [{ label: 'Rule', key: 'label' }, { label: 'The question', key: 'ask' }, { label: 'Today', key: 'now', render: (o) => (o.decided ? esc(o.now) : none('not decided')) }], { cards: true, cardLead: 'label' })); p.body.append(el('p', 'cap', `<a class="lnk" href="${href('pay-rules', 'change')}">Answer them on Pay rules</a>`)); }
  if (wait.length) { const p = panel('Waiting for a second person', null, 'service-rules-wait'); root.append(p.panel); const t = tableFrom(wait, [{ label: 'Rule', key: 'label' }, { label: 'New number', key: 'shown', render: (r) => esc(`${plainDays(r.shown)} ${r.unit}`) }, { label: 'From', key: 'since', render: (r) => esc(dayStr(r.since)) }, { label: 'Source', key: 'source', render: (r) => `<span data-fx="keep">${esc(r.source)}</span>` }, { label: 'Typed by', key: 'set_by', render: (r) => esc(whoName(r.set_by)) },
    { label: 'Action', render: (r) => (canDo('cost.policy') ? `<div class="g-acts">${btn('approve', r.id, 'Approve', true)}${btn('refuse', r.id, 'Turn down')}</div>` : none('needs another permission')) }], { cards: true, cardLead: 'label' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = wait.find((x) => String(x.id) === b.dataset.id); openUnder(t, b, (host, cancel) => (b.dataset.do === 'approve' ? nameForm(host, { title: `Approve ${r.shown} ${r.unit}, typed by ${whoName(r.set_by)}`, save: 'Approve', send: (x) => sendCost('/api/pay/work-rules/answer', { ...x, id: r.id, answer: 'approve' }), done: redraw, cancel }) : whoField(reasonForm(host, { title: 'Turn down the new number', save: 'Turn it down', send: (x) => sendCost('/api/pay/work-rules/answer', { ...x, id: r.id, answer: 'refuse' }), done: redraw, cancel }).who))); }); p.body.append(t); }
  const p = panel('The rules in force', 'A new number starts on its own day and replaces nothing before it.', 'service-rules'); root.append(p.panel);
  p.body.append(tableFrom(d.rules, [{ label: 'Rule', key: 'label' }, { label: 'Number', key: 'shown', num: true, render: (r) => `<b>${esc(plainDays(r.shown))}</b><div class="dim" data-fx="keep">${esc(r.unit)}</div>` }, { label: 'Where it is written', key: 'source', render: (r) => `<span data-fx="keep">${esc(r.source)}${r.source_url ? `. <a class="lnk" href="${esc(r.source_url)}" target="_blank" rel="noopener">The text</a>, read ${esc(dayStr(r.read_on))}` : ''}</span>` },
    { label: 'Since', key: 'since', render: (r) => `${esc(dayStr(r.since))}<div class="dim" data-fx="keep">${esc(r.set_by === 'starting value' ? 'starting value' : `typed by ${whoName(r.set_by)}`)}</div>` }], { cards: true, cardLead: 'label' }));
  p.body.append(mustRead('Not handled here: a UAE national, who is under the pension law and not this one, and an employer who pays into a savings scheme instead. Neither is known for any driver.', 'depnote'));
  const row = el('div', 'g-next'); p.body.append(row);
  if (mayRecordCost()) opener(row, 'Change a number', (f, back) => { const g = el('div', 'g-grid'); f.append(g); const c = select(g, 'Which rule', d.rules.map((r) => ({ code: r.code, label: r.label })), { value: 'service_first_days', key: 'code' }); const v = input(g, 'The new number', { key: 'value', hint: 'For the first day leave is recorded here, type the day as 2027-01-01.' }); const a = input(g, 'From this day', { type: 'date', key: 'effective_from' }); const s = input(g, 'Where it is written', { key: 'source' }); whoField(f);
    checkLine(f, { check: 'Check it', save: 'Send it for approval', cancel: back, missing: () => [v.value.trim() ? null : 'Type the number.', a.value ? null : 'Choose the day.', s.value.trim().length < 3 ? 'Say where it is written.' : null].filter(Boolean), ask: (m) => sendCost('/api/pay/work-rules/propose', { ...m, code: c.value, value: v.value.trim(), effective_from: a.value, source: s.value.trim() }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw }); });
  if (canDo('cost.policy') && !d.confirmed?.whole) opener(row, 'The adviser confirmed them', (f, back) => { const g = el('div', 'g-grid'); f.append(g); const who = input(g, 'The adviser, or his firm', { key: 'adviser' }); const on = input(g, 'The day he confirmed', { type: 'date', value: today(), max: today(), key: 'confirmed_on' }); const n = input(g, 'Where his answer is kept', { key: 'note' }); whoField(f);
    checkLine(f, { check: 'Check it', save: 'Record it', cancel: back, missing: () => [who.value.trim() ? null : 'Type his name.', on.value ? null : 'Choose the day.', n.value.trim().length < 3 ? 'Say where his answer is kept.' : null].filter(Boolean), ask: (m) => sendCost('/api/pay/work-rules/confirm', { ...m, adviser: who.value.trim(), confirmed_on: on.value, note: n.value.trim() }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw }); }, false);
  if (d.earlier.some((r) => r.state !== 'waiting')) { const o = panel('Earlier numbers', null, 'service-rules-old'); root.append(o.panel); o.body.append(tableFrom(d.earlier.filter((r) => r.state !== 'waiting'), [{ label: 'Rule', key: 'label' }, { label: 'Number', key: 'shown', num: true, render: (r) => esc(plainDays(r.shown)) }, { label: 'From', key: 'since', render: (r) => esc(dayStr(r.since)) }, { label: 'What happened', key: 'state', render: (r) => `<span data-fx="keep">${esc(r.refused_by ? `turned down by ${whoName(r.refused_by)}: ${r.refused_why}` : 'approved, and another one is in force')}</span>` }], { cards: true, cardLead: 'label' })); }
  pageFoot({ basis: 'Federal Decree-Law 33 of 2021 and Cabinet Resolution 1 of 2022, as the ministry publishes them in English. This is not legal advice.', colophon: [read ? `read ${dayStr(read)}` : null, 'Names nobody'].filter(Boolean) }, root);
}
const foot = (root, d) => pageFoot({ basis: 'Worked out from the day he joined, his last basic wage and the leave recorded here. Each month goes into the cost book as one total, with no name.', colophon: [dayStr(d.today), countOf(d.totals.people, 'driver'), 'Dubai time'] }, root);
