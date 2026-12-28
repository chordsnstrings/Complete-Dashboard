/* RECORD › CAR FILE — everything a person tells us about a car.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; mockup new-car-file; docs/COMPANY-SYSTEM-PLAN.md
   2.2 and 7.2, 2026-12-25. No platform and no bank tells us who owns a car,
   what it cost, what is paid for it each month or when its insurance ends. It
   is typed here, one car at a time, or loaded for all of them from ONE
   spreadsheet: which column is which is a question a person confirms, and every
   row that cannot be read is refused by its number and its reason
   (src/car_sheet.js).

   A COST OF A CAR IS NOT TYPED HERE. A premium, a registration fee and a lease
   payment are costs, so they go into the cost book, once, with the days they
   cover (the sheet puts its premiums there; a lease payment is recorded from
   the car's own page). This page holds what is not a cost: how the car is held,
   the contract, the papers, the plate, the day it left, and the two rules the
   value it loses is worked out by.

   #record-car, #record-car/sheet, /settings, and ?plate=…&do=holding|contract|
   paper|plate|end from a car's page. */
import { el, esc, panel, note, loading, tableFrom, foldRows, countOf, verdict, glance, glanceBand, pageFoot, entity, tabBar, fmt } from './ui.js';
import { href } from './data.js';
import { read, select, whoField, input } from './garage_ui.js';
import { sendFile, sendCost, checkLine, mustRead, aed, plainDays, whoName, asked, heading, checksList } from './cost_ui.js';
import { holdingForm, contractForm, paperForm, plateForm, endForm, approveCar, openUnder, dayY, mayHold, mayRule, mayPaper, mayHandover, mayApproveCar, digits, today } from './car_ui.js';
import { recorder } from './garage_ui.js';

const TABS = [{ id: 'one', label: 'One car' }, { id: 'sheet', label: 'All cars from a spreadsheet' }, { id: 'settings', label: 'Rules' }];
const JOBS = [{ code: 'holding', label: 'Ownership and price' }, { code: 'contract', label: 'A lease or a loan' }, { code: 'paper', label: 'A paper and when it runs out' }, { code: 'plate', label: 'A new plate' }, { code: 'end', label: 'It was sold, or left us another way' }];
const MISSING = { not_said: 'ownership not recorded', no_price: 'its price is not recorded', no_contract: 'its lease contract is not recorded', price_waits: 'its price waits for a second person', no_rule: 'no rule says how long we keep a car' };

export async function renderRecordCar(root, param) {
  root.innerHTML = '';
  const tab = TABS.some((t) => t.id === param) ? param : 'one';
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  let d;
  try { d = await read('/api/cars/form'); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The list of cars could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const redraw = async (out) => { await renderRecordCar(root, param); if (out?.sentence) { const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); n.scrollIntoView({ block: 'nearest' }); } };
  const live = d.cars.filter((c) => !c.left); const said = live.filter((c) => c.held_as); const loses = live.filter((c) => ['owned', 'financed'].includes(c.held_as)); const priced = loses.filter((c) => c.price != null && !c.waiting); const unsure = loses.filter((c) => c.price != null && c.waiting).length;
  const waits = d.cars.filter((c) => c.waiting); const sales = d.cars.filter((c) => c.end?.waiting); const sheets = d.sheets.filter((s) => s.waiting);
  verdict(vHost, { claim: `${fmt(said.length)} of ${countOf(live.length, 'car')} ${said.length === 1 ? 'has its' : 'have their'} ownership recorded.${live.length - said.length ? ` ${countOf(live.length - said.length, 'car')} still ${live.length - said.length === 1 ? 'needs' : 'need'} it.` : ''}` });
  tilesHost.innerHTML = '';
  glance(tilesHost, [
    { key: 'rc-said', label: 'Cars with ownership recorded', value: fmt(said.length), sub: `of ${countOf(live.length, 'car')}`, hero: true },
    { key: 'rc-price', label: 'Prices we hold', value: fmt(priced.length), sub: loses.length ? `of ${countOf(loses.length, 'car')} owned or financed${unsure ? `, ${fmt(unsure)} waiting` : ''}` : 'no car is recorded as ours yet' },
    { key: 'rc-contract', label: 'Leases and loans', value: fmt(live.filter((c) => c.contracts).length), sub: 'cars with a contract' },
    { key: 'rc-wait', label: 'Waiting for a second person', value: fmt(waits.length + sales.length), sub: waits.length + sales.length ? 'not in any total until approved' : 'nothing waits' }]);
  root.append(tabBar(TABS, tab, (id) => href('record-car', id === 'one' ? null : id)));
  if (tab === 'one') one(root, d, redraw, { waits, sheets, sales });
  else if (tab === 'sheet') sheet(root, d, redraw);
  else settings(root, d, redraw);
  pageFoot({ basis: 'The list of cars is the vehicle records\u2019 own, with each car\u2019s plates over time. Nothing here is edited or deleted: a wrong row is taken back with a reason, and stays.' }, root);
}

