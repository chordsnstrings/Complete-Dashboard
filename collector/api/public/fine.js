/* RECORD › FINE — the notice, the driver who had the car, and who pays.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.3 and 4.5; mockup new-fine. The app finds who
   was driving at that minute from the bookings and says how sure it is; a
   named person decides who pays. Nothing is charged by typing a fine.

   One fine number exists once. A driver is charged only with the picture of the
   notice, by somebody other than the person who typed it, as ONE line on his
   account, and then it is no cost of the company (api/fine_routes.js).

   A LIST AT ONCE (docs/RUN-PLAN.md, cars, audit C12, 2026-12-28). The police and
   the RTA give a file of fines. #fine/sheet reads it: the columns, then every
   fine with who had the car, the ones with nobody first, one picture for all of
   them. A saved fine can be put right without taking it out: its driver named or
   changed with how we know, a picture added, and many decided together by a
   second person. Operations records and sees who had the car; who pays stays with
   Finance.

   THE FILES AS THEY ARE DOWNLOADED (2026-12-29) go into one box, Salik's too
   (dropfiles.js). Each fine then has the operator's rule beside it
   (src/fine_rule.js), and one person who did not load them says yes to all.

   NOT HERE. The mockup's "Ask the driver" needs the driver's own page (Stage
   6), and a signed handover is not recorded anywhere yet. */
import { el, esc, panel, note, tableFrom, foldRows, statement, glance, pageFoot, countOf, plural, dayStr, entity, tabBar } from './ui.js';
import { href } from './data.js';
import { whoField, input, select, choice, digits, today, mayRecord } from './garage_ui.js';
import { aed, asked, read, sendCost, checkLine, checksList, heading, personField, peopleList, proofField, reasonForm, mayCharge, mayRecordCost, whoName, mustRead, plainDays, cap1 } from './cost_ui.js';
import { pictureHref } from './deposit_core.js';
import { sheetLoader, leftOut } from './sheetload.js';
import { dropFiles, otherFile } from './dropfiles.js';
import { openUnder } from './recordcost.js';
import { again, begin, dayOf, lead, near, none } from './pay_ui.js';

const TABS = [{ id: 'one', label: 'One fine' }, { id: 'sheet', label: 'Fine and Salik files' }];
/** Finance, and Operations: who had the car is theirs to know. */
const mayFine = () => mayRecordCost() || mayRecord();
const STATE = { open: 'Nobody decided yet', 'driver pays': 'The driver pays', 'company pays': 'The company pays', undone: 'Its cost was undone', withdrawn: 'Taken out' };

