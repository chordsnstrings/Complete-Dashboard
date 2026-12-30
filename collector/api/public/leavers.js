/* PEOPLE › LEAVING DRIVERS — who leaves, what is still to do and by whom, and the
   last money in one figure.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), findings P22 and P23; api/leaver_routes.js,
   api/last_money.js.

   A driver who left was a word on Category. Nobody owned the car, the accounts,
   the cash or the papers, and the last money was four figures on four pages that
   somebody added up on paper, while the advance stayed on the account after it
   had been kept back. Two screens:

     #leavers            everybody who leaves, how many steps are open and whose
     #leavers/<person>   the steps of one driver, then the last money

   A STEP IS CLOSED BY A PERSON, OR BY THE PAGE IT IS WRITTEN ON (a handover
   closes the car; an approved last money closes the last pay), and what the app
   itself sees stands beside it in words. The money is asked of an address of its
   own: whoever brings the car back sees the steps and is told that the last money
   is not shown to their role. */
import { el, esc, panel, note, tableFrom, statement, glance, glanceBand, loading, pageFoot, countOf, dayStr, entity, fmt } from './ui.js';
import { href } from './data.js';
import { T } from './terms.js';
import { takenHtml } from './money_parts.js';
import { canDo } from './access.js';
import { whoField, input, area, select, digits, today } from './garage_ui.js';
import { aed, sendCost, checkLine, checksList, reasonForm, whoName, mayApprove, mayRecordCost, mustRead, plainDays, personField, read, monthName } from './cost_ui.js';
import { openUnder, nameForm } from './recordcost.js';
import { again, lead, none, dayOf } from './pay_ui.js';

