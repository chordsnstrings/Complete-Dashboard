/* RECORD › OFFICE CASH BOX: what is in the box, and what it was counted at.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, findings M4 and M6 and the month close's own line "the app
   cannot check the office cash". Nobody could say what should be in the box: a
   hand-in was on the driver's account, a bill paid from the box was on nobody's.

   THE BOX KNOWS MOST OF IT BY ITSELF. Cash a driver hands in goes in; an advance
   or a supplier paid in cash comes out, read from where they are recorded
   (api/cash_box.js). Only three things are typed here: cash put in from
   somewhere else, cash paid out for a small purchase, cash taken to the bank.

   A PURCHASE IS A COST ONCE. The cash desk writes what was bought, with the
   picture. Finance turns the same line into a cost in the cost book in one
   step, or says which bill or cost it already is. Until then it is on the
   list "not in the cost book yet", and in no cost figure.

   The figure starts from the last count. A box that was never counted has no
   figure, and the page says so: a nought there would be a lie. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, verdict, glance, glanceBand, pageFoot, pill } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { whoField, field, input, select, choice, digits, today } from './garage_ui.js';
import { read, aed, sendCost, proofField, checkLine, checksList, heading, sums, mustRead, whoName, plainDays, reasonForm, mayRecordCost, peopleList, shortLabel } from './cost_ui.js';
import { redrawer, onAct, acts, small, nameForm } from './company_ui.js';
import { mayCash, waitActs, waitForm } from './cashwait.js';
import { receiptLink } from './cash_receipt.js';

const KIND = { put_in: 'Put in', paid: 'Paid out', to_bank: 'Taken to the bank' };
const mayPolicy = () => canDo('cash.policy');
const signed = (v) => `${v > 0 ? '+' : '\u2212'}${aed(Math.abs(v))}`;
const less = (v) => `${aed(Math.abs(v))} ${v > 0 ? 'more' : 'less'} than it should be`;

/** The first sentence: what should be in the box now. */
export function boxLine(d) {
  const b = d.boxes; const never = b.filter((x) => x.should_hold == null);
  if (never.length === b.length) return b.length === 1 ? 'Nobody can say what is in the office cash box: it was never counted.' : 'Nobody can say what is in the cash boxes: none was ever counted.';
  const known = b.filter((x) => x.should_hold != null);
  return `${known.map((x) => `${b.length === 1 ? 'The office cash box' : x.name} should hold ${aed(x.should_hold)}`).join('. ')}.${never.length ? ` ${never.map((x) => x.name).join(' and ')} was never counted.` : ''}`;
}