export async function renderFine(root, param, kept = null) {
  const tab = param === 'sheet' ? 'sheet' : 'one';
  const g = await begin(root, '/api/fines', 'The fines'); if (!g) return;
  const { vHost, tilesHost, d } = g; const t = d.totals; const redraw = again(() => renderFine(root, param), root); const M = asked().get('month');
  lead(vHost, { claim: t.open ? `${countOf(t.open, 'fine')} ${t.open === 1 ? 'waits' : 'wait'} for somebody to decide who pays: ${near(t.open_amount)}.${!t.no_driver ? '' : t.open === 1 ? ' It has no driver yet.' : t.no_driver === t.open ? ' None of them has a driver yet.' : ` ${t.no_driver} of them ${plural(t.no_driver, 'has', 'have')} no driver yet.`}` : 'No fine waits for a decision.', sub: 'The app finds who was driving. A person decides who pays.' });
  glance(tilesHost, [{ key: 'f-open', label: 'Nobody decided yet', value: t.open, sub: near(t.open_amount) }, { key: 'f-late', label: 'Past the day to pay', value: t.late, sub: t.late ? 'decide these first' : 'none' }, { key: 'f-driver', label: 'Drivers pay', value: near(t.driver), sub: 'all fines recorded here' }, { key: 'f-company', label: 'The company pays', value: near(t.company), sub: 'all fines recorded here' }]);

  if (mayFine()) root.append(tabBar(TABS, tab, (id) => href('fine', id === 'one' ? null : id)));
  /* Fines that wait are the first thing on the page: the form under them is for
     one more. On the phone it is the other way round: it is opened beside the
     car, from "Record a fine". */
  const phone = document.documentElement.dataset.ui === 'phone';
  if (tab !== 'sheet' && !phone) byRule(root, d, redraw);
  if (tab === 'sheet') { const p = panel('Load the fine and Salik files', 'Nothing is saved until you press Save. No driver is charged here.', 'fine-sheet'); root.append(p.panel); if (mayFine()) { dropFiles(p.body, { kind: 'fines', after: (x) => renderFine(root, param, x), kept }); otherFile(p.body, (b) => loader(b, d, () => renderFine(root, param))); } else p.body.append(note('You can read the fines. Recording one needs another permission.')); }
  else { const p = panel('Record a fine', null, 'fine-form'); root.append(p.panel); if (!mayFine()) p.body.append(note('You can read the fines. Recording one needs another permission.')); else form(p.body, d, redraw); }

  if (tab === 'sheet' || phone) byRule(root, d, redraw);
  const rows = M ? d.rows.filter((r) => r.at.slice(0, 7) === M.slice(0, 7)) : d.rows;
  const l = panel(M ? `Fines of ${plainMonth(M)}` : 'Every fine', M ? null : t.no_driver ? 'The ones without a driver stand first, then the ones to decide.' : 'The ones to decide come first.', 'fine-list'); root.append(l.panel);
  if (M) l.body.append(mustRead(`<a class="lnk" href="${href('fine')}">Show every fine</a>`));
  if (!rows.length) l.body.append(note(M ? 'No fine of this month is recorded.' : 'No fine is recorded yet.'));
  else {
    const b = (k, id, words, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${k}" data-id="${id}">${words}</button>`;
    const picked = new Set();
    const acts = (r) => { const o = []; if (r.state === 'open' && mayFine()) { o.push(b('who', r.id, r.person_id ? 'Another driver' : 'Name the driver', !r.person_id)); if (!r.has_proof) o.push(b('pic', r.id, 'Add a picture')); } if (r.state === 'open' && mayCharge()) { if (r.person_id && r.has_proof) o.push(b('driver', r.id, 'The driver pays', true)); o.push(b('company', r.id, 'The company pays')); } if (['open', 'undone'].includes(r.state) && mayFine()) o.push(b('out', r.id, 'Take it out')); return o.length ? `<div class="g-acts">${o.join('')}</div>` : none('nothing to do'); };
    const many = mayCharge() && rows.filter((r) => r.state === 'open').length > 1;
    const tb = tableFrom(rows, [
      ...(many ? [{ label: 'Tick', key: 'tick', render: (r) => (r.state === 'open' ? `<label class="f-tick"><input type="checkbox" data-tick="${r.id}" aria-label="Tick fine ${esc(r.number)}"></label>` : '') }] : []),
      { label: 'Fine', key: 'number', render: (r) => `<b>${esc(r.number)}</b><div class="dim" data-fx="keep">${esc([r.authority, r.reason].filter(Boolean).join('. '))}</div>${r.picture ? `<div class="dim" data-fx="keep"><a class="lnk" href="${esc(pictureHref(r.picture, 'car'))}" target="_blank" rel="noopener">${r.listed ? 'The list it came on' : r.sheet_id ? 'The picture of the list' : 'The picture'}</a></div>` : ''}` },
      { label: 'When', key: 'at', render: (r) => `<span class="g-nw">${esc(dayOf(r.at))}, ${esc(r.at.slice(11))}</span>${r.paid_by_day ? `<div class="dim" data-fx="keep">paid: off the list by ${esc(dayStr(r.paid_by_day))}</div>` : ''}` }, { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Amount', key: 'amount', num: true, render: (r) => aed(r.amount) }, { label: 'Pay before', key: 'pay_before', render: (r) => (r.pay_before ? `${esc(dayStr(r.pay_before))}${r.late ? '<div data-fx="keep"><b>past</b></div>' : ''}` : none('not on the notice')) },
      { label: 'Who had the car', key: 'name', render: (r) => (r.person_id ? `${entity('driver', r.ext_id, r.name)}<div class="dim pay-why" data-fx="keep">${esc(r.changed ? `${whoName(r.changed.by)} said so on ${dayStr(r.changed.on)}: ${r.changed.why}${r.changed.was ? `. Before: ${r.changed.was}` : ''}` : r.person_why || r.how || r.step_label || '')}</div>` : `${none('nobody named')}<div class="dim pay-why" data-fx="keep">${esc(r.how || r.step_label || '')}</div>`) },
      { label: 'Who pays', key: 'state', render: (r) => `${r.state === 'open' ? `<b>${esc(STATE.open)}</b>` : esc(STATE[r.state])}<div class="dim" data-fx="keep">${esc(r.withdrawn_by ? `${whoName(r.withdrawn_by)}: ${r.withdrawn_why}` : r.decided_by ? `${whoName(r.decided_by)}, ${dayStr(r.decided_on)}: ${r.decision_why}` : `${r.person_id ? `By the rule the ${r.rule} pays${r.tint ? ' (tinting)' : ''}. ` : ''}${r.listed ? 'Loaded' : 'Typed'} by ${whoName(r.entered_by)}, ${dayStr(r.entered_on)}${r.has_proof ? '' : '. No picture, so no driver can be charged'}`)}</div>` },
      { label: 'Action', render: acts }], { cards: true, cardLead: 'number', sortable: true, sortId: 'fines' });
    tb.addEventListener('click', (ev) => { const x = ev.target.closest('button[data-do]'); if (!x) return; const r = d.rows.find((y) => String(y.id) === x.dataset.id); const k = x.dataset.do;
      openUnder(tb, x, (host, cancel) => {
        if (k === 'who') { whoForm(host, r, { done: redraw, cancel }); return; } if (k === 'pic') { pictureForm(host, r, d, { done: redraw, cancel }); return; }
        if (k === 'out') { whoField(reasonForm(host, { title: `Take out fine ${r.number}`, hint: 'Typed by mistake, or cancelled by the police. It stays on the list as taken out.', save: 'Take it out', send: (y) => sendCost('/api/fines/withdraw', { ...y, id: r.id }), done: redraw, cancel }).who); return; }
        const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', k === 'driver' ? `${esc(r.name)} pays ${esc(aed(r.amount))}. How we know: ${esc(r.person_why || r.how)}` : `The company pays ${esc(aed(r.amount))}. Nothing goes on any driver\u2019s account.`));
        const why = input(f, 'Why', { key: 'why' }); whoField(f);
        checkLine(f, { check: 'See what it will do', save: 'Save the decision', cancel, answers: { another: 'Yes, this is another fine' }, missing: () => (why.value.trim().length < 3 ? ['Say why, in a few words.'] : []), ask: (m) => sendCost('/api/fines/decide', { ...m, id: r.id, people: shownOn([r]), decision: k, why: why.value.trim() }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw });
      }); });
    if (many) together(l.body, tb, d, picked, redraw);
    foldRows(l.body, tb, { shown: 40, total: rows.length, noun: 'fine', key: 'fines' }); if (d.truncated) l.body.append(note('The newest 1,000 are shown.'));
  }
  pageFoot({ basis: 'What a driver bears is money the driver owes the company, taken off by the pay run inside the legal limits. It is not a company cost. What the company bears is a cost of the car.', colophon: [countOf(d.rows.length, 'fine'), 'Dubai time'] }, root);
}
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const plainMonth = (m) => `${NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

function form(host, d, redraw) {
  const f = el('div', 'depform g-form'); host.append(f); const g = el('div', 'g-grid'); f.append(g);
  const auth = select(g, 'Who gave it', d.authorities.map((a) => ({ code: a, label: a })), { value: d.authorities[0], key: 'authority' }); const num = input(g, 'Fine number', { key: 'number', hint: 'The same number can be recorded once.' });
  const plate = input(g, 'Car', { key: 'plate', placeholder: 'Plate', list: 'fine-plates' }); const dl = el('datalist'); dl.id = 'fine-plates'; g.append(dl);
  read('/api/fleet/cars').then((x) => { dl.innerHTML = x.plates.map((c) => `<option value="${esc(c.plate)}">${esc(c.name || '')}</option>`).join(''); }).catch(() => {}); /* a plate can be typed without the list */ const amount = input(g, 'Amount (AED)', { mode: 'decimal', key: 'amount' });
  const on = input(g, 'Date of the fine', { type: 'date', max: today(), key: 'day' }); const time = input(g, 'Time of the fine', { type: 'time', key: 'time', hint: 'The driver is found by the minute.' });
  const why = input(g, 'What it is for, as written on it', { key: 'reason' }); const before = input(g, 'Pay before, if it says', { type: 'date', key: 'pay_before' });
  f.append(heading('Who had the car at that minute')); const says = el('div'); says.setAttribute('role', 'status'); says.dataset.panel = 'fine-who'; f.append(says);
  const wait = 'Type the car, the date and the time, and the app looks for a booking.'; says.append(mustRead(wait, 'depnote'));
  const who = personField(f, 'The driver', { key: 'person', hint: 'Filled in when the app is sure. Change it only if you know better, and say how.' }); who.fill();
  const know = input(f, 'How you know, if you changed the driver', { key: 'person_why' }); const kf = know.closest('.depfield'); kf.hidden = true; let found = null; let seq = 0;
  const differs = () => { kf.hidden = !who.value || String(found?.person_id ?? '') === who.value; }; who.onchange = differs;
  const look = async () => {
    if (!plate.value.trim() || !on.value || !time.value) return; seq += 1; const me = seq; let w;
    try { w = await read(`/api/fines/who?plate=${encodeURIComponent(plate.value.trim())}&day=${on.value}&time=${time.value}`); } catch (e) { if (me !== seq || !f.isConnected) return; found = null; says.innerHTML = ''; says.append(note(plainDays(cap1(e.message)), 'warn')); differs(); return; }
    if (me !== seq || !f.isConnected) return; found = w; says.innerHTML = '';
    says.append(statement([{ label: 'The driver', value: w.name || null, na: w.name ? null : 'nobody is found', note: w.sure }, { label: 'How we know', value: w.step_label || 'nothing says', note: plainDays(w.how) }, w.candidates?.length > 1 ? { label: 'It may be', value: w.candidates.map((c) => c.name).join(' or '), note: 'Choose one below' } : null]));
    if (w.strength === 'strong' && w.person_id) {
      /* A driver the list does not hold was dropped without a word: the box went
         back to "Choose a driver" under a line that had just named them. */
      if (![...who.options].some((o) => o.value === String(w.person_id))) { const o = el('option', null, esc(w.name)); o.value = String(w.person_id); who.append(o); }
      who.value = String(w.person_id);
    }
    differs();
  };
  for (const x of [plate, on, time]) x.addEventListener('change', look);
  const pic = proofField(f, { need: true, label: 'Picture of the notice', hint: 'The notice, or a screenshot of it. A driver can only be charged when there is one.', door: 'car' }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Save the fine', answers: { another: 'Yes, this is another fine' },
    missing: () => [num.value.trim() ? null : 'Type the fine number.', plate.value.trim() ? null : 'Type the car\u2019s plate.', on.value ? null : 'Choose the date.', time.value ? null : 'Type the time.', digits(amount.value) ? null : 'Type the amount.', why.value.trim().length < 3 ? 'Say what it is for.' : null, pic.has() ? null : 'Add a picture of the notice, or say why there is none.', !kf.hidden && know.value.trim().length < 3 ? 'Say how you know who drove.' : null].filter(Boolean),
    ask: async (m) => { const pr = await pic.send(); if (pr.error) return { ok: false, error: pr.error }; return sendCost('/api/fines', { ...m, authority: auth.value, number: num.value.trim(), plate: plate.value.trim(), day: on.value, time: time.value, amount: amount.value.trim(), reason: why.value.trim(), pay_before: before.value || null, ...pr, person_id: who.value ? Number(who.value) : null, person_why: know.value.trim() || null }); },
    show: (box, o) => box.append(heading('What saving this will do'), note(plainDays(o.sentence)), checksList(o.checks)), done: redraw });
}

/* ── a saved fine, put right ──────────────────────────────────────────── */
function whoForm(host, r, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(r.person_id ? `Who had ${r.plate}, if not ${r.name}?` : `Who had ${r.plate} on ${dayOf(r.at)} at ${r.at.slice(11)}?`)), mustRead(esc(cap1(plainDays(r.how || r.step_label || 'nothing says who had the car')))));
  const who = personField(f, 'The driver', { key: 'person' }); who.fill(); const why = input(f, 'How you know', { key: 'why', placeholder: 'The driver says so, the handover paper' }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Save the driver', cancel, missing: () => [who.value ? null : 'Choose the driver.', why.value.trim().length < 3 ? 'Say how you know.' : null].filter(Boolean), ask: (m) => sendCost('/api/fines/driver', { ...m, id: r.id, person_id: Number(who.value), why: why.value.trim() }), show: (b, o) => b.append(note(plainDays(o.sentence)), checksList(o.checks)), done });
}
function pictureForm(host, r, d, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); const same = r.sheet_id ? d.rows.filter((x) => x.sheet_id === r.sheet_id && !x.has_proof && x.state !== 'withdrawn').length : 0; f.append(el('p', 'g-formhead', esc(`A picture for fine ${r.number}`)));
  const all = same > 1 ? choice(f, 'It shows', [{ code: 'one', label: 'This fine' }, { code: 'list', label: `All ${same} of the list ${r.sheet_name}` }], { value: 'list', key: 'which' }) : null; const pic = proofField(f, { need: true, label: 'The notice, or the list', door: 'car' }); pic.why.closest('.depfield').hidden = true; whoField(f);
  checkLine(f, { check: 'Check it', save: 'Keep the picture', cancel, missing: () => (pic.has() ? [] : ['Choose the picture or the PDF.']), ask: async (m) => { const x = await pic.send(); if (x.error) return { ok: false, error: x.error }; return sendCost('/api/fines/picture', { ...m, ...(all?.value === 'list' ? { sheet_id: r.sheet_id } : { id: r.id }), receipt_sha: x.receipt_sha }); }, show: (b, o) => b.append(note(plainDays(o.sentence))), done });
}
/* THE RULE, AND ONE YES FOR ALL OF THEM (src/fine_rule.js). The operator,
   2026-12-29: one person loads the files, another says yes to all together, and
   any fine can be changed first: name another driver, or decide it by itself in
   the list. A fine with no driver stays until a person names one. */
/** The driver each fine names on this page: one changed since stays open. */
const shownOn = (rows) => Object.fromEntries(rows.map((r) => [r.id, r.person_id ?? null]));
const AT_ONCE = 500;
function byRule(root, d, done) {
  if (!mayCharge()) return; const go = d.rows.filter((r) => r.state === 'open' && r.person_id && r.has_proof); const none2 = d.rows.filter((r) => r.state === 'open' && !r.person_id).length; if (!go.length) return;
  const p = panel('Approve by the rule', 'For somebody other than the person who loaded the fines', 'fine-rule'); root.append(p.panel); const sum = (l) => l.reduce((a, r) => a + r.amount, 0); const drv = go.filter((r) => r.rule === 'driver'); const co = go.filter((r) => r.rule === 'company');
  p.body.append(statement([{ label: 'Drivers pay', value: aed(sum(drv)), note: `${countOf(drv.length, 'fine')}, on ${countOf(new Set(drv.map((r) => r.person_id)).size, 'driver')}: whoever had the car that day` }, { label: 'The company pays', value: aed(sum(co)), note: `${countOf(co.length, 'fine')}${co.length ? ': tinting' : ''}` }, none2 ? { label: 'Left out', value: countOf(none2, 'fine'), note: 'no driver yet: name the driver in the list first' } : null]));
  const f = el('div', 'depform g-form'); p.body.append(f); whoField(f, 'Approved by'); const ids = go.slice(0, AT_ONCE).map((r) => r.id); if (go.length > AT_ONCE) f.append(mustRead(`The first ${AT_ONCE} are approved now, the rest after them.`));
  checkLine(f, { check: 'See what it will do', save: (o) => `Approve ${countOf(o.done.length, 'fine')}`, ask: (m) => sendCost('/api/fines/decide', { ...m, ids, people: shownOn(go), decision: 'rule' }), show: (b, o) => { b.append(note(plainDays(o.sentence))); if (o.checks.length) { b.append(heading('These stay open')); const ul = checksList(o.checks.slice(0, 12)); b.append(ul); if (o.checks.length > 12) b.append(mustRead(`And ${o.checks.length - 12} more.`)); } }, done });
}
/* Many fines, one answer, one reason. A fine that cannot be decided so (typed by
   the same person, no picture, nobody named) is left, and named. */
function together(host, table, d, picked, done) {
  const f = el('div', 'depform g-form f-many'); host.append(f); const says = el('p', 'g-formhead'); says.setAttribute('role', 'status'); f.append(says); const body = el('div'); f.append(body); const draw = () => { const l = d.rows.filter((r) => picked.has(String(r.id))); says.textContent = l.length ? `${countOf(l.length, 'fine')} ticked, ${aed(l.reduce((a, r) => a + r.amount, 0))}.` : 'Tick the fines that have the same answer, and decide them together.'; body.hidden = !l.length; };
  const all = el('button', 'btn', 'Tick every fine that waits'); all.type = 'button'; all.onclick = () => { const l = [...table.querySelectorAll('[data-tick]')]; const on = l.some((x) => !x.checked); for (const x of l) { x.checked = on; if (on) picked.add(x.dataset.tick); else picked.delete(x.dataset.tick); } draw(); body.dispatchEvent(new Event('input')); }; const bar = el('div', 'depactions'); bar.append(all); says.after(bar);
  const who = choice(body, 'Who pays', [{ code: 'driver', label: 'The driver of each' }, { code: 'company', label: 'The company' }], { key: 'many-decision' }); const why = input(body, 'Why', { key: 'many-why' }); whoField(body);
  checkLine(body, { check: 'See what it will do', save: (o) => `Decide ${countOf(o.done.length, 'fine')}`, missing: () => [who.value ? null : 'Say who pays.', why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean), ask: (m) => sendCost('/api/fines/decide', { ...m, ids: [...picked].map(Number), people: shownOn(d.rows.filter((r) => picked.has(String(r.id)))), decision: who.value, why: why.value.trim() }), show: (b, o) => { b.append(note(plainDays(o.sentence))); leftOut(b, o.left, { title: 'Left as they are', lead: 'number', label: 'Fine' }); }, done });
  table.addEventListener('change', (ev) => { const c = ev.target.closest('[data-tick]'); if (!c) return; if (c.checked) picked.add(c.dataset.tick); else picked.delete(c.dataset.tick); draw(); body.dispatchEvent(new Event('input')); }); draw();
}

/* ── a list of fines from a file ──────────────────────────────────────── */
function loader(host, d, back) {
  host.append(mustRead('A list of fines of any other shape, as Excel or CSV. You say which column is which, so check the first one line by line.', 'c-says')); let auth; let pic;
  sheetLoader(host, { path: '/api/fines/sheet', columns: d.columns, save: (o) => `Record ${countOf(o.rows.length, 'fine')}`, back: 'Back to the fines', again: back,
    extra: (f) => { auth = select(f, 'Who gave them, where the file does not say', [{ code: '', label: 'The file says it' }, ...d.authorities.map((a) => ({ code: a, label: a }))], { key: 'authority', value: d.authorities[0] }); pic = proofField(f, { need: true, label: 'One picture or PDF of the whole list', hint: 'A driver can only be charged when there is one.', door: 'car' }); },
    missing: () => (pic.has() ? [] : ['Add one picture or PDF of the list, or say why there is none.']), about: async (ctx) => { const x = await pic.send(); return x.error ? { error: x.error } : { ...x, authority: auth.value || null, drivers: ctx.chosen }; },
    show: (box, o, ctx, dry) => {
      leftOut(box, o.refused, { lead: 'number', label: 'Fine' }); if (o.same?.length) { box.append(heading('Recorded already')); foldRows(box, tableFrom(o.same, [{ label: 'Row', key: 'row', num: true }, { label: 'Fine', key: 'number' }, { label: 'By', key: 'by', render: (r) => esc(whoName(r.by)) }, { label: 'On', key: 'on', render: (r) => esc(dayStr(r.on)) }], { cards: true, cardLead: 'number' }), { shown: 5, total: o.same.length, noun: 'fine' }); }
      if (!o.rows.length) return; box.append(heading('Who had the car')); if (dry && o.unsure) box.append(mustRead('Where nobody is found, choose the driver now and say how you know, or leave it for later.'));
      const pickOne = (r) => `<select class="depinput" data-row="${r.row}" data-f="person_id" aria-label="Driver for fine ${esc(r.number)}"><option value="">Nobody yet</option></select><input class="depinput" data-row="${r.row}" data-f="why" placeholder="How you know" aria-label="How you know, fine ${esc(r.number)}" value="${esc(ctx.chosen[r.row]?.why || '')}" hidden>`;
      const t = tableFrom(o.rows, [{ label: 'Fine', key: 'number', render: (r) => `<b>${esc(r.number)}</b><div class="dim" data-fx="keep">${esc(r.reason || r.authority)}</div>` }, { label: 'When', key: 'at', render: (r) => `<span class="g-nw">${esc(dayOf(r.at))}, ${esc(r.at.slice(11))}</span>` }, { label: 'Car', key: 'plate', render: (r) => `${esc(r.plate)}${r.note ? `<div class="dim" data-fx="keep">${esc(r.note)}</div>` : ''}` }, { label: 'Amount', key: 'amount', num: true, render: (r) => esc(aed(r.amount)) },
        { label: 'Who had the car', key: 'name', render: (r) => (r.person_id && !ctx.chosen[r.row] ? `${esc(r.name)}<div class="dim" data-fx="keep">${esc(plainDays(r.how || ''))}</div>` : dry ? `${pickOne(r)}<div class="dim" data-fx="keep">${esc(plainDays(r.how || r.sure || ''))}</div>` : r.name ? esc(r.name) : none('nobody named')) }], { cards: true, cardLead: 'number' });
      /* Kept beside the check, not cleared by it: a name chosen here goes with the save. */
      const keep = (ev) => { const x = ev.target; if (!x.dataset.row) return; ev.stopPropagation(); const c = ctx.chosen[x.dataset.row] || {}; c[x.dataset.f] = x.value.trim() || null; if (x.dataset.f === 'person_id') { x.nextElementSibling.hidden = !x.value; if (!x.value) { delete ctx.chosen[x.dataset.row]; return; } } ctx.chosen[x.dataset.row] = c; }; t.addEventListener('input', keep); t.addEventListener('change', keep);
      foldRows(box, t, { shown: 40, total: o.rows.length, noun: 'fine' });
      if (dry) peopleList().then((l) => { for (const s of t.querySelectorAll('select[data-row]')) { const r = o.rows.find((x) => String(x.row) === s.dataset.row); const near2 = new Set((r.candidates || []).map((c) => String(c.person_id))); s.innerHTML = `<option value="">Nobody yet</option>${[...(r.candidates || []).map((c) => ({ person_id: c.person_id, name: `${c.name}, near that time` })), ...l.filter((p) => !near2.has(String(p.person_id)))].map((p) => `<option value="${esc(p.person_id)}">${esc(p.name)}</option>`).join('')}`; const c = ctx.chosen[s.dataset.row]; if (c?.person_id) { s.value = c.person_id; s.nextElementSibling.hidden = false; } } });
    } });
}