const STATE = { done: 'Done', not_needed: 'Not needed', open: 'Open' };
const btn = (d, id, label, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${esc(d)}" data-id="${esc(id)}">${esc(label)}</button>`;
const dim = (html) => `<div class="dim" data-fx="keep">${html}</div>`;
const mayOpen = () => canDo('drivers.categorise') || mayRecordCost();
const low = (t) => `${t[0].toLowerCase()}${t.slice(1)}`;
const cap = (t) => (t ? `${t[0].toUpperCase()}${t.slice(1)}` : t);
const when = (r) => `${esc(dayStr(r.last_day))}${dim(esc(r.state === 'back' ? 'Category says the driver is back' : r.why_label || ''))}`;

export async function renderLeavers(root, param = null) {
  if (/^\d+$/.test(String(param || ''))) { await one(root, Number(param)); return; }
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  let d; try { d = await read('/api/leavers'); } catch (e) { if (e?.name === 'WithheldError') throw e; if (root.isConnected) { tilesHost.innerHTML = ''; band.append(note(`The list could not be read: ${e.message}`, 'err')); } return; }
  if (!root.isConnected) return; tilesHost.innerHTML = '';
  const redraw = again(() => renderLeavers(root, param), root); const R = d.rows;
  const of = (...s) => R.filter((r) => s.includes(r.state)); const open = of('open'); const soon = of('leaving'); const fresh = of('not_started'); const done = of('finished'); const back = of('back');
  const steps = open.reduce((a, r) => a + r.open, 0); const late = open.reduce((a, r) => a + r.late, 0);
  lead(vHost, { claim: !R.length ? 'Nobody is leaving.' : steps ? `${countOf(steps, 'step')} ${steps === 1 ? 'is' : 'are'} open for ${countOf(open.length, 'driver')} who left.` : soon.length ? `${countOf(soon.length, 'driver')} ${soon.length === 1 ? 'is' : 'are'} about to leave.` : fresh.length ? `Nobody has started the steps for ${countOf(fresh.length, 'driver')} who left.` : 'Every step is closed for the drivers who left.',
    sub: [late ? `${countOf(late, 'step')} ${late === 1 ? 'is' : 'are'} late.` : null, fresh.length && steps ? `Nobody has started the steps for ${countOf(fresh.length, 'other driver')} who left.` : null].filter(Boolean).join(' ') || (R.length ? null : `A driver marked as Cancelled on Category in the last ${fmt(d.look_back)} days is listed here without anybody typing it.`) });
  glance(tilesHost, [
    { key: 'lv-open', label: 'Steps open', value: steps, sub: open.length ? `for ${countOf(open.length, 'driver')} who left` : 'nobody who left has one' },
    { key: 'lv-late', label: 'Steps late', value: late, sub: late ? 'past the day they were due' : 'none is past its day' },
    { key: 'lv-soon', label: 'About to leave', value: soon.length, sub: soon.length ? 'the last day has not come yet' : 'nobody has a last day ahead' },
    { key: 'lv-new', label: 'Not started', value: fresh.length, sub: fresh.length ? 'left, and nobody opened the steps' : 'everybody who left has a list' },
  ]);
  const col = [
    { label: 'Driver', key: 'name', render: (r) => `<a class="ent" href="${href('leavers', r.person_id)}">${esc(r.name)}</a>${r.drove_after ? dim(`has a trip on ${esc(dayStr(r.last_trip))}, after the last day`) : ''}` },
    { label: 'Last day', key: 'last_day', render: when },
    { label: 'Steps open', key: 'open', num: true, render: (r) => (r.open ? `<b>${fmt(r.open)} of ${fmt(r.of)}</b>${r.late ? dim(`${fmt(r.late)} late`) : ''}` : none('none')) },
    { label: 'Who has to act', key: 'who', sortValue: (r) => r.open, render: (r) => { const w = [...new Set(r.steps.filter((s) => s.state === 'open').map((s) => s.whose))]; return w.length ? esc(w.join(', ')) : none('nobody'); } },
    { label: T.LAST_MONEY, key: 'money', sortValue: (r) => r.money?.state || '', render: (r) => esc({ waiting: 'Waits for a second person', approved: 'Approved, not paid yet', paid: 'Paid' }[r.money?.state] || 'Not prepared yet') },
    { label: 'Action', render: (r) => (r.state === 'not_started' && mayOpen() ? `<div class="g-acts">${btn('open', r.person_id, 'Start the steps', true)}</div>` : `<div class="g-acts"><a class="btn g-act" href="${href('leavers', r.person_id)}">Open</a></div>`) }];
  const list = (title, sub, rows, id) => { if (!rows.length) return; const p = panel(title, sub, id); root.append(p.panel); const t = tableFrom(rows, col, { cards: true, cardLead: 'name', sortable: true, sortId: id }); p.body.append(t);
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do="open"]'); if (!b) return; const r = rows.find((x) => String(x.person_id) === b.dataset.id); openUnder(t, b, (host, cancel) => nameForm(host, { title: `Start the steps for ${r.name}. Category says the last day was ${dayStr(r.last_day)}.`, save: 'Start the steps', done: redraw, cancel, send: (x) => sendCost('/api/leavers/open', { ...x, person_id: r.person_id }) })); }); };
  list('Steps still open', null, open, 'leavers-open'); list('About to leave', 'The steps can be closed before the last day too.', soon, 'leavers-soon');
  list('Left, and nobody has started the steps', `Marked as Cancelled on Category in the last ${fmt(d.look_back)} days.`, fresh, 'leavers-new'); list('Back with the company', 'Category was changed after the steps were started. Take the list back, or set the category again.', back, 'leavers-back'); list('Every step closed', null, done, 'leavers-done');
  start(root, d, redraw);
  pageFoot({ basis: 'The last day is the one on Category. A driver leaves this list 60 days after it, unless somebody started the steps.', colophon: ['Category', 'car handovers', 'the platforms\u2019 own list of drivers'] }, root);
}

/* A driver who is not marked yet: the last day and why, once, for every page. */
function start(root, d, redraw) {
  const p = panel('A driver leaves', 'Type the last working day and why. This also marks the driver as Cancelled on Category, so pay and end of service go by the same day.', 'leavers-start'); root.append(p.panel);
  if (!canDo('drivers.categorise')) { p.body.append(note('HR, the Operations manager or the Owner starts this.')); return; }
  if (!d.signed_in) { p.body.append(note('Sign in to do this: every change of category records who made it.')); return; }
  const f = el('div', 'depform g-form'); p.body.append(f); const g = el('div', 'g-grid'); f.append(g);
  const who = personField(g, 'Driver', { key: 'person_id' }); who.fill();
  const last = input(g, 'Last working day', { type: 'date', key: 'last_day', value: '' }); const why = select(g, 'Why', [{ code: '', label: 'Choose why' }, ...d.reasons], { key: 'why' });
  const say = area(f, 'Anything to add', { key: 'note', hint: 'Needed when the reason is Other.' }); whoField(f);
  checkLine(f, { check: 'See what it starts', save: 'Start the steps', missing: () => [who.value ? null : 'Choose the driver.', last.value ? null : 'Choose the last working day.', why.value ? null : 'Say why the driver leaves.'].filter(Boolean),
    ask: (m) => sendCost('/api/leavers/open', { ...m, person_id: Number(who.value), last_day: last.value, why: why.value, note: say.value.trim() }), done: redraw,
    show: (box, o) => { box.append(note(plainDays(o.sentence))); const ul = el('ul', 'c-checks'); ul.innerHTML = o.steps.map((s) => `<li data-fx="keep">${esc(s.label)}: ${esc(s.whose)}</li>`).join(''); box.append(ul); } });
}

/* ── one driver ─────────────────────────────────────────────────────────── */
async function one(root, person) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  let r; try { r = await read(`/api/leavers/one?person=${person}`); } catch (e) { if (e?.name === 'WithheldError') throw e; if (root.isConnected) { tilesHost.remove(); band.append(note(e.message, 'warn')); root.append(el('p', null, `<a class="lnk" href="${href('leavers')}">Everybody who leaves</a>`)); } return; }
  if (!root.isConnected) return; tilesHost.remove(); const redraw = again(() => one(root, person), root);
  const gone = r.last_day < r.today;
  lead(vHost, { claim: r.state === 'back' ? `Category says ${r.name} is with the company again.` : !r.leaver_id ? `${r.name} left on ${dayStr(r.last_day)}, and nobody has started the steps.` : r.open ? `${r.name} ${gone ? 'left' : 'leaves'} on ${dayStr(r.last_day)}: ${fmt(r.open)} of ${countOf(r.of, 'step')} ${r.open === 1 ? 'is' : 'are'} open.` : `Every step is closed for ${r.name}, who left on ${dayStr(r.last_day)}.`,
    sub: [r.why_label ? `${r.why_label}${r.note ? `: ${r.note}` : ''}.` : null, r.drove_after ? `A trip is on record on ${dayStr(r.last_trip)}, after the last day. Check the last day on Category.` : null].filter(Boolean).join(' ') || null });
  root.append(el('p', 'cap', [`<a class="lnk" href="${href('leavers')}">Everybody who leaves</a>`, r.ext_id ? entity('driver', r.ext_id, 'The driver\u2019s page') : null, `<a class="lnk" href="${href('driver-category')}">Category</a>`].filter(Boolean).join(' · ')));
  steps(root, r, redraw);
  await money(root, r, redraw);
  if (r.leaver_id) taken(root, r, redraw);
  pageFoot({ basis: r.opened_by ? `Started by ${whoName(r.opened_by)} on ${dayStr(r.opened_on)}. Nothing here is edited or deleted: a step that was closed by mistake is opened again, with the reason.` : 'The last day is the one on Category.', colophon: ['Category', 'car handovers', 'the platforms\u2019 own list of drivers', 'driver accounts'] }, root);
}
const LINK = { car: () => ['handover', 'new', 'Record the handover'], cash: (r) => ['deposits', r.person_id, 'Record cash handed in'] };
function steps(root, r, redraw) {
  const p = panel('The steps', r.leaver_id ? 'Each one is done, not needed with a reason, or open.' : 'They can be closed once somebody starts them.', 'leaver-steps'); root.append(p.panel);
  if (!r.leaver_id && mayOpen()) { const h = el('div'); p.body.append(h); nameForm(h, { title: `Start the steps for ${r.name}`, save: 'Start the steps', cancel: () => { location.hash = href('leavers'); }, done: redraw, send: (x) => sendCost('/api/leavers/open', { ...x, person_id: r.person_id }) }); }
  const act = (s) => {
    if (!r.leaver_id) return none('not started'); if (!r.may[s.key]) return none(`for ${s.whose}`);
    const id = `${s.key}|${s.ref}`; if (s.read) return none('closed by itself'); if (s.state !== 'open') return `<div class="g-acts">${btn('open', id, 'Open again')}</div>`;
    const own = ['pay', 'service'].includes(s.key); const l = LINK[s.key]?.(r);
    return `<div class="g-acts">${own ? '' : btn('done', id, 'It is done', true)}${btn('not_needed', id, 'Not needed')}${l && (s.key !== 'cash' || r.cash_held) ? `<a class="btn g-act" href="${href(l[0], l[1], null, s.key === 'car' && s.plate ? { plate: s.plate } : {})}">${esc(l[2])}</a>` : ''}</div>`;
  };
  const sees = (s) => {
    if (s.key === 'cash') return r.cash_held == null ? none('cash held is not shown to your role') /* the server empties it: nothing held is 0 */ : r.cash_held ? `${esc(aed(r.cash_held))} of rides is still held${r.cash_since ? dim(`from the count of ${esc(dayStr(r.cash_since))}, and since`) : ''}${takenHtml(r.cash_taken)}` : `No cash of rides is held${takenHtml(r.cash_taken)}`;
    if (!s.sees) return none(s.key === 'papers' ? 'nothing: a person says it' : 'nothing yet');
    return `${s.still ? '<b>Look: </b>' : ''}${esc(plainDays(s.sees))}`;
  };
  const t = tableFrom(r.steps, [
    { label: 'Step', key: 'label', render: (s) => `<b>${esc(s.label)}</b>${dim(esc(s.whose))}` },
    { label: 'Where it stands', key: 'state', render: (s) => `${s.state === 'open' ? `<b>${s.late ? 'Open, and late' : 'Open'}</b>` : esc(STATE[s.state])}${dim(s.state === 'open' ? `by ${esc(dayStr(s.due))}` : esc([s.on ? dayStr(s.on) : null, s.by ? whoName(s.by) : null, s.why].filter(Boolean).join(', ')))}` },
    { label: 'What the app sees', key: 'sees', render: sees },
    { label: 'Action', render: act }], { cards: true, cardLead: 'label' });
  t.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-do]'); if (!b) return; const [key, ref] = b.dataset.id.split('|'); const s = r.steps.find((x) => x.key === key && x.ref === ref); const state = b.dataset.do;
    const send = (x) => sendCost('/api/leavers/step', { ...x, person_id: r.person_id, step: key, ref, state });
    openUnder(t, b, (host, cancel) => {
      if (state !== 'done') { const f = reasonForm(host, { title: state === 'open' ? `Open again: ${low(s.label)}` : `Not needed: ${low(s.label)}`, save: state === 'open' ? 'Open it again' : 'It is not needed', done: redraw, cancel, send }); whoField(f.who); return; }
      const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(s.label))); const g = el('div', 'g-grid'); f.append(g);
      const on = input(g, 'The day it was done', { type: 'date', value: today(), max: today(), key: 'on' }); const say = input(g, 'Anything to add', { key: 'note', hint: s.key === 'papers' ? 'Such as what came back: phone, cards, uniform.' : null }); whoField(f);
      checkLine(f, { check: 'Check it', save: 'It is done', cancel, missing: () => [on.value ? null : 'Choose the day.'].filter(Boolean), ask: (m) => send({ ...m, on: on.value, why: say.value.trim() || undefined }), done: redraw, show: (box, o) => box.append(note(plainDays(o.sentence))) });
    });
  });
  p.body.append(t);
}

