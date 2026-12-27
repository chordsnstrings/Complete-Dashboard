/* RECORD › FINE — the notice, the driver who had the car, and who pays.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.3 and 4.5; mockup new-fine. The app finds who
   was driving at that minute from the bookings and says how sure it is; a
   named person decides who pays. Nothing is charged by typing a fine.

   One fine number exists once. A driver is charged only with the picture of the
   notice, by somebody other than the person who typed it, as ONE line on his
   account, and then it is no cost of the company (api/fine_routes.js).

   NOT HERE. The mockup's "Ask the driver" needs the driver's own page (Stage
   6), and a signed handover is not recorded anywhere yet. */
import { el, esc, panel, note, tableFrom, statement, glance, pageFoot, countOf, dayStr, entity } from './ui.js';
import { href } from './data.js';
import { whoField, input, select, digits, today } from './garage_ui.js';
import { aed, asked, read, sendCost, checkLine, checksList, heading, personField, proofField, reasonForm, mayCharge, mayRecordCost, whoName, mustRead, plainDays, cap1 } from './cost_ui.js';
import { openUnder } from './recordcost.js';
import { again, begin, dayOf, lead, near, none } from './pay_ui.js';

const STATE = { open: 'Nobody decided yet', 'driver pays': 'The driver pays', 'company pays': 'The company pays', undone: 'Its cost was undone', withdrawn: 'Taken out' };

