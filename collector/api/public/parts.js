/* FLEET › SPARE PARTS — the shelf: what is on it, what to buy, what went where.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars, 2026-12-28; the routes are api/upkeep_parts.js. A part
   could be written down only as the cost of one car on the day of its bill, so a
   box of ten filters bought for the shelf was on one car or nowhere, and nobody
   could say how many were left.

   A PART COSTS ON THE DAY IT IS USED. Its supplier's bill is owed and carries
   its VAT, and is on no line of the Income Statement; the part becomes the car's
   cost when it is put on a garage visit, at the average price of what lies
   there. So nothing counts twice, and the page says it where a bill is typed.

   A person who may not see the garage's money sees the parts and not the prices.

   #parts, #parts/in, #parts/out, #parts/count, #parts/done. */
import { el, esc, panel, note, tableFrom, foldRows, countOf, plural, verdict, glance, pageFoot, tabBar, fmt } from './ui.js';
import { href } from './data.js';
import { input, select, choice, whoField, digits, today, mayCost, mayRecord, seesCosts, costsWhy } from './garage_ui.js';
import { begin, again, none } from './pay_ui.js';
import { aed, asked, heading, reasonForm, sendCost, checkLine, checksList, mustRead, plainDays, whoName, mayRecordCost, proofField } from './cost_ui.js';
import { openUnder, dayY } from './car_ui.js';

const TABS = [{ id: 'shelf', label: 'On the shelf' }, { id: 'in', label: 'Parts came in' }, { id: 'out', label: 'Put on a car' }, { id: 'count', label: 'Count the shelf' }, { id: 'done', label: 'What was done' }];
const mayParts = () => mayCost() || mayRecordCost(); const named = (p) => `${p.name}${p.number ? ` (${p.number})` : ''}`;
const DID = { bought: 'Came in', used: 'Put on a car', counted: 'Counted' };

export async function renderParts(root, param) {
  const tab = TABS.some((t) => t.id === param) ? param : 'shelf'; const g = await begin(root, '/api/upkeep/parts', 'The spare parts'); if (!g) return; const { vHost, tilesHost, d } = g; const redraw = again(() => renderParts(root, param), root); const t = d.totals; const live = d.parts.filter((p) => !p.retired_by); const buy = live.filter((p) => p.low); const money = seesCosts();
  verdict(vHost, { claim: !live.length ? 'No spare part is on the list yet.' : buy.length ? `${countOf(buy.length, 'part')} ${plural(buy.length, 'is', 'are')} to buy: ${buy.slice(0, 3).map((p) => p.name).join(', ')}${buy.length > 3 ? ` and ${buy.length - 3} more` : ''}.` : 'Nothing is to buy. Of every part the lowest amount is there.' });
  glance(tilesHost, [{ key: 'p-parts', label: 'Parts on the list', value: t.parts, sub: `${countOf(live.filter((p) => p.on_shelf > 0).length, 'part')} on the shelf` }, { key: 'p-buy', label: 'To buy', value: t.to_buy, sub: 'fewer there than the lowest amount' }, money ? { key: 'p-worth', label: 'What the shelf cost', value: aed(t.worth), sub: t.no_price ? `${countOf(t.no_price, 'part')} without a price: paid before this list` : 'with VAT, not a cost until used' } : { key: 'p-worth', label: 'What the shelf cost', na: costsWhy() }]);
  root.append(tabBar(TABS, tab, (id) => href('parts', id === 'shelf' ? null : id)));
  if (tab === 'in') came(root, d, live, redraw); else if (tab === 'out') used(root, d, live, redraw); else if (tab === 'count') count(root, live, redraw); else if (tab === 'done') moves(root, d, redraw, money); else shelf(root, d, live, redraw, money);
  pageFoot({ basis: 'A part is a cost of the car on the day it is put on a garage visit, at the average price of what lies there. Its bill is owed to the supplier from the day it is typed, and is on no line of the Income Statement.', colophon: [countOf(t.parts, 'part'), 'Dubai time'] }, root);
}
const stop = (P) => { if (mayParts()) return false; P.body.append(note('Your role can read the spare parts and not record them.', 'warn')); return true; };