/* ── the last money ─────────────────────────────────────────────────────── */
const KIND = { missing: 'not known yet', said: 'not taken off', typed: 'typed', estimate: 'on what is known', later: 'later', settled: 'settled', kept: 'not paid out' };
const lineRow = (l) => { const to = l.to ? href(l.to[0], l.to[1] ?? null, null, l.to[2] || {}) : null; return { label: l.label, ...(l.amount == null ? { html: none(KIND[l.state] || 'not known') } : { value: aed(l.amount) }), note: plainDays(l.note || ''), to }; };
/** The lines, each with where it comes from. */
function lines(x) {
  const total = x.net == null ? { label: T.LAST_MONEY, na: 'Not worked out yet: something is missing, see below', kind: 'total' } : { label: x.net < 0 ? 'Still owed to the company' : x.net ? 'To be paid to the driver' : 'Nothing is left either way', value: aed(Math.abs(x.net)), note: x.net < 0 ? 'It stays on the driver\u2019s account' : '', kind: 'total' };
  const rows = x.lines.map(lineRow); const t = statement([...rows, total]); t.dataset.fx = 'keep';
  [...t.querySelectorAll('tr')].forEach((tr, i) => { const r = rows[i]; if (!r?.to) return; const a = el('a', 'lnk', esc(r.label)); a.href = r.to; const th = tr.querySelector('th'); th.textContent = ''; th.append(a); });
  return t;
}
async function money(root, r, redraw) {
  const p = panel(T.LAST_MONEY, 'Everything due and everything owed, in one figure. A second person approves it, and what is kept back comes off the account in the same moment.', 'leaver-money'); root.append(p.panel);
  let d; try { d = await read(`/api/leavers/money?person=${r.person_id}`); } catch (e) { p.body.append(note(e?.name === 'WithheldError' ? 'The last money is not shown to your role. Finance prepares it and Management approves it.' : `The last money could not be worked out: ${e.message}`, e?.name === 'WithheldError' ? undefined : 'err')); return; }
  if (!root.isConnected) return;
  if (d.shown === false) { p.body.append(note(d.why), mustRead(esc(d.opens_when || ''), 'depnote')); return; }
  const c = d.current; const x = c && c.state !== 'waiting' ? c : d.now; const b = p.body;
  if (x.pay_by) b.append(mustRead(`To be paid by <b>${esc(dayStr(x.pay_by))}</b>.${x.joined ? ` Joined ${esc(dayStr(x.joined))}.` : ' The joining date is not on file.'}${x.basic != null ? ` Basic wage ${esc(aed(x.basic))}.` : ''}`, 'depnote'));
  b.append(lines(x));
  if (x.net != null && x.kept) b.append(mustRead(`${esc(aed(x.kept))} is kept back for what the driver owes${x.still_owed ? `, out of ${esc(aed(x.off))}` : ''}.`, 'depnote'));
  if (!c) { if (r.leaver_id) prepare(b, r, d, redraw); else b.append(note('Start the steps first, then the last money can be prepared.')); }
  else {
    const who = [`Prepared by ${whoName(c.prepared_by)} on ${dayOf(c.prepared_on)}`, c.approved_by ? `approved by ${whoName(c.approved_by)} on ${dayOf(c.approved_on)}` : null, c.paid_on ? `paid on ${dayStr(c.paid_on)}, reference ${c.paid_ref}` : null].filter(Boolean).join(', ');
    b.append(mustRead(`<b>${esc({ waiting: 'Waits for a second person', approved: 'Approved, and the payment is not recorded yet', paid: c.transfer ? 'Paid' : 'Approved, with nothing to pay out' }[c.state])}.</b> ${esc(who)}.${c.known_why ? ` Paid on what is known, and final: ${esc(c.known_why)}.` : ''}`, 'depnote'));
    if (d.moved) b.append(note('The figures moved since this was prepared. Turn it down and prepare it again.', 'warn'));
    const say = (host, draw) => { host.innerHTML = ''; draw(host, () => { host.innerHTML = ''; }); };
    const row = el('div', 'g-acts'); const under = el('div'); b.append(row, under);
    const add = (label, prime, draw) => { const k = el('button', `btn g-act${prime ? ' primary' : ''}`, esc(label)); k.type = 'button'; k.onclick = () => say(under, draw); row.append(k); };
    if (c.state === 'waiting' && mayApprove()) {
      if (!d.moved) add('Approve', true, (h, cancel) => nameForm(h, { title: `Approve the last money of ${r.name}: ${c.transfer ? `${aed(c.transfer)} to be paid` : 'nothing to pay out'}`, save: 'Approve', done: redraw, cancel, send: (m) => sendCost('/api/leavers/money/answer', { ...m, id: c.id, answer: 'approve' }) }));
      add('Turn down', false, (h, cancel) => { const f = reasonForm(h, { title: 'Turn this down', save: 'Turn it down', done: redraw, cancel, send: (m) => sendCost('/api/leavers/money/answer', { ...m, id: c.id, answer: 'refuse' }) }); whoField(f.who); });
    }
    if (c.state === 'approved' && mayRecordCost()) add('Record the payment', true, (h, cancel) => {
      const f = el('div', 'depform g-form'); h.append(f); f.append(el('p', 'g-formhead', `${esc(aed(c.transfer))} to ${esc(r.name)}`)); const g = el('div', 'g-grid'); f.append(g);
      const on = input(g, 'Day it was paid', { type: 'date', value: today(), max: today(), key: 'paid_on' }); const ref = input(g, 'The bank\u2019s reference, or how it was paid', { key: 'ref' }); whoField(f);
      checkLine(f, { check: 'Check it', save: 'Record the payment', cancel, missing: () => [on.value ? null : 'Choose the day.', ref.value.trim() ? null : 'Type the reference.'].filter(Boolean), ask: (m) => sendCost('/api/leavers/money/paid', { ...m, id: c.id, paid_on: on.value, ref: ref.value.trim() }), done: redraw, show: (box, o) => box.append(note(plainDays(o.sentence))) });
    });
    if (c.approved_by && mayApprove()) add('Take it back', false, (h, cancel) => { const f = reasonForm(h, { title: 'Take the last money back', hint: 'Every line it wrote on the account is undone by a line of its own, and what the driver owed stands again.', save: 'Take it back', done: redraw, cancel, send: (m) => sendCost('/api/leavers/money/undo', { ...m, id: c.id }) }); whoField(f.who); });
    if (!row.children.length) b.append(note(c.state === 'waiting' ? 'Management or the Owner approves it.' : c.state === 'approved' ? 'Finance records the payment.' : 'Nothing is left to do here.'));
  }
  if (d.before.length) b.append(el('h4', 'c-head', 'Before'), tableFrom(d.before, [{ label: 'Prepared', key: 'prepared_on', render: (m) => esc(`${dayOf(m.prepared_on)}, ${whoName(m.prepared_by)}`) }, { label: 'To be paid', key: 'transfer', num: true, render: (m) => aed(m.transfer) }, { label: 'What happened', key: 'state', render: (m) => esc(cap(`${m.state} by ${whoName(m.undone_by || m.refused_by)}: ${m.undone_why || m.refused_why}`)) }], { cards: true, cardLead: 'prepared_on' }));
}
/* What a person may say: the pay that was agreed where the app has none, the cash
   that was counted, and end of service left for later. Nothing is guessed. */