export async function renderCashBox(root, param) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await read('/api/cash/box'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The office cash box could not be read: ${e.message}`, 'err')); return null; }
  if (!root.isConnected) return null; tilesHost.innerHTML = ''; const redraw = redrawer(root, (r) => renderCashBox(r, param));
  const b = d.boxes.find((x) => x.box === param) || d.boxes[0]; const last = d.counts.find((c) => c.box === b.box && c.last); const many = d.boxes.length > 1; const never = b.should_hold == null;
  verdict(vHost, { claim: boxLine(d) });
  if (many) { const s = el('div', 'depform g-form'); band.append(s); const x = select(s, 'Box', d.boxes.map((y) => ({ code: y.box, label: y.name })), { value: b.box, key: 'box' }); x.onchange = () => { location.hash = href('cash-box', x.value); }; }
  glance(tilesHost, [
    { key: 'cb-should', label: 'Should be in the box', value: never ? null : aed(b.should_hold), na: never ? 'the box was never counted' : null, sub: never ? '' : `since the count of ${dayStr(b.count.on)}` },
    { key: 'cb-in', label: 'Came in since', value: never ? null : aed(b.came_in), na: never ? 'the box was never counted' : null, sub: '' },
    { key: 'cb-out', label: 'Went out since', value: never ? null : aed(b.went_out), na: never ? 'the box was never counted' : null, sub: '' },
    { key: 'cb-count', label: 'Last count', value: last ? aed(last.total) : null, na: last ? null : 'the box was never counted', sub: last ? `${dayStr(last.counted_on)}, by ${last.counted_by}${last.difference ? `, ${less(last.difference)}` : ''}` : '' },
  ]);

  const waits = d.moves.filter((m) => m.state === 'waiting'); if (waits.length) waitingBox(root, waits, redraw, d);
  const buys = d.moves.filter((m) => m.wants_cost); if (buys.length) buyPanel(root, buys, redraw);
  if (mayCash()) { countPanel(root, d, b, redraw); movePanel(root, d, b, redraw); } else root.append(note('Your role reads the cash box and does not write in it.'));
  linesPanel(root, b, d, redraw); movesPanel(root, d, many, redraw); countsPanel(root, d, many, redraw); settingPanel(root, d, redraw);
  pageFoot({ basis: 'What should be in the box is the last count, plus what came in and less what went out after it.' });
  return null;
}

/* ── count it ──────────────────────────────────────────────────────────── */
function countPanel(root, d, b, redraw) {
  const p = panel('Count the box', b.counted_today ? 'It was counted today already. A second count takes its place.' : null, 'cash-count'); root.append(p.panel);
  const f = el('div', 'depform g-form'); p.body.append(f); const grid = el('div', 'cx-pieces'); f.append(grid); const boxes = new Map();
  for (const v of d.pieces) {
    const w = el('label', 'cx-piece'); const i = el('input', 'depinput'); i.inputMode = 'numeric'; i.autocomplete = 'off'; i.dataset.piece = v; const says = el('span', 'cx-sub'); w.append(el('span', 'cx-face', esc(v < 1 ? `${v * 100} fils` : `AED ${v.toLocaleString('en-US')}`)), i, says); grid.append(w); boxes.set(v, { i, says });
  }
  const sum = el('p', 'cx-sum'); sum.setAttribute('role', 'status'); sum.dataset.fx = 'keep'; f.append(sum);
  const why = input(f, 'Why it differs, as far as you know', { key: 'why' }); const whyBox = why.closest('.depfield'); whyBox.hidden = true;
  const total = () => { let t = 0; let bad = false; for (const [v, { i, says }] of boxes) { const s = i.value.trim(); const ok = !s || /^\d{1,6}$/.test(s); i.toggleAttribute('aria-invalid', !ok); if (!ok) bad = true; const part = ok ? Number(s || 0) * Math.round(v * 100) : 0; says.textContent = s && ok ? aed(part / 100) : ''; t += part; } return { t: t / 100, bad, any: [...boxes.values()].some((x) => x.i.value.trim()) }; };
  const show = () => {
    const { t, bad, any } = total(); const diff = b.should_hold == null || !any || bad ? null : Math.round((t - b.should_hold) * 100) / 100; whyBox.hidden = !diff;
    sum.innerHTML = bad ? 'One of the numbers is not a whole number.' : !any ? 'Type how many of each note and coin there are.' : `<b>${esc(aed(t))}</b> counted. ${b.should_hold == null ? 'It is the first count, so there is nothing to compare it with.' : diff ? `The box should hold ${esc(aed(b.should_hold))}: ${esc(aed(Math.abs(diff)))} ${diff > 0 ? 'more' : 'less'}.` : 'That is what the box should hold.'}`;
  };
  grid.addEventListener('input', show); show();
  const by = input(f, 'Counted by', { key: 'counted_by', hint: 'The person who had the money in hand.' }); whoField(f);
  checkLine(f, { check: 'Check the count', save: 'Save the count', asks: { ask_empty: ['Yes, the box is empty', { empty: true }] },
    missing: () => { const { bad } = total(); return [bad ? 'Type whole numbers only.' : null, by.value.trim() ? null : 'Say who counted the box.', !whyBox.hidden && why.value.trim().length < 3 ? 'Say why it differs, in a few words.' : null].filter(Boolean); },
    ask: async (x) => { const o = await sendCost('/api/cash/box/count', { ...x, box: b.box, pieces: Object.fromEntries([...boxes].map(([v, y]) => [v, y.i.value.trim()]).filter(([, s]) => s)), counted_by: by.value.trim(), why: whyBox.hidden ? '' : why.value.trim() }); if (o.ask_why) whyBox.hidden = false; return o; },
    show: (box, o) => box.append(sums([o.expected == null ? null : { label: 'Should be in the box', value: aed(o.expected) }, { label: 'Counted', value: aed(o.total), kind: 'total' }, o.difference ? { label: 'Difference', value: signed(o.difference), note: why.value.trim() } : null]), ...(o.checks.length ? [checksList(o.checks)] : []), mustRead('From this count on, what should be in the box starts again.')), done: redraw });
}

/* ── cash in or out that the app cannot know ───────────────────────────── */
function movePanel(root, d, b, redraw) {
  const p = panel('Write down cash in or out', 'Hand-ins, advances and suppliers paid in cash come here by themselves.', 'cash-move'); root.append(p.panel);
  const f = el('div', 'depform g-form'); p.body.append(f); const more = el('div', 'g-acc cx-more'); let L = null;
  const pick = choice(f, 'What happened', Object.entries({ paid: 'Paid out for something', put_in: 'Money put in', to_bank: 'Taken to the bank' }).map(([code, label]) => ({ code, label })), { key: 'kind', onPick: (k) => draw(k) }); f.append(more);
  const draw = (k) => {
    more.innerHTML = ''; const g = el('div', 'depform g-form g-grid'); more.append(g);
    const amount = input(g, 'Amount (AED)', { mode: 'decimal', key: 'amount' }); const on = input(g, 'Day', { type: 'date', value: today(), max: today(), key: 'on_day' });
    const what = k === 'to_bank' ? null : input(g, k === 'paid' ? 'What was bought or paid' : 'Where the money came from', { key: 'what', placeholder: k === 'paid' ? 'Water for the office' : 'From the owner' });
    const to = k === 'paid' ? input(g, 'Paid to', { key: 'paid_to', placeholder: 'The shop or the person' }) : null; const no = k === 'paid' ? input(g, 'Number on the bill, if it has one', { key: 'invoice_number' }) : null;
    let bank = null; if (k === 'put_in') { const w = field(g, 'Was it taken out of the bank?', { key: 'from_bank' }); const l = el('label', 'hi-tick'); bank = el('input'); bank.type = 'checkbox'; l.append(bank, el('span', null, 'Yes, from the company\u2019s bank account')); w.append(l); }
    const pic = proofField(g, { need: k === 'paid', label: 'Picture of the bill' }); if (k !== 'paid') pic.why.closest('.depfield').remove(); whoField(g);
    L = checkLine(g, { check: 'Check it', save: (o) => (o.needs_second ? 'Save and ask a second person' : 'Save it'), asks: { ask_duplicate: ['Yes, it is a second one', { allow_duplicate: true }], ask_more: ['Yes, it is right', { more_ok: true }] },
      missing: () => [digits(amount.value) ? null : 'Type the amount.', on.value ? null : 'Choose the day.', what && what.value.trim().length < 3 && !bank?.checked ? (k === 'paid' ? 'Say what was bought or paid.' : 'Say where the money came from.') : null, k === 'paid' && !pic.has() ? 'Add a picture of the bill, or say why there is none.' : null].filter(Boolean),
      ask: async (x) => { const s = await pic.send(); if (s.error) return { ok: false, error: s.error }; return sendCost('/api/cash/box/move', { ...x, box: b.box, kind: k, amount: amount.value.trim(), on_day: on.value, what: what?.value.trim(), paid_to: to?.value.trim(), invoice_number: no?.value.trim(), from_bank: Boolean(bank?.checked), ...s }); },
      show: (box, o) => box.append(...(o.before == null ? [] : [sums([{ label: 'Should be in the box now', value: aed(o.before) }, { label: 'After this', value: aed(o.after), kind: 'total', note: o.needs_second ? 'It comes out once a second person says yes.' : '' }])]), ...(o.checks.length ? [heading('Checked for you'), checksList(o.checks)] : [])), done: redraw });
    amount.focus({ preventScroll: true });
  };
}

/* ── what waits, for a second person and for Finance ───────────────────── */
const buyName = (m) => `<b>${esc(m.what)}</b>${small(esc([m.paid_to, m.invoice_number ? `bill ${m.invoice_number}` : null].filter(Boolean).join(', ')))}`;
const pictureOf = (m) => (m.receipt_sha ? `<a class="lnk" href="/api/ledger/receipt/${esc(m.receipt_sha)}" target="_blank" rel="noopener">Open</a>` : `<span class="g-none">${esc(m.no_proof_why || 'none')}</span>`);
const dayBy = (m) => `<span class="g-nw">${esc(dayStr(m.on))}</span>${small(esc(`typed by ${whoName(m.entered_by)}`))}`;
function waitingBox(root, rows, redraw, d) {
  const p = panel('Waiting for a second person', `Cash paid out above ${aed(d.limit)} in one day to one shop, or by one person. The money stays in the box until somebody says yes.`, 'cash-box-waiting'); root.append(p.panel);
  p.body.append(onAct(tableFrom(rows, [{ label: 'For', key: 'what', render: buyName }, { label: 'Amount', key: 'amount', num: true, render: (m) => `<b>${esc(aed(m.amount))}</b>` }, { label: 'Day', key: 'on', render: dayBy }, { label: 'Picture', key: 'receipt_sha', render: pictureOf }, { label: 'Action', render: (m) => waitActs(m.id, m.entered_by) }], { cards: true, cardLead: 'what' }), rows, (m) => m.id,
    (act, m, h, cancel) => waitForm('move', act, { id: m.id, approve: `Approve ${aed(m.amount)} for ${m.what}, typed by ${whoName(m.entered_by)}`, refuse: `Turn down ${aed(m.amount)} for ${m.what}`, back: `Take back ${aed(m.amount)} for ${m.what}` }, h, cancel, redraw)));
}
function buyPanel(root, rows, redraw) {
  const p = panel('Not in the cost book yet', `Cash that left the box and is in no cost. ${mayRecordCost() ? 'Put each one in the cost book, or say what it already is.' : 'Finance puts it in the cost book.'}`, 'cash-to-cost'); root.append(p.panel);
  p.body.append(onAct(tableFrom(rows, [{ label: 'For', key: 'what', render: buyName }, { label: 'Amount', key: 'amount', num: true, render: (m) => `<b>${esc(aed(m.amount))}</b>` }, { label: 'Day', key: 'on', render: dayBy }, { label: 'Picture', key: 'receipt_sha', render: pictureOf },
    { label: 'Action', render: (m) => acts(m.id, [mayRecordCost() && ['cost', 'Put it in the cost book', true]], 'waits for Finance') }], { cards: true, cardLead: 'what', foot: { amount: esc(aed(rows.reduce((a, m) => a + m.amount, 0))) } }), rows, (m) => m.id, (_a, m, h, cancel) => costForm(h, m, { cancel, done: redraw })));
}

/* One step for Finance: the desk's amount, day, picture and number are taken
   as they are; the type, the VAT and what it is for are asked. */
const BELONGS = { office: 'The office', car: 'A car', fleet: 'A fleet', person: 'A driver' };
async function costForm(host, m, { cancel, done }) {
  loading(host); let d; let x; try { [d, x] = await Promise.all([read('/api/costs/form'), read(`/api/cash/box/purchase?id=${m.id}`)]); } catch (e) { host.innerHTML = ''; host.append(note(`The cost book could not be read: ${e.message}`, 'err')); return; }
  if (!host.isConnected) return; host.innerHTML = ''; const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(`${aed(m.amount)} for ${m.what}, ${dayStr(m.on)}`)));
  const had = x.bills.length || x.payments.length || x.costs.length; const box = el('div', 'g-acc cx-more'); const reopened = m.cost?.unpaid ? `c${m.cost.entry_id}` : null;
  const hows = [reopened ? null : { code: 'new', label: 'A new cost' }, x.bills.length ? { code: 'bill', label: 'It paid a bill we have' } : null, !reopened && x.payments.length + x.costs.length ? { code: 'had', label: 'It is recorded already' } : null].filter(Boolean);
  const draw = (how) => { box.innerHTML = ''; const g = el('div', 'depform g-form g-grid'); box.append(g); (how === 'new' ? newCost : how === 'bill' ? oldBill : already)(g); };
  if (hows.length > 1) { choice(f, 'What was it', hows, { value: null, key: 'how', onPick: draw }); if (x.costs.length + x.payments.length) f.append(note(`${countOf(x.costs.length + x.payments.length, 'record')} of the same amount ${x.costs.length + x.payments.length === 1 ? 'is' : 'are'} there already, from about the same day. Look before you add a new cost.`, 'warn')); }
  f.append(box); if (!hows.length) f.append(note('Its cost is undone and its bill is not open. Record it again in the cost book.', 'warn'));

  const line = (g, o) => checkLine(g, { cancel, done, check: 'See what it will do', ...o });
  function newCost(g) {
    const byCode = new Map(d.types.map((t) => [t.code, t])); const w = field(g, 'Type', { key: 'category', wide: true }); const type = el('select', 'depinput');
    type.innerHTML = '<option value="">Choose the type of cost</option>' + [['office', 'Office'], ['vehicle', 'Cars'], ['employment', 'Drivers'], ['fees', 'Bank']].map(([l, name]) => { const o = d.types.filter((t) => t.line === l && t.may_type).map((t) => `<option value="${esc(t.code)}">${esc(t.label)}</option>`).join(''); return o ? `<optgroup label="${esc(name)}">${o}</optgroup>` : ''; }).join(''); w.bind(type);
    const vat = input(g, 'VAT as printed on the bill (AED)', { mode: 'decimal', key: 'vat', hint: 'Type 0 if the bill shows none. It is part of the amount paid.' });
    let to = null; const forPick = choice(g, 'It is for', Object.entries(BELONGS).map(([code, label]) => ({ code, label })), { key: 'belongs_to', onPick: (v) => { to = v; sync(); } });
    const plate = input(g, 'Plate of the car', { key: 'plate', list: 'cx-plates' }); const dl = el('datalist'); dl.id = 'cx-plates'; dl.innerHTML = d.cars.map((c) => `<option value="${esc(c.plate)}"></option>`).join(''); g.append(dl);
    const fleet = select(g, 'Fleet', [{ code: '', label: 'Choose the fleet' }, ...d.fleets.map((y) => ({ code: y.id, label: y.name }))], { key: 'fleet_id' }); const person = select(g, 'Driver', [{ code: '', label: 'Choose a driver' }], { key: 'person_id' });
    const sup = select(g, 'Supplier', [{ code: '', label: 'No supplier' }, ...d.suppliers.map((s) => ({ code: s.id, label: s.name })), { code: 'new', label: 'Add a new supplier' }], { key: 'supplier', hint: m.paid_to ? `The cash desk wrote: ${m.paid_to}.` : null });
    const sName = input(g, 'Name of the new supplier', { key: 'supplier-name', value: m.paid_to || '' }); const sKind = select(g, 'What it is', [{ code: '', label: 'Choose' }, ...d.supplier_kinds], { key: 'supplier-kind' });
    const what = input(g, 'What it was for', { key: 'description', value: m.what, wide: true }); whoField(g); const hide = (n, h) => { n.closest('.depfield').hidden = h; };
    const sync = async () => {
      const t = byCode.get(type.value); const may = t ? t.belongs_to : []; for (const c of forPick.box.children) c.hidden = !may.includes(c.dataset.code); if (t && !may.includes(to)) { forPick.pick(may[0]); return; }
      forPick.wrap.hidden = !t; hide(plate, to !== 'car'); hide(fleet, !['fleet', 'person'].includes(to)); hide(person, to !== 'person'); hide(vat, Boolean(t && !t.has_vat)); hide(sName, sup.value !== 'new'); hide(sKind, sup.value !== 'new');
      if (to === 'person' && person.options.length < 2) { const l = await peopleList(); person.innerHTML = `<option value="">Choose a driver</option>${l.map((y) => `<option value="${esc(y.person_id)}">${esc(y.name)}</option>`).join('')}`; }
    };
    type.addEventListener('change', sync); sup.addEventListener('change', sync); sync();
    line(g, { save: (o) => (o.needs_second ? 'Save and send for approval' : 'Save the cost'),
      missing: () => { const t = byCode.get(type.value); return [t ? null : 'Choose the type of cost.', t?.has_vat && digits(vat.value) == null ? 'Type the VAT printed on the bill, or 0.' : null, what.value.trim().length < 3 ? 'Say what it was for.' : null].filter(Boolean); },
      ask: (more) => sendCost('/api/cash/box/cost', { ...more, id: m.id, how: 'new', category: type.value, vat: byCode.get(type.value)?.has_vat ? vat.value.trim() : '0', belongs_to: to, plate: plate.value.trim(), fleet_id: fleet.value, person_id: person.value, supplier_id: sup.value && sup.value !== 'new' ? sup.value : null, supplier: sup.value === 'new' ? { name: sName.value.trim(), kind: sKind.value } : null, description: what.value.trim() }),
      show: (b, o) => b.append(heading('What saving this will do'), sums([{ label: `${o.label}, before`, value: aed(o.effect.before) }, { label: `${o.label}, after`, value: aed(o.effect.after), kind: 'total', note: o.needs_second ? 'Once a second person approves it.' : '' }]), heading('Checked for you'), checksList(o.checks)) });
  }
  function oldBill(g) {
    const bills = reopened ? x.bills.filter((b) => b.key === reopened) : x.bills; const s = select(g, 'The bill it paid', [{ code: '', label: 'Choose the bill' }, ...bills.map((b) => ({ code: b.key, label: `${b.supplier}, ${b.number || 'no number'}, ${dayStr(b.day)}, ${aed(b.left)} left` }))], { key: 'bill', wide: true, value: reopened || '' }); whoField(g);
    line(g, { save: 'Save it', missing: () => (s.value ? [] : ['Choose the bill.']), ask: (more) => sendCost('/api/cash/box/cost', { ...more, id: m.id, how: 'bill', bill: s.value }), show: (b, o) => b.append(checksList(o.checks), mustRead(esc(plainDays(o.sentence)))) });
  }
  function already(g) {
    const s = select(g, 'What it is', [{ code: '', label: 'Choose' }, ...x.payments.map((y) => ({ code: `payment:${y.id}`, label: `Payment to ${y.supplier}, ${dayStr(y.on)}, ${aed(y.amount)}` })), ...x.costs.map((y) => ({ code: `cost:${y.id}`, label: `${shortLabel(y.label)}: ${y.description}, ${dayStr(y.on)}, ${aed(y.amount)}` }))], { key: 'had', wide: true }); whoField(g);
    line(g, { save: 'Save it', missing: () => (s.value ? [] : ['Choose what it is.']), ask: (more) => { const [how, id] = s.value.split(':'); return sendCost('/api/cash/box/cost', { ...more, id: m.id, how, [how === 'payment' ? 'payment_id' : 'entry_id']: Number(id) }); }, show: (b, o) => b.append(checksList(o.checks), mustRead(esc(plainDays(o.sentence)))) });
  }
  if (hows.length === 1) draw(hows[0].code);
  if (!had) f.querySelector('select')?.focus({ preventScroll: true });
}

/* ── the lists ─────────────────────────────────────────────────────────── */
const AT = { ledger: (l) => (l.receipt_no != null ? receiptLink({ receipt_no: l.receipt_no, id: l.id }) : '') };
const lineTable = (rows, foot, more = []) => tableFrom(rows, [
  { label: 'What', key: 'what', render: (l) => `<b>${esc(l.what)}</b>${small([l.name ? esc(l.name) : '', AT[l.source]?.(l) || ''].filter(Boolean).join(' \u00b7 '))}` },
  { label: 'In or out', key: 'amount', num: true, render: (l) => `<span class="g-nw">${esc(signed(l.amount))}</span>` },
  { label: 'Day', key: 'on', render: (l) => `<span class="g-nw">${esc(dayStr(l.on))}</span>` }, { label: 'Recorded by', key: 'entered_by', render: (l) => esc(whoName(l.entered_by)) }, ...more,
], { cards: true, cardLead: 'what', sortable: true, sortId: 'cash-lines', foot });
/* A line of the day of the count: only a person knows if the count saw it. */
const askSeen = (b, rows, was, foot, redraw) => {
  const label = was ? 'The count came after it' : 'The count came before it'; const ask = (l) => mayCash() && l.on === b.count.on;
  return onAct(lineTable(rows, foot, rows.some(ask) ? [{ label: 'Action', render: (l) => acts(l.key, [ask(l) && ['seen', label]]) }] : []), rows, (l) => l.key,
    (_a, l, h, cancel) => nameForm(h, { title: `${l.what}, ${aed(Math.abs(l.amount))}: the count of ${dayStr(b.count.on)} came ${was ? 'after' : 'before'} it`, save: 'Save it', done: redraw, cancel, send: (m) => sendCost('/api/cash/box/count', { ...m, box: b.box, line: l.key, was_in: was }) }));
};
function linesPanel(root, b, d, redraw) {
  if (b.count) {
    const p = panel('In and out since the last count', `Counted on ${dayStr(b.count.on)} at ${aed(b.count.total)}, by ${b.count.by}.`, 'cash-lines'); root.append(p.panel);
    if (!b.lines.length) p.body.append(note('Nothing went in or out since the last count.')); else p.body.append(askSeen(b, b.lines, true, { amount: `<span class="g-nw">${b.came_in === b.went_out ? esc(aed(0)) : esc(signed(b.came_in - b.went_out))}</span>` }, redraw));
    const same = b.settled.filter((l) => l.on === b.count.on);
    if (same.length) p.body.append(heading('Typed after the count, and counted already'), askSeen(b, same, false, null, redraw));
    const old = b.settled.filter((l) => l.on < b.count.on);
    if (old.length) p.body.append(mustRead(`${esc(countOf(old.length, 'line'))} typed after the count ${old.length === 1 ? 'is' : 'are'} for a day before it: ${esc(old.slice(0, 4).map((l) => `${l.what.toLowerCase()}, ${aed(Math.abs(l.amount))}, ${dayStr(l.on)}`).join('; '))}${old.length > 4 ? ' and more' : ''}. The money was there when the box was counted, so what should be in it does not change.`));
  }
  if (d.no_box.length) { const p = panel('In no box', 'The driver is in no fleet that we know of, so nobody can say which box this cash went to or came from.', 'cash-no-box'); root.append(p.panel); p.body.append(lineTable(d.no_box, null)); }
}
const stateOf = (m) => {
  if (m.state === 'undone') return `${pill('taken back', null)}${small(esc(`by ${whoName(m.undone_by)}: ${m.undone_why}`))}`; if (m.state === 'refused' || m.state === 'taken_back') return `${pill(m.state === 'refused' ? 'turned down' : 'taken back', null)}${small(esc(`by ${whoName(m.refused_by)}: ${m.refused_why}`))}`;
  if (m.state === 'waiting') return pill('waits for a second person', 'warn');
  if (m.kind === 'paid') { const c = m.cost; if (!c || c.unpaid) return `${pill('not in the cost book', 'warn')}${m.approved_by ? small(esc(`approved by ${whoName(m.approved_by)}`)) : ''}`; return `${pill(c.waits ? 'cost waits for a second person' : 'in the cost book', c.waits ? 'warn' : 'good')}${small(esc(c.entry_id ? `cost ${c.entry_id}` : `supplier payment ${c.payment_id}`))}`; }
  if (m.kind === 'to_bank' || m.from_bank) return m.bank_on ? `${pill('the bank shows it', 'good')}${small(esc(dayStr(m.bank_on)))}` : `${pill('not matched to the bank yet', null)}`;
  return pill('in the box', null);
};
function movesPanel(root, d, many, redraw) {
  const p = panel('Written down here', 'The last 60 days, and everything that still waits.', 'cash-moves'); root.append(p.panel); if (!d.moves.length) { p.body.append(note('Nothing was put in, paid out or taken to the bank yet.')); return; }
  const mine = (m) => mayCash() && m.state === 'counts' && !m.bank_on && (!m.cost || m.cost.unpaid);
  p.body.append(onAct(tableFrom(d.moves, [
    { label: 'What', key: 'kind', render: (m) => `<b>${esc(KIND[m.kind])}</b>${small(esc([m.what, m.paid_to].filter(Boolean).join(', ')))}${many ? small(esc(d.boxes.find((b) => b.box === m.box)?.name || 'the one box of before')) : ''}` },
    { label: 'Amount', key: 'amount', num: true, render: (m) => esc(aed(m.amount)) }, { label: 'Day', key: 'on', render: dayBy }, { label: 'Picture', key: 'receipt_sha', render: pictureOf }, { label: 'Where it stands', key: 'state', render: stateOf },
    { label: 'Action', render: (m) => acts(m.id, [mine(m) && ['undo', 'Take back'], m.cost && !m.cost.unpaid && m.state === 'counts' && mayRecordCost() && ['uncost', m.cost.entry_id ? 'Undo the cost' : 'Undo the payment']]) },
  ], { cards: true, cardLead: 'kind', sortable: true, sortId: 'cash-moves' }), d.moves, (m) => m.id, (act, m, h, cancel) => {
    const name = `${KIND[m.kind].toLowerCase()}, ${aed(m.amount)}: ${m.what}`; const R = act === 'undo' ? reasonForm(h, { title: `Take back: ${name}`, hint: 'The line stays on the list and counts no more.', save: 'Take it back', done: redraw, cancel, send: (x) => sendCost('/api/cash/box/undo', { ...x, what: 'move', id: m.id }) })
      : reasonForm(h, { title: `Undo what Finance recorded for ${aed(m.amount)}: ${m.what}`, hint: 'The cash still left the box, so the line waits for Finance again.', save: 'Undo it', done: redraw, cancel, send: (x) => sendCost('/api/cash/box/cost/undo', { ...x, id: m.id }) }); whoField(R.who); }));
}
function countsPanel(root, d, many, redraw) {
  const p = panel('Counts', null, 'cash-counts'); root.append(p.panel); if (!d.counts.length) { p.body.append(note('The box was never counted.')); return; }
  p.body.append(onAct(tableFrom(d.counts, [
    { label: 'Day', key: 'counted_on', render: (c) => `<b class="g-nw">${esc(dayStr(c.counted_on))}</b>${small(esc(`by ${c.counted_by}`))}${many ? small(esc(c.name)) : ''}` },
    { label: 'Counted', key: 'total', num: true, render: (c) => `${esc(aed(c.total))}${c.undone_by ? small(esc(`taken back by ${whoName(c.undone_by)}: ${c.undone_why}`)) : ''}` },
    { label: 'Came in before it', key: 'came_in', num: true, render: (c) => (c.came_in == null ? '<span class="g-none">the first count</span>' : esc(aed(c.came_in))) }, { label: 'Went out before it', key: 'went_out', num: true, render: (c) => (c.went_out == null ? '<span class="g-none">the first count</span>' : esc(aed(c.went_out))) },
    { label: 'Should have been', key: 'expected', num: true, render: (c) => (c.expected == null ? '<span class="g-none">the first count</span>' : esc(aed(c.expected))) },
    { label: 'Difference', key: 'difference', num: true, render: (c) => (c.difference == null ? '<span class="g-none">the first count</span>' : c.difference ? `<b>${esc(signed(c.difference))}</b>${small(esc(c.why))}` : '<span class="g-none">none</span>') },
    { label: 'Action', render: (c) => acts(c.id, [c.last && !c.undone_by && mayCash() && ['undo', 'Take back']]) },
  ], { cards: true, cardLead: 'counted_on' }), d.counts, (c) => c.id, (_a, c, h, cancel) => { const R = reasonForm(h, { title: `Take back the count of ${dayStr(c.counted_on)}, ${aed(c.total)}`, hint: 'What should be in the box starts from the count before it again.', save: 'Take it back', done: redraw, cancel, send: (x) => sendCost('/api/cash/box/undo', { ...x, what: 'count', id: c.id }) }); whoField(R.who); }));
}
function settingPanel(root, d, redraw) {
  const one = !d.setting.per_fleet; const p = panel('One box or two', null, 'cash-setting'); root.append(p.panel);
  p.body.append(mustRead(`${one ? 'There is one cash box for the whole company.' : 'Each fleet has its own cash box. A driver\u2019s cash goes to the box of the fleet most of the driver\u2019s accounts are in.'}${d.setting.set_by && d.setting.set_by !== 'app' ? esc(` Set by ${whoName(d.setting.set_by)} on ${dayStr(d.setting.set_on)}: ${d.setting.why}.`) : ''}`));
  if (!mayPolicy()) return; const h = el('div', 'g-under'); const b = el('button', 'btn', one ? 'Give each fleet its own box' : 'Use one box for both'); b.type = 'button'; const row = el('div', 'depactions'); row.append(b); p.body.append(row, h);
  b.onclick = () => { h.innerHTML = ''; const R = reasonForm(h, { title: one ? 'Give each fleet its own cash box' : 'Use one cash box for the company', hint: `${one ? 'Both boxes start' : 'The box starts'} with no figure until ${one ? 'each is' : 'it is'} counted. The counts of before stay on the list.`, save: 'Change it', done: redraw, cancel: () => { h.innerHTML = ''; }, send: (x) => sendCost('/api/cash/box/setting', { ...x, per_fleet: one }) }); whoField(R.who); };
}