/* ── the shelf ────────────────────────────────────────────────────────── */
function shelf(root, d, live, redraw, money) {
  const P = panel('On the shelf', live.length ? 'What is to buy stands first' : null, 'parts-shelf'); root.append(P.panel); const rows = [...live].sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name));
  if (!rows.length) P.body.append(note('Nothing is on the list yet. Add the first part below, then count what lies there.'));
  else { const t = tableFrom(rows, [{ label: 'Part', key: 'name', render: (p) => `<b>${esc(p.name)}</b><div class="dim" data-fx="keep">${esc([p.number, p.fits ? `fits ${p.fits}` : null, p.work].filter(Boolean).join(', '))}</div>` }, { label: 'Where it lies', key: 'place', render: (p) => (p.place ? esc(p.place) : none('not said')) },
      { label: 'There now', key: 'on_shelf', num: true, render: (p) => `<b>${esc(fmt(p.on_shelf))}</b>${p.low ? `<div data-fx="keep"><b>buy ${esc(fmt(p.buy))}</b></div>` : ''}${p.waits ? `<div class="dim" data-fx="keep">${esc(fmt(p.waits))} ${p.waits === 1 ? 'waits' : 'wait'} for the bill to be approved</div>` : ''}` }, { label: 'Keep at least', key: 'keep_at_least', num: true, render: (p) => esc(fmt(p.keep_at_least)) }, { label: 'Used in 90 days', key: 'used_90', num: true, render: (p) => esc(fmt(p.used_90)) },
      ...(money ? [{ label: 'One costs', key: 'each', num: true, render: (p) => (p.worth ? esc(aed(p.each)) : none(p.on_shelf ? 'no price' : 'none there')) }, { label: 'Together', key: 'worth', num: true, render: (p) => (p.worth ? esc(aed(p.worth)) : none('nothing')) }] : []), { label: 'Counted', key: 'counted_on', render: (p) => (p.counted_on ? `<span class="g-nw">${esc(dayY(p.counted_on))}</span>` : none('never')) },
      { label: 'Action', key: 'go', render: (p) => (mayParts() ? `<div class="g-acts"><button type="button" class="btn g-act" data-do="change" data-id="${p.id}">Change it</button>${p.on_shelf ? '' : `<button type="button" class="btn g-act" data-do="off" data-id="${p.id}">Take it off</button>`}</div>` : none('nothing to do')) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'parts' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const p = d.parts.find((x) => String(x.id) === b.dataset.id); openUnder(t, b, (h, cancel) => (b.dataset.do === 'change' ? partForm(h, d, p, { done: redraw, cancel }) : offForm(h, p, { done: redraw, cancel }))); }); foldRows(P.body, t, { shown: 25, total: rows.length, noun: 'part', key: 'parts' }); }
  if (!mayParts()) return; const A = panel('Add a part to the list', null, 'part-add'); root.append(A.panel); partForm(A.body, d, null, { done: redraw });
}
function partForm(host, d, p, { done, cancel = null }) {
  const f = el('div', 'depform g-form'); host.append(f); if (p) f.append(el('p', 'g-formhead', esc(`Change ${named(p)}`))); const g = el('div', 'g-grid'); f.append(g); const v = (k) => (p?.[k] == null ? '' : String(p[k]));
  const name = input(g, 'Name', { key: 'name', value: v('name'), placeholder: 'Oil filter' }); const number = input(g, 'Part number', { key: 'number', value: v('number'), placeholder: 'As printed on the box' }); const fits = input(g, 'Which models it fits', { key: 'fits', value: v('fits') }); const place = input(g, 'Where it lies', { key: 'place', value: v('place'), placeholder: 'Shelf A' });
  const keep = input(g, 'Keep at least', { mode: 'numeric', key: 'keep_at_least', value: p ? v('keep_at_least') : '', hint: 'You are told to buy when fewer are left.' }); const work = select(g, 'Used for', [{ code: '', label: 'Choose the work' }, ...d.works.map((w) => ({ code: w.code, label: w.label }))], { key: 'work_type', value: v('work_type') }); whoField(f);
  checkLine(f, { check: 'Check it', save: p ? 'Save the change' : 'Add the part', cancel, missing: () => [name.value.trim() ? null : 'Type the name.', work.value ? null : 'Choose what it is used for.'].filter(Boolean),
    ask: (m) => sendCost('/api/upkeep/part', { ...m, ...(p ? { id: p.id } : {}), name: name.value.trim(), number: number.value.trim() || null, fits: fits.value.trim() || null, place: place.value.trim() || null, keep_at_least: keep.value.trim() || '0', work_type: work.value }), show: (b, o) => b.append(note(plainDays(o.sentence))), done });
}
function offForm(host, p, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(`Take ${named(p)} off the list`))); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Take it off', cancel, ask: (m) => sendCost('/api/upkeep/part', { ...m, id: p.id, retire: true }), show: (b, o) => b.append(note(plainDays(o.sentence))), done });
}