function prepare(b, r, d, redraw) {
  const x = d.now;
  if (x.blocks.length) { b.append(el('h4', 'c-head', 'What is missing')); const ul = el('ul', 'c-checks'); ul.innerHTML = x.blocks.map((k) => `<li class="look" data-fx="keep">${k.month && !k.text.startsWith(monthName(k.month)) ? `${esc(monthName(k.month))}: ` : ''}${esc(plainDays(k.text))}${/[.]$/.test(k.text) ? '' : '.'} <b>${esc(k.whose)}</b>.</li>`).join(''); b.append(ul); }
  if (!mayRecordCost()) { b.append(note('Finance prepares the last money.')); return; }
  const f = el('div', 'depform g-form'); b.append(f); f.append(el('p', 'g-formhead', 'Prepare it for a second person'));
  const months = [...new Set(x.lines.filter((l) => l.key === 'pay' && l.state !== 'settled').map((l) => l.month))]; const need = new Set(x.blocks.filter((k) => k.key === 'pay').map((k) => k.month));
  const typed = new Map(); const pays = el('div', 'g-grid'); f.append(pays);
  const payBox = (m) => { const a = input(pays, `Pay for ${monthName(m)} that was agreed (AED)`, { mode: 'decimal', key: `pay-${m.slice(0, 7)}`, hint: need.has(m) ? 'The app cannot work this month out. Type what was agreed before tolls, or nothing until it can. The driver\u2019s tolls come off on a line of their own once the Salik statement and what Uber paid back are both in. Until then none come off.' : 'Only if another amount was agreed, before tolls.' }); const w = input(pays, 'Why this amount', { key: `why-${m.slice(0, 7)}` }); typed.set(m, [a, w]); };
  for (const m of months) if (need.has(m)) payBox(m);
  const more = months.filter((m) => !need.has(m)); if (more.length) { const k = el('button', 'btn g-act', 'Another pay was agreed'); k.type = 'button'; k.onclick = () => { k.remove(); for (const m of more) payBox(m); }; const w = el('div', 'g-acts'); w.append(k); f.append(w); }
  const g = el('div', 'g-grid'); f.append(g);
  const cash = input(g, 'Cash of rides that was counted (AED)', { mode: 'decimal', key: 'cash', hint: `Leave it empty to use what the app says: ${aed(x.cash_app)}.` }); const cashWhy = input(g, 'Why it is not the same', { key: 'cash_why', hint: 'Only when another amount was counted.' });
  const svc = x.blocks.some((k) => k.key === 'service') || x.lines.some((l) => l.key === 'service' && l.state === 'known') ? input(g, 'Leave end of service for later: why', { key: 'service_later', hint: 'Leave it empty to pay it now. Later it is paid on End of service.' }) : null;
  const un = x.lines.find((l) => l.key === 'unpaid' && l.amount == null && /never recorded as paid/.test(l.label)); const unpaid = un ? input(g, 'The pay recorded before never reached the driver: how you know', { key: 'unpaid_why', hint: `${un.note.split('. ')[0]}. Leave it empty if it was paid.` }) : null;
  const known = x.known.length ? area(f, 'Why the driver is paid on what is known', { key: 'known_why', hint: `${x.known[0].text}. Nobody here can clear that, so it is paid with the estimate the app already uses. The figure is final: it is not worked out again when the rest comes.` }) : null; whoField(f);
  checkLine(f, { check: 'See the last money', save: 'Send it for approval', missing: () => [...typed].flatMap(([m, [a, w]]) => [a.value.trim() && digits(a.value) == null ? `The pay for ${monthName(m)} is not an amount.` : null, a.value.trim() && w.value.trim().length < 3 ? `Say why the pay for ${monthName(m)} is that amount.` : null]).concat([cash.value.trim() && digits(cash.value) == null ? 'The cash is not an amount.' : null]).filter(Boolean),
    ask: (m) => sendCost('/api/leavers/money/prepare', { ...m, person_id: r.person_id, pay: [...typed].filter(([, [a]]) => a.value.trim()).map(([k, [a, w]]) => ({ month: k, amount: a.value.trim(), why: w.value.trim() })), cash: cash.value.trim() || undefined, cash_why: cashWhy.value.trim() || undefined, service_later: svc?.value.trim() || undefined, unpaid_why: unpaid?.value.trim() || undefined, known_why: known?.value.trim() || undefined }), done: redraw,
    show: (box, o) => { box.append(note(plainDays(o.sentence)), lines(o), checksList(o.checks)); } });
}
function taken(root, r, redraw) {
  if (!mayOpen() || r.money) return; const p = panel('Started by mistake', null, 'leaver-undo'); root.append(p.panel); const k = el('button', 'btn', 'Take the list back'); k.type = 'button'; const h = el('div'); const w = el('div', 'g-acts'); w.append(k); p.body.append(w, h);
  k.onclick = () => { h.innerHTML = ''; const f = reasonForm(h, { title: `Take back the list for ${r.name}`, hint: 'Category is not changed by this.', save: 'Take it back', done: () => { location.hash = href('leavers'); }, cancel: () => { h.innerHTML = ''; }, send: (m) => sendCost('/api/leavers/undo', { ...m, person_id: r.person_id }) }); whoField(f.who); };
}