function one(root, d, redraw, { waits, sheets, sales }) {
  const A = asked(); const P = panel('Record something about a car', null, 'record-car'); root.append(P.panel);
  if (!mayHold() && !mayPaper()) P.body.append(note('Your role can read a car\u2019s file and not write to it.', 'warn'));
  else {
    const bar = el('div', 'depform g-form'); P.body.append(bar); const host = el('div'); P.body.append(host);
    const jobs = JOBS.filter((j) => (j.code === 'paper' ? mayPaper() : j.code === 'plate' ? mayHandover() : mayHold())); const start = jobs.some((j) => j.code === A.get('do')) ? A.get('do') : jobs[0].code;
    const pick = select(bar, 'What do you want to record?', jobs, { key: 'job', value: start });
    const plate = A.get('plate') || ''; const car = d.cars.find((c) => c.plate === plate) || null;
    const draw = () => { host.innerHTML = ''; const o = { plate, pick: true, cars: d.cars, held: d.held, suppliers: d.suppliers, ends: d.ends, kind: null, done: redraw, start: pick.value === 'holding' && car?.held_as ? { held_as: car.held_as, from: car.since, price: car.price } : pick.value === 'contract' && car ? { kind: { leased: 'lease', financed: 'loan' }[car.held_as] || null } : null };
      if (pick.value === 'end' && car?.end) { host.append(mustRead(`${esc(car.plate)} already left us on ${esc(dayY(car.end.on))}. Correct that entry here, or take it back on ${entity('vehicle', car.plate, 'the car\u2019s page')}.`, 'c-says')); o.was = car.end; o.title = `Correct: ${car.plate} left us`; }
      ({ holding: holdingForm, contract: contractForm, paper: paperForm, plate: plateForm, end: endForm })[pick.value](host, o); };
    pick.addEventListener('change', draw); draw();
  }
  if (waits.length || sheets.length || sales.length) {
    const W = panel('Waiting for a second person', 'A price above the limit is in no total until somebody else approves it', 'record-car-waiting'); root.append(W.panel);
    const list = [...sheets.map((s) => ({ key: s.file_name, what: `The list "${s.file_name}"`, more: `${countOf(s.waiting, 'amount')} above the limit`, by: s.loaded_by, body: { sheet_id: s.id }, id: `s${s.id}` })),
      ...waits.filter((c) => !sheets.some((s) => s.id === c.sheet_id)).map((c) => ({ key: c.plate, plate: c.plate, what: `Price of ${c.plate}`, more: aed(c.price), by: c.entered_by, body: { id: c.holding_id }, id: `h${c.holding_id}` })),
      ...sales.map((c) => ({ key: c.plate, plate: c.plate, sale: true, what: `Sale of ${c.plate}`, more: `${aed(c.end.price)}${c.end.to_whom ? `, to ${c.end.to_whom}` : ''}`, by: c.end.by, body: { end_id: c.end.id }, id: `e${c.end.id}` }))];
    const t = tableFrom(list, [{ label: 'What', key: 'key', render: (r) => (r.plate ? `${r.sale ? 'Sale' : 'Price'} of ${entity('vehicle', r.plate, r.plate)}` : esc(r.what)) }, { label: 'How much', key: 'more' }, { label: 'Entered by', key: 'by', render: (r) => esc(whoName(r.by)) },
      { label: 'Action', render: (r) => (mayApproveCar() ? `<button type="button" class="btn g-act primary" data-do="ok" data-id="${r.id}">Approve</button>` : '<span class="g-none">somebody who approves costs</span>') }], { cards: true, cardLead: 'key' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = list.find((x) => x.id === b.dataset.id); openUnder(t, b, (host, cancel) => approveCar(host, { title: `Approve: ${r.what.toLowerCase()}, ${r.more}`, body: r.body, done: redraw, cancel })); });
    W.body.append(t);
  }
  const C = panel('Every car', 'What each file holds, the cars with nothing first', 'record-car-list'); root.append(C.panel);
  const rows = [...d.cars].sort((a, b) => Number(!!a.left) - Number(!!b.left) || Number(!!a.held_as) - Number(!!b.held_as) || (a.plate < b.plate ? -1 : 1));
  if (!rows.length) { C.body.append(note('No car is on record yet.')); return; }
  foldRows(C.body, tableFrom(rows, [
    { label: 'Car', key: 'plate', render: (c) => `${entity('vehicle', c.plate, c.plate)}${c.name ? `<div class="dim" data-fx="keep">${esc(c.name)}</div>` : ''}` },
    { label: 'Ownership', key: 'held_name', render: (c) => (c.held_name ? `${esc(c.held_name)}${c.since ? `<div class="dim" data-fx="keep">since ${esc(dayY(c.since))}</div>` : ''}` : '<span class="ent-off">not recorded</span>') },
    { label: 'Price', key: 'price', num: true, render: (c) => (c.price != null ? esc(aed(c.price)) : ['leased', 'investor'].includes(c.held_as) ? '<span class="dim">not our price</span>' : '<span class="ent-off">not recorded</span>') },
    { label: 'Contracts', key: 'contracts', num: true }, { label: 'Papers typed', key: 'papers', num: true },
    { label: 'Still missing', key: 'missing', render: (c) => (c.left ? `Left us on ${esc(dayY(c.left))}` : c.missing ? esc(MISSING[c.missing] || c.missing) : 'nothing') },
    { label: '', key: 'go', render: (c) => `<a class="btn g-act" href="${esc(href('record-car', null, null, { plate: c.plate, do: c.missing === 'no_contract' ? 'contract' : 'holding' }))}">Record</a>` },
  ], { cards: true, cardLead: 'plate', sortable: true, sortId: 'record-car' }), { shown: 15, total: rows.length, noun: 'car', key: 'record-car' });
}