/* ── lines of parts, on a bill or on a car ────────────────────────────── */
function lines(f, parts, { cost = false, start = null } = {}) {
  const box = el('div', 'p-lines'); f.append(box); const rows = []; const opt = () => `<option value="">Choose the part</option>${parts.map((p) => `<option value="${p.id}">${esc(named(p))}${cost ? '' : `, ${esc(fmt(p.on_shelf))} there${p.waits ? `, ${esc(fmt(p.waits))} of them wait for the bill` : ''}`}</option>`).join('')}`;
  const add = (id = '') => { const n = rows.length + 1; const r = el('div', 'p-line'); const cell = (label, k, more = '') => `<label><span>${esc(label)}</span><input class="depinput" data-f="${k}" inputmode="decimal" autocomplete="off" aria-label="${esc(label)}, line ${n}"${more}></label>`; r.innerHTML = `<label class="p-part"><span>Part</span><select class="depinput" data-f="part_id" aria-label="Part, line ${n}">${opt()}</select></label>${cell('How many', 'qty')}${cost ? `${cell('Together before VAT (AED)', 'net')}${cell('VAT (AED)', 'vat')}` : ''}<button type="button" class="btn" data-less aria-label="Take line ${n} off">Take off</button>`; box.append(r); rows.push(r); if (id) r.querySelector('select').value = String(id);
    r.querySelector('[data-less]').onclick = () => { if (rows.length < 2) { for (const x of r.querySelectorAll('[data-f]')) x.value = ''; } else { rows.splice(rows.indexOf(r), 1); r.remove(); } f.dispatchEvent(new Event('input')); }; };
  add(start); const more = el('button', 'btn g-add', 'Another part'); more.type = 'button'; more.onclick = () => add(); f.append(more);
  const read = () => rows.map((r) => Object.fromEntries([...r.querySelectorAll('[data-f]')].map((x) => [x.dataset.f, x.value.trim()]))).filter((r) => Object.values(r).some(Boolean));
  return { read, missing: () => { const l = read(); if (!l.length) return ['Choose at least one part.']; return l.some((r) => !r.part_id) ? ['Choose the part on every line.'] : l.some((r) => !r.qty) ? ['Type how many on every line.'] : cost && l.some((r) => !r.net || r.vat === '') ? ['Type the price and the VAT on every line. Type 0 where the bill shows no VAT.'] : []; } };
}
const saidLines = (b, o) => { b.append(heading('What saving this will do'), mustRead(esc(plainDays(o.sentence)), 'c-says')); if (o.checks?.length) b.append(heading('Checked for you'), checksList(o.checks)); b.append(tableFrom(o.lines, [{ label: 'Part', key: 'name' }, { label: 'There before', key: 'was', num: true, render: (r) => esc(fmt(r.was)) }, { label: 'There after', key: 'now', num: true, render: (r) => esc(fmt(r.now)) }, ...(o.lines.some((r) => r.worth) ? [{ label: 'Cost with VAT', key: 'worth', num: true, render: (r) => esc(aed(Math.abs(r.worth || 0))) }] : [])], { cards: true, cardLead: 'name' })); };
const needPart = (P) => P.body.append(mustRead(`No part is on the list yet. <a class="btn primary" href="${esc(href('parts'))}">Add the first part</a>`, 'c-says'));