export async function renderFine(root) {
  const g = await begin(root, '/api/fines', 'The fines'); if (!g) return;
  const { vHost, tilesHost, d } = g; const t = d.totals; const redraw = again(() => renderFine(root), root); const M = asked().get('month');
  lead(vHost, { claim: t.open ? `${countOf(t.open, 'fine')} ${t.open === 1 ? 'waits' : 'wait'} for somebody to decide who pays: ${near(t.open_amount)}.` : 'No fine waits for a decision.', sub: 'The app finds who was driving. A person decides who pays.' });
  glance(tilesHost, [{ key: 'f-open', label: 'Nobody decided yet', value: t.open, sub: near(t.open_amount) }, { key: 'f-late', label: 'Past the day to pay', value: t.late, sub: t.late ? 'decide these first' : 'none' }, { key: 'f-driver', label: 'Drivers pay', value: near(t.driver), sub: 'all fines recorded here' }, { key: 'f-company', label: 'The company pays', value: near(t.company), sub: 'all fines recorded here' }]);

  const p = panel('Record a fine', null, 'fine-form'); root.append(p.panel);
  if (!mayRecordCost()) p.body.append(note('You can read the fines. Recording one needs another permission.')); else form(p.body, d, redraw);

  const rows = M ? d.rows.filter((r) => r.at.slice(0, 7) === M.slice(0, 7)) : d.rows;
  const l = panel(M ? `Fines of ${plainMonth(M)}` : 'Every fine', M ? null : 'The ones to decide come first.', 'fine-list'); root.append(l.panel);
  if (M) l.body.append(mustRead(`<a class="lnk" href="${href('fine')}">Show every fine</a>`));
  if (!rows.length) l.body.append(note(M ? 'No fine of this month is recorded.' : 'No fine is recorded yet.'));
  else {
    const b = (k, id, words, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${k}" data-id="${id}">${words}</button>`;
    const acts = (r) => { const o = []; if (r.state === 'open' && mayCharge()) { if (r.person_id && r.has_proof) o.push(b('driver', r.id, 'The driver pays', true)); o.push(b('company', r.id, 'The company pays')); } if (['open', 'undone'].includes(r.state) && mayRecordCost()) o.push(b('out', r.id, 'Take it out')); return o.length ? `<div class="g-acts">${o.join('')}</div>` : none('nothing to do'); };
    const tb = tableFrom(rows, [
      { label: 'Fine', key: 'number', render: (r) => `<b>${esc(r.number)}</b><div class="dim" data-fx="keep">${esc(r.authority)}. ${esc(r.reason)}</div>` },
      { label: 'When', key: 'at', render: (r) => `<span class="g-nw">${esc(dayOf(r.at))}, ${esc(r.at.slice(11))}</span>` }, { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Amount', key: 'amount', num: true, render: (r) => aed(r.amount) }, { label: 'Pay before', key: 'pay_before', render: (r) => (r.pay_before ? `${esc(dayStr(r.pay_before))}${r.late ? '<div data-fx="keep"><b>past</b></div>' : ''}` : none('not on the notice')) },
      { label: 'Who had the car', key: 'name', render: (r) => (r.person_id ? `${entity('driver', r.ext_id, r.name)}<div class="dim pay-why" data-fx="keep">${esc(r.person_why || r.how || '')}</div>` : `${none('nobody named')}<div class="dim pay-why" data-fx="keep">${esc(r.how || '')}</div>`) },
      { label: 'Who pays', key: 'state', render: (r) => `${r.state === 'open' ? `<b>${esc(STATE.open)}</b>` : esc(STATE[r.state])}<div class="dim" data-fx="keep">${esc(r.withdrawn_by ? `${whoName(r.withdrawn_by)}: ${r.withdrawn_why}` : r.decided_by ? `${whoName(r.decided_by)}, ${dayStr(r.decided_on)}: ${r.decision_why}` : `Typed by ${whoName(r.entered_by)}, ${dayStr(r.entered_on)}${r.has_proof ? '' : '. No picture, so no driver can be charged'}`)}</div>` },
      { label: 'Action', render: acts }], { cards: true, cardLead: 'number', sortable: true, sortId: 'fines' });
    tb.addEventListener('click', (ev) => { const x = ev.target.closest('button[data-do]'); if (!x) return; const r = d.rows.find((y) => String(y.id) === x.dataset.id); const k = x.dataset.do;
      openUnder(tb, x, (host, cancel) => {
        if (k === 'out') { whoField(reasonForm(host, { title: `Take out fine ${r.number}`, hint: 'Typed by mistake, or cancelled by the police. It stays on the list as taken out.', save: 'Take it out', send: (y) => sendCost('/api/fines/withdraw', { ...y, id: r.id }), done: redraw, cancel }).who); return; }
        const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', k === 'driver' ? `${esc(r.name)} pays ${esc(aed(r.amount))}. How we know it was him: ${esc(r.person_why || r.how)}` : `The company pays ${esc(aed(r.amount))}. Nothing goes on any driver\u2019s account.`));
        const why = input(f, 'Why', { key: 'why' }); whoField(f);
        checkLine(f, { check: 'See what it will do', save: 'Save the decision', cancel, missing: () => (why.value.trim().length < 3 ? ['Say why, in a few words.'] : []), ask: (m) => sendCost('/api/fines/decide', { ...m, id: r.id, decision: k, why: why.value.trim() }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw });
      }); });
    l.body.append(tb);
  }
  pageFoot({ basis: 'What a driver bears is money he owes the company, taken off by the pay run inside the legal limits. It is not a company cost. What the company bears is a cost of the car.', colophon: [countOf(d.rows.length, 'fine'), 'Dubai time'] }, root);
}
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const plainMonth = (m) => `${NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

function form(host, d, redraw) {
  const f = el('div', 'depform g-form'); host.append(f); const g = el('div', 'g-grid'); f.append(g);
  const auth = select(g, 'Who gave it', d.authorities.map((a) => ({ code: a, label: a })), { value: d.authorities[0], key: 'authority' }); const num = input(g, 'Fine number', { key: 'number', hint: 'The same number can be recorded once.' });
  const plate = input(g, 'Car', { key: 'plate', placeholder: 'Plate', list: 'fine-plates' }); const dl = el('datalist'); dl.id = 'fine-plates'; g.append(dl);
  read('/api/costs/form').then((x) => { dl.innerHTML = x.cars.map((c) => `<option value="${esc(c.plate)}">${esc([c.make, c.model].filter(Boolean).join(' '))}</option>`).join(''); }).catch(() => {}); /* a plate can be typed without the list */ const amount = input(g, 'Amount (AED)', { mode: 'decimal', key: 'amount' });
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
         back to "Choose a driver" under a line that had just named him. */
      if (![...who.options].some((o) => o.value === String(w.person_id))) { const o = el('option', null, esc(w.name)); o.value = String(w.person_id); who.append(o); }
      who.value = String(w.person_id);
    }
    differs();
  };
  for (const x of [plate, on, time]) x.addEventListener('change', look);
  const pic = proofField(f, { need: true, hint: 'The notice, or a screenshot of it. A driver can only be charged when there is one.' }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Save the fine', answers: { another: 'Yes, this is another fine' },
    missing: () => [num.value.trim() ? null : 'Type the fine number.', plate.value.trim() ? null : 'Type the car\u2019s plate.', on.value ? null : 'Choose the date.', time.value ? null : 'Type the time.', digits(amount.value) ? null : 'Type the amount.', why.value.trim().length < 3 ? 'Say what it is for.' : null, pic.has() ? null : 'Add a picture of the notice, or say why there is none.', !kf.hidden && know.value.trim().length < 3 ? 'Say how you know who drove.' : null].filter(Boolean),
    ask: async (m) => { const pr = await pic.send(); if (pr.error) return { ok: false, error: pr.error }; return sendCost('/api/fines', { ...m, authority: auth.value, number: num.value.trim(), plate: plate.value.trim(), day: on.value, time: time.value, amount: amount.value.trim(), reason: why.value.trim(), pay_before: before.value || null, ...pr, person_id: who.value ? Number(who.value) : null, person_why: know.value.trim() || null }); },
    show: (box, o) => box.append(heading('What saving this will do'), note(plainDays(o.sentence)), checksList(o.checks)), done: redraw });
}