/* ── one spreadsheet of all cars ──────────────────────────────────────────
   Three steps, each on the screen before the next: the file, which column is
   which, and what every row would do. */
function sheet(root, d, redraw) {
  const P = panel('Load all cars from one spreadsheet', 'One row for each car. Nothing is saved until you have read what it will do', 'car-sheet'); root.append(P.panel);
  P.body.append(mustRead(`<a class="btn" href="/api/export/car-sheet.xlsx">Download the empty list (Excel)</a> It has our plates already filled in and a second page that explains each column. A list of your own works too, saved as Excel or CSV.`, 'c-says'));
  if (!mayHold()) { P.body.append(note('Your role can read a car\u2019s file and not load one.', 'warn')); return; }
  const f = el('div', 'depform g-form g-grid'); P.body.append(f);
  const pick = input(f, 'The file', { type: 'file', value: null, key: 'file', wide: true }); pick.accept = '.xlsx,.csv,.tsv,.txt'; pick.classList.add('depfile');
  const box = el('div', 'g-wide'); f.append(box); let bytes = null; let name = '';
  pick.onchange = async () => {
    box.innerHTML = ''; bytes = null; const file = pick.files?.[0]; if (!file) return; name = file.name; bytes = new Uint8Array(await file.arrayBuffer());
    box.append(note('Reading the file.')); const out = await sendFile('/api/cars/sheet', bytes, { by: recorder() || d.by || 'ahsan', name }); if (!f.isConnected) return; box.innerHTML = '';
    if (!out.ok) { box.append(note(plainDays(out.error), 'err')); return; }
    columns(box, out.file);
  };
  function columns(host, file, sheetName = null) {
    host.innerHTML = ''; const g = file.guess;
    host.append(heading('Which column is which'), mustRead(`${esc(file.name)}: ${countOf(file.rows, 'row')} read, the titles are on row ${g.header + 1}. Check every column we matched. The first rows are shown below.`, 'c-says'));
    if ((file.sheets || []).length > 1) { const s = select(host, 'Page of the workbook', file.sheets.map((x) => ({ code: x, label: x })), { key: 'sheet', value: file.sheet }); s.addEventListener('change', async () => { const out = await sendFile('/api/cars/sheet', bytes, { by: recorder() || 'ahsan', name, sheet: s.value }); if (out.ok) columns(host, out.file, s.value); else host.append(note(plainDays(out.error), 'err')); }); }
    const map = {}; const grid = el('div', 'depform g-form g-grid c-map'); host.append(grid);
    for (const c of d.columns) map[c.key] = select(grid, `${c.label}${c.need ? ' (needed)' : ''}`, [{ code: '', label: 'Not in the file' }, ...g.heads.map((h) => ({ code: String(h.i), label: h.label }))], { key: `col-${c.key}`, value: g.columns[c.key] == null ? '' : String(g.columns[c.key]), hint: c.note || null });
    const order = select(grid, 'Dates are written', [{ code: 'dmy', label: 'Day first, 31/12/2026' }, { code: 'mdy', label: 'Month first, 12/31/2026' }], { key: 'order', value: g.order || 'dmy', hint: g.order_sure ? 'The file itself shows it.' : 'The file does not settle it. Check one date you know.' });
    if ((g.sample || []).length) host.append(tableFrom(g.sample.map((r) => Object.fromEntries(r.map((v, i) => [`c${i}`, v]))), g.heads.map((h) => ({ label: h.label, key: `c${h.i}` })), { compact: true }));
    const last = el('div', 'depform g-form'); host.append(last); whoField(last);
    checkLine(last, { check: 'See what every row will do', save: 'Save the list', missing: () => (map.plate.value === '' ? ['Choose the column that holds the plate.'] : []),
      ask: (m) => sendFile('/api/cars/sheet', bytes, { ...m, name, sheet: sheetName || file.sheet, map: { header: g.header, order: order.value, columns: Object.fromEntries(Object.entries(map).map(([k, s]) => [k, s.value === '' ? null : Number(s.value)])) } }),
      show: (b, o) => results(b, o), done: async (o) => { host.innerHTML = ''; host.append(note(plainDays(o.sentence), 'ok')); results(host, o); const n = el('button', 'btn', 'Back to the list of cars'); n.type = 'button'; n.onclick = () => redraw(); host.append(n); } });
    grid.addEventListener('change', () => last.dispatchEvent(new Event('change')));
  }
  if (d.sheets.length) {
    const L = panel('Lists loaded before', null, 'car-sheets'); root.append(L.panel);
    L.body.append(tableFrom(d.sheets, [{ label: 'File', key: 'file_name' }, { label: 'Loaded', key: 'loaded_on', render: (s) => esc(dayY(s.loaded_on)) }, { label: 'By', key: 'loaded_by', render: (s) => esc(whoName(s.loaded_by)) }, { label: 'Rows', key: 'rows_read', num: true }, { label: 'Saved', key: 'rows_saved', num: true }, { label: 'Already the same', key: 'rows_same', num: true }, { label: 'Refused', key: 'rows_refused', num: true }], { cards: true, cardLead: 'file_name' }));
  }
}
function results(host, o) {
  host.append(heading('What saving this will do'), mustRead(esc(plainDays(o.sentence)), 'c-says'), checksList(o.checks || []));
  if (o.refused?.length) { host.append(heading('Rows we refuse')); foldRows(host, tableFrom(o.refused, [{ label: 'Row', key: 'row', num: true }, { label: 'Plate', key: 'plate', render: (r) => esc(r.plate || 'none') }, { label: 'Why', key: 'why', render: (r) => esc(plainDays(r.why)) }], { cards: true, cardLead: 'row' }), { shown: 10, total: o.refused.length, noun: 'row', key: 'car-sheet-refused' }); }
  if (o.absent?.length) host.append(mustRead(`Our cars that are not in the file: ${o.absent.slice(0, 40).map((p) => esc(p)).join(', ')}${o.absent.length > 40 ? ` and ${fmt(o.absent.length - 40)} more` : ''}.`, 'cap'));
  if (o.saved?.length) { host.append(heading('Rows that go in')); foldRows(host, tableFrom(o.saved, [{ label: 'Row', key: 'row', num: true }, { label: 'Car', key: 'plate' }, { label: 'What', key: 'did', render: (r) => esc(`${plainDays((r.what || []).join('; '))}${r.same ? '. The rest was already the same' : ''}`) }], { cards: true, cardLead: 'plate' }), { shown: 10, total: o.saved.length, noun: 'row', key: 'car-sheet-saved' }); }
}