function came(root, d, live, redraw) {
  const P = panel('Parts came in', 'The supplier\u2019s bill, and what was in the box', 'parts-in'); root.append(P.panel); if (stop(P)) return; if (!live.length) { needPart(P); return; }
  const f = el('div', 'depform g-form'); P.body.append(f); const open = d.bills.filter((b) => ['counts', 'waiting'].includes(b.state) && b.left > 0); const from = asked().get('bill');
  const which = choice(f, 'Their bill', [{ code: 'new', label: 'Type it now' }, { code: 'old', label: `It is in the cost book${open.length ? ` (${open.length})` : ''}` }], { key: 'which', value: from ? 'old' : 'new', onPick: () => sync() });
  const old = el('div'); f.append(old); const pick = select(old, 'Which bill', [{ code: '', label: open.length ? 'Choose the bill' : 'No bill for spare parts waits for its parts' }, ...open.map((b) => ({ code: String(b.id), label: `${b.supplier || 'No supplier'}${b.invoice_number ? `, ${b.invoice_number}` : ''}, ${dayY(b.bill_date)}: ${aed(b.left)} before VAT without a part` }))], { key: 'entry_id', value: from || '' }); if (!open.length) old.append(mustRead('A bill typed under Record a cost as "Spare parts for the shelf" stands here until its parts are on the list.', 'depnote'));
  const fresh = el('div'); f.append(fresh); const g = el('div', 'g-grid'); fresh.append(g); const sup = select(g, 'Supplier', [{ code: '', label: 'Choose the supplier' }, ...d.suppliers.map((s) => ({ code: String(s.id), label: s.name })), { code: 'new', label: 'A new supplier' }], { key: 'supplier' }); const sn = input(g, 'Name of the new supplier', { key: 'supplier_name' });
  const no = input(g, 'Number of the bill', { key: 'invoice_number' }); const bd = input(g, 'Date of the bill', { type: 'date', max: today(), value: today(), key: 'bill_date' }); const total = input(g, 'Total of the bill with VAT (AED)', { mode: 'decimal', key: 'total', hint: 'The parts below must come to the same.' }); const pic = proofField(fresh, { need: true, hint: 'A photo of the bill, or its PDF.', door: 'car' });
  f.append(heading('What came')); const on = input(f, 'Came in on', { type: 'date', max: today(), value: today(), key: 'on_day' }); const L = lines(f, live, { cost: true, start: asked().get('part') }); const sum = el('p', 'depnote'); sum.dataset.fx = 'keep'; f.append(sum); whoField(f);
  function sync() { const o = which.value === 'old'; old.hidden = !o; fresh.hidden = o; sn.closest('.depfield').hidden = sup.value !== 'new'; } sup.addEventListener('change', sync); sync();
  const add = () => { const t = L.read().reduce((a, r) => a + (digits(r.net) ? Number(r.net.replace(/,/g, '')) : 0) + (digits(r.vat) ? Number(r.vat.replace(/,/g, '')) : 0), 0); sum.textContent = t ? `These parts come to ${aed(t)} with VAT.` : ''; }; f.addEventListener('input', add);
  checkLine(f, { check: 'See what it will do', save: (o) => (o.needs_second ? 'Save, and send the bill for approval' : 'Put them on the shelf'), missing: () => [...(which.value === 'old' ? [pick.value ? null : 'Choose the bill.'] : [sup.value ? null : 'Choose the supplier.', sup.value === 'new' && !sn.value.trim() ? 'Type the name of the supplier.' : null, bd.value ? null : 'Choose the date of the bill.', digits(total.value) ? null : 'Type the total of the bill.', pic.has() ? null : 'Add a picture of the bill, or say why there is none.']), ...L.missing()].filter(Boolean),
    ask: async (m) => { const body = { ...m, on_day: on.value, rows: L.read() }; if (which.value === 'old') return sendCost('/api/upkeep/parts/bought', { ...body, entry_id: pick.value }); const x = await pic.send(); if (x.error) return { ok: false, error: x.error }; return sendCost('/api/upkeep/parts/bought', { ...body, bill: { supplier_id: sup.value === 'new' ? null : sup.value, supplier: sup.value === 'new' ? { name: sn.value.trim(), kind: 'other' } : null, invoice_number: no.value.trim() || null, bill_date: bd.value, total: total.value.trim(), ...x } }); }, show: saidLines, done: redraw });
}