/* ── the rules ────────────────────────────────────────────────────────── */
function settings(root, d, redraw) {
  const NOTE = { depreciation_years: 'A car we own loses its value evenly over these years. A car keeps the rule that stood when we got it.', depreciation_resale_pct: 'What it is worth at the end of those years, as a share of its price without VAT.', paper_warn_days: 'How long before a car\u2019s paper runs out it is put on Papers due and on the Action list.' };
  for (const s of d.settings) {
    const P = panel(s.label, NOTE[s.key] || null, `rule-${s.key}`); root.append(P.panel);
    P.body.append(mustRead(s.now ? `Now ${fmt(s.now.value)}${s.unit === '%' ? '%' : ` ${esc(s.unit)}`}, ${s.now.set_by === 'starting value' ? 'a starting value nobody has confirmed yet' : `set by ${esc(whoName(s.now.set_by))} from ${esc(dayY(s.now.since))}`}.` : 'Not set yet. Until it is, the value a car loses cannot be worked out and no car we own shows a profit.', 'c-says'));
    if (mayRule()) {
      const f = el('div', 'depform g-form g-grid'); P.body.append(f);
      const v = input(f, `New value (${s.unit}), from ${s.min} to ${s.max}`, { mode: 'decimal', key: 'value' }); const from = input(f, 'From which day', { type: 'date', key: 'from', value: today() }); const why = input(f, 'Why', { key: 'why', wide: true }); whoField(f);
      checkLine(f, { check: 'See what it will do', save: 'Save the rule', missing: () => [digits(v.value) == null ? 'Type the new value.' : null, why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean),
        ask: (m) => sendCost('/api/cars/setting', { ...m, key: s.key, value: v.value.trim(), effective_from: from.value, why: why.value.trim() }), show: (b, o) => b.append(mustRead(esc(plainDays(o.sentence)), 'c-says')), done: redraw });
    }
    if (s.all.length > 1) P.body.append(tableFrom([...s.all].reverse(), [{ label: 'From', key: 'since', render: (r) => esc(dayY(r.since)) }, { label: 'Value', key: 'value', num: true }, { label: 'Set by', key: 'set_by', render: (r) => esc(whoName(r.set_by)) }, { label: 'Why', key: 'why' }], { compact: true }));
  }
}