function used(root, d, live, redraw) {
  const P = panel('Put a part on a car', 'It goes on the garage visit, and into the cost of the car', 'parts-out'); root.append(P.panel); if (stop(P)) return; const there = live.filter((p) => p.on_shelf > 0); if (!live.length) { needPart(P); return; } if (!there.length) { P.body.append(note('Nothing is on the shelf by this list. Record what came in, or count the shelf.')); return; }
  const f = el('div', 'depform g-form'); P.body.append(f); const want = asked().get('visit') || ''; const visit = select(f, 'Garage visit', [{ code: '', label: d.visits.length ? 'Choose the visit' : 'No car is on a garage visit' }, ...d.visits.map((v) => ({ code: String(v.id), label: `${v.plate}, ${v.open ? 'in a garage since' : 'was in a garage on'} ${dayY(v.in_day)}${v.garage ? `, ${v.garage}` : ''}` }))], { key: 'visit_id', value: d.visits.some((v) => String(v.id) === want) ? want : '' });
  if (mayRecord()) visit.after(el('p', 'depnote', `The car is not on a visit? <a class="lnk" href="${esc(href('garage-visit', 'new'))}">Open one first</a>. Our own workshop is a garage too.`)); const L = lines(f, there, { start: asked().get('part') }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Put it on the car', missing: () => [visit.value ? null : 'Choose the garage visit.', ...L.missing()].filter(Boolean), ask: (m) => sendCost('/api/upkeep/parts/used', { ...m, visit_id: visit.value, rows: L.read() }), show: saidLines, done: redraw });
}

function count(root, live, redraw) {
  const P = panel('Count the shelf', 'Type what you find. A difference needs a reason', 'parts-count'); root.append(P.panel); if (stop(P)) return; if (!live.length) { needPart(P); return; } const f = el('div', 'depform g-form'); P.body.append(f); const got = new Map();
  const t = tableFrom([...live].sort((a, b) => String(a.place || '\uffff').localeCompare(String(b.place || '\uffff')) || a.name.localeCompare(b.name)), [{ label: 'Part', key: 'name', render: (p) => `<b>${esc(p.name)}</b><div class="dim" data-fx="keep">${esc([p.number, p.place].filter(Boolean).join(', '))}</div>` }, { label: 'By the list', key: 'on_shelf', num: true, render: (p) => esc(fmt(p.on_shelf)) },
    { label: 'Found', key: 'found', render: (p) => `<input class="depinput" data-f="counted" data-id="${p.id}" inputmode="decimal" autocomplete="off" aria-label="Found of ${esc(p.name)}">` }, { label: 'Why it differs', key: 'why', render: (p) => `<input class="depinput" data-f="why" data-id="${p.id}" aria-label="Why ${esc(p.name)} differs" placeholder="${p.moves ? 'Broken, lost, used and not written down' : 'Not needed for the first count'}">` }], { cards: true, cardLead: 'name' }); f.append(t);
  t.addEventListener('input', (ev) => { const i = ev.target; if (!i.dataset.f) return; got.set(i.dataset.id, { ...got.get(i.dataset.id), [i.dataset.f]: i.value.trim() }); }); const rows = () => [...got].filter(([, r]) => r.counted).map(([part_id, r]) => ({ part_id, ...r })); whoField(f);
  checkLine(f, { check: 'See the difference', save: 'Save the count', missing: () => (rows().length ? [] : ['Type what you found of at least one part.']), ask: (m) => sendCost('/api/upkeep/parts/count', { ...m, rows: rows() }), show: saidLines, done: redraw });
}

function moves(root, d, redraw, money) {
  const P = panel('What was done', d.moves.length ? 'The newest first' : null, 'parts-done'); root.append(P.panel); if (!d.moves.length) { P.body.append(note('Nothing was recorded yet.')); return; }
  const t = tableFrom(d.moves, [{ label: 'Day', key: 'on_day', render: (m) => `<span class="g-nw">${esc(dayY(m.on_day))}</span>` }, { label: 'Part', key: 'name', render: (m) => `<b>${esc(m.name)}</b>${m.number ? `<div class="dim">${esc(m.number)}</div>` : ''}` },
    { label: 'What', key: 'kind', render: (m) => `${DID[m.kind]}${m.plate ? ` <a class="lnk" href="${esc(href('garage-visit', m.visit_id))}">${esc(m.plate)}</a>` : ''}${m.undone_by ? `<div data-fx="keep"><b>Taken back by ${esc(whoName(m.undone_by))}</b>: ${esc(m.undone_why)}</div>` : m.kind === 'counted' ? `<div class="dim" data-fx="keep">${esc(fmt(m.counted))} found. ${esc(m.why)}</div>` : ''}` },
    { label: 'Pieces', key: 'qty', num: true, render: (m) => `${m.qty > 0 ? '+' : m.qty < 0 ? '\u2212' : ''}${esc(fmt(Math.abs(m.qty)))}` }, ...(money ? [{ label: 'With VAT', key: 'worth', num: true, render: (m) => (m.worth ? esc(aed(Math.abs(m.worth))) : none('no price')) }] : []), { label: 'By', key: 'entered_by', render: (m) => esc(whoName(m.entered_by)) },
    { label: 'Action', key: 'go', render: (m) => (m.may_undo && mayParts() ? `<button type="button" class="btn g-act" data-do="back" data-id="${m.id}">Take it back</button>` : none('nothing to do')) }], { cards: true, cardLead: 'name' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const m = d.moves.find((x) => String(x.id) === b.dataset.id); openUnder(t, b, (h, cancel) => whoField(reasonForm(h, { title: `Take back: ${m.name}, ${DID[m.kind].toLowerCase()} on ${dayY(m.on_day)}`, hint: m.kind === 'used' ? 'The part is on the shelf again and off the garage visit.' : m.kind === 'bought' ? 'The bill stays in the cost book, with nothing on it.' : null, save: 'Take it back', send: (y) => sendCost('/api/upkeep/parts/undo', { ...y, id: m.id }), done: redraw, cancel }).who)); });
  foldRows(P.body, t, { shown: 25, total: d.moves.length, noun: 'line', key: 'parts-done' }); if (d.truncated) P.body.append(note('The newest 200 are shown.'));
}
