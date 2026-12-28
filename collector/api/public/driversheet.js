/* RECORD › ADD DRIVERS — every driver from one spreadsheet, one new driver, and
   one driver's mobile, fleet and accounts.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; api/people_routes.js. Until then a driver
   came into being when a platform first sent an account of theirs, so HR could
   write nothing down on the day of hiring; and the six facts pay stands on were
   typed and approved one at a time, 2,800 answers for 315 drivers.

   #driver-sheet          the spreadsheet: download, fill, check, send; and for
                          the second person the whole sheet, row by row, with
                          one button (?id= opens an earlier one)
   #driver-sheet/add      one new driver, and those still without an account
   #driver-sheet/one/512  one driver: the mobile, the fleet, the accounts, and
                          joining with another record

   The first is closed with pay (api/pay_gate.js). The other two hold no wage. */
import { el, esc, panel, note, tableFrom, foldRows, countOf, glance, pageFoot, entity, tabBar, fmt, dayStr, chanChip } from './ui.js';
import { href } from './data.js';
import { OPS } from './terms.js';
import { canDo } from './access.js';
import { read, select, whoField, input, recorder, today } from './garage_ui.js';
import { sendFile, sendCost, checkLine, checksList, mustRead, plainDays, whoName, asked, heading, reasonForm, personField, mayApprove } from './cost_ui.js';
import { openUnder, nameForm } from './recordcost.js';
import { again, begin, closedPage, lead, none } from './pay_ui.js';
import { mayPeople, mayDecide, mayJoin, recordHref, withRecord, phoneForm, fleetForm, splitForm, joinForm } from './driver_record_ui.js';

const TABS = [{ id: 'sheet', label: 'All drivers from a spreadsheet' }, { id: 'add', label: 'One new driver' }, { id: 'one', label: 'One driver\u2019s record' }];
const tabs = (root, tab) => root.append(tabBar(TABS, tab, (id) => href('driver-sheet', id === 'sheet' ? null : id)));
const button = (label, on, prime = false) => { const b = el('button', `btn${prime ? ' primary' : ''}`, esc(label)); b.type = 'button'; b.onclick = on; return b; };
const act = (d, id, label, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${d}" data-id="${esc(id)}">${esc(label)}</button>`;
const small = (t) => `<div class="dim" data-fx="keep">${t}</div>`;
const phoneWords = (p) => (/^9715\d{8}$/.test(p || '') ? `0${p.slice(3, 5)} ${p.slice(5, 8)} ${p.slice(8)}` : p || '');
const nameLink = (r) => (r.ext_id ? entity('driver', r.ext_id, r.name) : `<a class="lnk" href="${esc(recordHref(r.person_id))}">${esc(r.name)}</a>`);

export async function renderDriverSheet(root, param, sub) {
  if (param === 'add') return addPage(root);
  if (param === 'one') return onePage(root, /^\d{1,12}$/.test(sub || '') ? sub : null);
  return sheetPage(root);
}

/* ── every driver from one spreadsheet ────────────────────────────────── */
async function sheetPage(root) {
  const id = /^\d{1,12}$/.test(asked().get('id') || '') ? asked().get('id') : null;
  const at = await begin(root, `/api/people/sheet${id ? `?id=${id}` : ''}`, 'The driver sheets'); if (!at) return;
  const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'The driver sheet', steps: false, shows: ['One Excel with every current driver and what is already known', 'A check that says row by row what changes and what is wrong', 'One approval by one second person for the whole sheet'], still: null }); tabsAfter(root); return; }
  const redraw = again(() => sheetPage(root), root); const wait = d.sheets.find((s) => s.state === 'waiting') || null; const P = d.people;
  lead(vHost, { claim: wait ? `A sheet with ${countOf(wait.rows_held, 'driver')} waits for a second person.` : !P.all ? 'No driver is on the company\u2019s plans yet.' : P.missing ? `Something is missing on file for ${fmt(P.missing)} of ${countOf(P.all, 'driver')}.` : `Everything is on file for all ${countOf(P.all, 'driver')}.`,
    sub: wait ? `Loaded by ${whoName(wait.entered_by)} on ${dayStr(wait.entered_on)}. Nothing of it counts until it is approved.` : 'One Excel fills all of it: download it, fill what is empty, load it back.' });
  glance(tilesHost, [
    { key: 'ds-all', label: 'Drivers the company pays', value: fmt(P.all), sub: 'by their category today', href: href('driver-category') },
    { key: 'ds-miss', label: 'With something missing', value: fmt(P.missing), sub: 'joining date, wage, leave, worker number or account', href: href('contracts') },
    { key: 'ds-wait', label: 'Waiting for a second person', value: wait ? fmt(wait.rows_held) : '0', sub: wait ? 'drivers on the sheet' : 'no sheet waits' },
    { key: 'ds-done', label: 'Sheets approved', value: fmt(d.sheets.filter((s) => s.state === 'agreed').length), sub: d.sheets.length ? `of ${fmt(d.sheets.length)} loaded` : 'none was loaded yet' }]);
  tabs(root, 'sheet');
  if (d.sheet) one(root, d, redraw);
  if (!id) load(root, d, wait, redraw);
  if (d.sheets.length) before(root, d);
  pageFoot({ basis: 'Typed from the contracts, the labor cards and the bank\u2019s letters. No platform tells us any of it.', colophon: ['Whole account and worker numbers are never shown'] }, root);
}
/* A closed page still offers the two tabs that hold no wage. */
const tabsAfter = (root) => { const bar = tabBar(TABS, 'sheet', (id) => href('driver-sheet', id === 'sheet' ? null : id)); (root.querySelector('.panel') || root.lastElementChild)?.before(bar); };

const changeHtml = (c) => `<div data-fx="keep"><b>${esc(c.label)}</b>: ${esc(plainDays(c.to))}${c.from ? ` <span class="dim">was ${esc(plainDays(c.from))}</span>` : ''}</div>`;
/* The row is the number a person needs to find the line in their own file. */
const rowsTable = (rows) => { const t = tableFrom(rows, [
  { label: 'Driver', key: 'name', render: (r) => `${r.person_id && !r.is_new ? `<a class="lnk" href="${esc(recordHref(r.person_id))}">${esc(r.name || 'no name')}</a>` : esc(r.name || 'no name')}${small(`row ${esc(r.row)}${r.is_new ? ', <b>new here</b>' : r.person_id ? `, driver number ${esc(r.person_id)}` : ''}`)}` },
  { label: 'What changes', key: 'changes', sortValue: (r) => r.changes.length, render: (r) => (r.bad.length ? r.bad.map((b) => `<div class="ds-bad" data-fx="keep"><b>Refused:</b> ${esc(plainDays(b))}.</div>`).join('') : r.changes.map(changeHtml).join('') || none('nothing')) },
  { label: 'To look at', key: 'notes', sortValue: (r) => r.notes.length, render: (r) => (r.notes.length ? r.notes.map((n) => `<div data-fx="keep">${esc(plainDays(n))}</div>`).join('') : none('nothing')) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'driver-sheet' }); t.classList.add('ds-rows'); return t; };

/* What the second person reads: all of it, and one answer. */
function one(root, d, redraw) {
  const s = d.sheet; const waits = s.state === 'waiting'; const P = panel(waits ? 'The sheet that waits' : `The sheet of ${dayStr(s.entered_on)}`, waits ? 'One second person approves all of it. Whoever loaded it cannot' : null, 'ds-sheet'); root.append(P.panel);
  const bad = s.rows.filter((r) => r.bad.length); const fresh = s.rows.filter((r) => r.is_new).length;
  P.body.append(mustRead(`${esc(s.file_name)}, loaded by ${esc(whoName(s.entered_by))} on ${esc(dayStr(s.entered_on))}: ${countOf(s.rows_held, 'driver')} ${waits ? 'would change' : 'changed'}${fresh ? `, ${fmt(fresh)} of them new here` : ''}. Leave is counted to the end of ${esc(dayStr(s.leave_day))}.${s.refused_by ? ` Turned down by ${esc(whoName(s.refused_by))}: ${esc(s.refused_why)}` : s.approved_by ? ` Approved by ${esc(whoName(s.approved_by))} on ${esc(dayStr(s.approved_on))}.` : ''}`, 'c-says'));
  if (!d.bank_shown) P.body.append(note(`Changes of worker numbers and accounts are not listed. ${d.bank_why}`, 'warn'));
  if (waits && bad.length) P.body.append(note(`${bad.length === 1 ? 'One row no longer fits' : `${fmt(bad.length)} rows no longer fit`} what is on record, so the sheet cannot be approved. Turn it down and load it again.`, 'err'));
  if (waits) {
    const host = el('div'); const row = el('div', 'depactions'); const shut = () => { host.innerHTML = ''; };
    if (mayApprove()) {
      if (!bad.length) row.append(button('Approve the whole sheet', () => { shut(); nameForm(host, { title: `Approve ${countOf(s.rows_held, 'driver')} on this sheet`, save: 'Approve all of it', cancel: shut, done: redraw, send: (x) => sendCost('/api/people/sheet/answer', { ...x, id: s.id, answer: 'approve' }) }); }, true));
      row.append(button('Turn it down', () => { shut(); whoField(reasonForm(host, { title: 'Turn the sheet down', save: 'Turn it down', cancel: shut, done: redraw, send: (x) => sendCost('/api/people/sheet/answer', { ...x, id: s.id, answer: 'refuse' }) }).who); }));
      P.body.append(row, host);
    } else P.body.append(note('Finance or Management approves it. Your role can read it.'));
  }
  foldRows(P.body, rowsTable([...bad, ...s.rows.filter((r) => !r.bad.length)]), { shown: 25, total: s.rows.length, noun: 'driver', key: `ds-rows-${s.id}` });
  if (s.refused?.length) { P.body.append(heading('Rows refused when it was loaded')); foldRows(P.body, tableFrom(s.refused, [{ label: 'Row', key: 'row', num: true }, { label: 'Driver', key: 'name', render: (r) => esc(r.name || 'no name') }, { label: 'Why', key: 'why', render: (r) => esc(`${r.why[0].toUpperCase()}${plainDays(r.why.slice(1))}.`) }], { cards: true, cardLead: 'name' }), { shown: 10, total: s.refused.length, noun: 'row', key: `ds-refused-${s.id}` }); }
}

/* Three steps, each on the screen before the next: the file, which column is
   which, and what every row would do. As the sheet of all cars (recordcar.js). */
function load(root, d, wait, redraw) {
  const P = panel('Fill the driver sheet', 'One row for each driver. An empty cell changes nothing', 'ds-load'); root.append(P.panel);
  P.body.append(mustRead(`<a class="btn" href="/api/export/driver-sheet.xlsx">Download the drivers (Excel)</a> It holds every current driver and what is already known, and a second page that explains each column. A list of your own works too, saved as Excel or CSV.`, 'c-says'));
  if (!canDo('drivers.categorise')) { P.body.append(note('HR fills the sheet and loads it here. Your role can read what was loaded.')); return; }
  if (wait) P.body.append(note('You can check another file now. It can be saved once the sheet that waits is answered.', 'warn'));
  if (!d.bank_shown) P.body.append(note(`The worker number, IBAN and bank code columns are not read yet. ${d.bank_why} ${d.bank_when}`, 'warn'));
  const f = el('div', 'depform g-form g-grid'); P.body.append(f);
  const pick = input(f, 'The filled file', { type: 'file', value: null, key: 'file', wide: true }); pick.accept = '.xlsx,.csv,.tsv,.txt'; pick.classList.add('depfile');
  const box = el('div', 'ds-steps'); P.body.append(box); let bytes = null; let name = ''; const who = () => recorder() || 'ahsan';
  pick.onchange = async () => {
    box.innerHTML = ''; bytes = null; const file = pick.files?.[0]; if (!file) return; name = file.name; bytes = new Uint8Array(await file.arrayBuffer());
    box.append(note('Reading the file.')); const out = await sendFile('/api/people/sheet', bytes, { by: who(), name }); if (!f.isConnected) return; box.innerHTML = '';
    if (!out.ok) { box.append(note(plainDays(out.error), 'err')); return; } columns(box, out);
  };
  function columns(host, out) {
    host.innerHTML = ''; const { file } = out; const g = file.guess;
    host.append(heading('Which column is which'), mustRead(`${esc(file.name)}: ${countOf(file.rows, 'row')} read, the titles are on row ${g.header + 1}. Check every column we matched.`, 'c-says'));
    if ((file.sheets || []).length > 1) { const s = select(host, 'Page of the workbook', file.sheets.map((x) => ({ code: x, label: x })), { key: 'sheet', value: file.sheet }); s.addEventListener('change', async () => { const o = await sendFile('/api/people/sheet', bytes, { by: who(), name, sheet: s.value }); if (o.ok) columns(host, o); else host.append(note(plainDays(o.error), 'err')); }); }
    const map = {}; const grid = el('div', 'depform g-form g-grid c-map'); host.append(grid);
    for (const c of d.columns) if (d.bank_shown || !['worker_no', 'iban', 'route_code'].includes(c.key)) map[c.key] = select(grid, `${c.label}${c.key === 'name' ? ' (needed)' : ''}`, [{ code: '', label: 'Not in the file' }, ...g.heads.map((h) => ({ code: String(h.i), label: h.label }))], { key: `col-${c.key}`, value: g.columns[c.key] == null ? '' : String(g.columns[c.key]), hint: c.note || null });
    const order = select(grid, 'Dates are written', [{ code: 'dmy', label: 'Day first, 31/12/2026' }, { code: 'mdy', label: 'Month first, 12/31/2026' }], { key: 'order', value: g.order || 'dmy', hint: g.order_sure ? 'The file itself shows it.' : 'The file does not settle it. Check one date you know.' });
    const leave = input(grid, 'Leave days left are counted to the end of', { type: 'date', key: 'leave_day', value: out.leave_day || d.leave_day, max: today(), hint: 'Leave is recorded in this app from the day after.' });
    if ((g.sample || []).length) host.append(heading('The first rows of the file'), tableFrom(g.sample.map((r) => Object.fromEntries(r.map((v, i) => [`c${i}`, v]))), g.heads.map((h) => ({ label: h.label, key: `c${h.i}` })), { compact: true }));
    const last = el('div', 'depform g-form ds-last'); host.append(last); whoField(last);
    checkLine(last, { check: 'See what every row will do', save: (o) => `Send ${countOf(o.rows.filter((r) => !r.bad.length).length, 'driver')} for approval`, missing: () => (map.name.value === '' ? ['Choose the column that holds the name.'] : []),
      ask: (m) => sendFile('/api/people/sheet', bytes, { ...m, name, sheet: file.sheet, leave_day: leave.value, map: { header: g.header, order: order.value, columns: Object.fromEntries(d.columns.map((c) => [c.key, !map[c.key] || map[c.key].value === '' ? null : Number(map[c.key].value)])) } }),
      show: results, done: redraw });
    grid.addEventListener('change', () => last.dispatchEvent(new Event('change'))); grid.addEventListener('input', () => last.dispatchEvent(new Event('input')));
  }
}
function results(host, o) {
  const bad = o.rows.filter((r) => r.bad.length); const go = o.rows.filter((r) => !r.bad.length);
  host.append(heading('What the sheet does'), mustRead(esc(plainDays(o.sentence)), 'c-says'), checksList(o.checks || []));
  if (bad.length) { host.append(heading('Rows we refuse')); foldRows(host, rowsTable(bad), { shown: 10, total: bad.length, noun: 'row', key: 'ds-check-bad' }); }
  if (go.length) { host.append(heading('Rows that go in')); foldRows(host, rowsTable(go), { shown: 15, total: go.length, noun: 'driver', key: 'ds-check-go' }); }
}
function before(root, d) {
  const L = panel('Sheets loaded before', null, 'ds-before'); root.append(L.panel); const WORDS = { agreed: 'Approved', waiting: 'Waits for a second person', 'turned down': 'Turned down' };
  L.body.append(tableFrom(d.sheets, [{ label: 'File', key: 'file_name', render: (s) => `<a class="lnk" href="${esc(href('driver-sheet', null, null, { id: s.id }))}">${esc(s.file_name)}</a>` }, { label: 'Loaded', key: 'entered_on', render: (s) => `${esc(dayStr(s.entered_on))}${small(esc(whoName(s.entered_by)))}` },
    { label: 'Drivers changed', key: 'rows_held', num: true }, { label: 'Already the same', key: 'rows_same', num: true }, { label: 'Refused', key: 'rows_refused', num: true },
    { label: 'Where it stands', key: 'state', render: (s) => `${esc(WORDS[s.state])}${small(esc(s.approved_by ? `${whoName(s.approved_by)}, ${dayStr(s.approved_on)}` : s.refused_by ? `${whoName(s.refused_by)}: ${s.refused_why}` : ''))}` }], { cards: true, cardLead: 'file_name' }));
}

/* ── one new driver ───────────────────────────────────────────────────── */
async function addPage(root) {
  const at = await begin(root, '/api/people/added', 'The drivers added here'); if (!at) return; const { vHost, tilesHost, d } = at;
  const redraw = again(() => addPage(root), root); const open = d.people.filter((p) => !p.accounts);
  lead(vHost, { claim: !d.people.length ? 'No driver was added here before the first trip yet.' : open.length ? `${countOf(open.length, 'driver')} added here ${open.length === 1 ? 'has' : 'have'} no platform account yet.` : `Every driver added here has an account by now.`, sub: 'Add a driver on the day of hiring. When Uber, Bolt or Yango sends the first account with the same mobile or id, the app joins it to that record.' });
  glance(tilesHost, [{ key: 'da-all', label: 'Drivers added here', value: fmt(d.people.length), sub: 'by hand or from the sheet' }, { key: 'da-open', label: 'Without an account yet', value: fmt(open.length), sub: 'waiting for the first one' },
    { key: 'da-cat', label: 'Without a category', value: fmt(d.people.filter((p) => !p.category).length), sub: 'pay does not count them', href: href('driver-category') }]);
  tabs(root, 'add');
  const P = panel('Add a driver', 'The record is there at once, before any trip', 'da-form'); root.append(P.panel);
  if (!mayPeople()) P.body.append(note('Your role can read this page and not add a driver.', 'warn'));
  else {
    const f = el('div', 'depform g-form'); P.body.append(f); const g = el('div', 'g-grid'); f.append(g);
    const name = input(g, 'Full name', { key: 'name', hint: 'As on the Emirates ID.' }); const phone = input(g, 'Mobile', { type: 'tel', mode: 'tel', key: 'phone', placeholder: '050 000 0000', hint: 'Texts and the sign-in code go to it. The first account is found by it.' });
    const fleet = select(g, 'Fleet', [{ code: '', label: 'Choose the fleet' }, ...d.fleets.map((x) => ({ code: x.id, label: x.name }))], { key: 'fleet' }); const joined = input(g, 'Joining date', { type: 'date', key: 'joined', hint: `The first day of the contract. At most ${d.ahead_days} days ahead.` });
    const cat = d.may_categorise ? select(g, 'Category', [{ code: '', label: 'Not decided yet' }, ...d.categories], { key: 'category', hint: 'It decides how the driver is paid.' }) : null;
    if (!cat) f.append(note('Sign in to set the category here: each category is kept under the name of the person who set it. The rest can be saved now.'));
    f.append(heading('Platform ids, if you have them')); const g2 = el('div', 'g-grid'); f.append(g2); const ids = ['uber', 'bolt', 'yango'].map((p) => [p, input(g2, `${chanWord(p)} driver id`, { key: `${p}-id` })]); whoField(f);
    checkLine(f, { check: 'Check it', save: 'Add the driver', asks: { same_name: ['It is another person with the same name', { same_name: true }], hr_name: ['Yes, it is this driver\u2019s number', { hr_ok: true }] },
      missing: () => [name.value.trim() ? null : 'Type the name.', phone.value.trim() || ids.some(([, i]) => i.value.trim()) ? null : 'Type the mobile.', fleet.value ? null : 'Choose the fleet.', joined.value ? null : 'Choose the joining date.'].filter(Boolean),
      ask: (m) => withRecord(sendCost('/api/people/driver', { ...m, name: name.value.trim(), phone: phone.value.trim(), fleet_id: fleet.value, joined: joined.value, category: cat?.value || null, ...Object.fromEntries(ids.map(([p, i]) => [`${p}_id`, i.value.trim() || null])) })),
      show: (box, o) => box.append(mustRead(esc(plainDays(o.sentence)), 'c-says'), checksList(o.checks || [])), done: redraw });
  }
  if (d.splits?.length) splitsPanel(root, d.splits, redraw);
  if (d.people.length) {
    const L = panel('Drivers added here', 'Those without an account first', 'da-list'); root.append(L.panel);
    foldRows(L.body, tableFrom(d.people, [{ label: 'Driver', key: 'name', render: (r) => `${nameLink(r)}${small(`driver number ${esc(r.person_id)}`)}` }, { label: 'Account', key: 'accounts', sortValue: (r) => r.accounts, render: (r) => (r.accounts ? esc(countOf(r.accounts, 'account')) : `<b>None yet</b>${r.expected.length ? small(`waiting for ${esc(r.expected.join(', '))}`) : ''}`) },
      { label: 'Mobile', key: 'phone', render: (r) => (r.phone ? `<span class="g-nw">${esc(phoneWords(r.phone))}</span>` : none(r.phone === undefined || d._withheld?.CT !== undefined ? 'not shown to your role' : 'none')) }, { label: 'Fleet', key: 'fleet_name', render: (r) => esc(r.fleet_name || '') || none('not set') },
      { label: 'Category', key: 'category', render: (r) => (r.category ? `${esc(r.category)}${small(`since ${esc(dayStr(r.since))}`)}` : none('not set')) }, { label: 'Added', key: 'entered_on', render: (r) => `${esc(dayStr(r.entered_on))}${small(`${esc(whoName(r.entered_by))}${r.how === 'sheet' ? ', on the driver sheet' : ''}`)}` },
      { label: '', key: 'go', render: (r) => `<a class="btn g-act" href="${esc(recordHref(r.person_id))}">Open</a>` }], { cards: true, cardLead: 'name', sortable: true, sortId: 'da-list' }), { shown: 20, total: d.people.length, noun: 'driver', key: 'da-list' });
  }
  pageFoot({ basis: 'Typed here. A name alone never joins an account to a driver: only the mobile or the platform\u2019s own id does.' }, root);
}
const chanWord = (p) => ({ uber: 'Uber', bolt: 'Bolt', yango: 'Yango' }[p]);

/* Accounts said to be somebody else's: a second person agrees or not. */
function splitsPanel(root, splits, redraw) {
  const P = panel('Accounts on the wrong driver', 'Nothing moves until a second person agrees', 'ds-splits'); root.append(P.panel); const WORDS = { waiting: 'Waits for a second person', agreed: 'Agreed', 'turned down': 'Turned down' };
  const t = tableFrom(splits, [{ label: 'Account', key: 'platform_name', render: (s) => `${esc(s.platform_name)}${small(`<span class="mono">${esc(s.external_id)}</span>`)}` }, { label: 'From', key: 'from_name' }, { label: 'To', key: 'to_name', render: (s) => esc(s.to_name || 'a record of its own') }, { label: 'What shows it', key: 'why', render: (s) => `<span data-fx="keep">${esc(s.why)}</span>${small(`${esc(whoName(s.entered_by))}, ${esc(dayStr(s.entered_on))}`)}` },
    { label: 'Where it stands', key: 'state', render: (s) => `${esc(WORDS[s.state])}${s.refused_by ? small(`${esc(whoName(s.refused_by))}: ${esc(s.refused_why)}`) : s.approved_by ? small(esc(whoName(s.approved_by))) : ''}` },
    { label: 'Action', render: (s) => (s.state !== 'waiting' ? none('nothing to do') : mayDecide() ? `<div class="g-acts">${act('agree', s.id, 'Agree', true)}${act('refuse', s.id, 'Turn down')}</div>` : none('needs another permission')) }], { cards: true, cardLead: 'platform_name' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const s = splits.find((x) => String(x.id) === b.dataset.id);
    openUnder(t, b, (host, cancel) => {
      if (b.dataset.do === 'refuse') { whoField(reasonForm(host, { title: `Turn it down: the account stays with ${s.from_name}`, save: 'Turn it down', cancel, done: redraw, send: (x) => sendCost('/api/people/account/answer', { ...x, id: s.id, answer: 'refuse' }) }).who); return; }
      const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', `Take the ${esc(s.platform_name)} account off ${esc(s.from_name)}`)); whoField(f);
      checkLine(f, { check: 'See what moves', save: 'Agree', cancel, ask: (m) => sendCost('/api/people/account/answer', { ...m, id: s.id, answer: 'approve' }), show: (box, o) => box.append(mustRead(esc(plainDays(o.sentence)), 'c-says'), checksList(o.checks || [])), done: redraw });
    }); });
  P.body.append(t);
}

/* ── one driver ───────────────────────────────────────────────────────── */
async function onePage(root, id) {
  if (!id) {
    const at = await begin(root, '/api/people/added', 'The list of drivers'); if (!at) return; const { vHost, d } = at; const list = d.no_mobile;
    lead(vHost, { claim: list.length ? `${countOf(list.length, 'driver')} ${list.length === 1 ? 'has' : 'have'} no mobile, so no text and no sign-in code can reach them.` : 'Every current driver has a mobile.', sub: 'Choose a driver to see the mobile, the fleet and the platform accounts on the record.' });
    tabs(root, 'one'); chooser(root, null);
    if (list.length) { const L = panel('Drivers without a mobile', null, 'do-mute'); root.append(L.panel); foldRows(L.body, tableFrom(list, [{ label: 'Driver', key: 'name', render: (r) => `<a class="lnk" href="${esc(recordHref(r.person_id))}">${esc(r.name)}</a>` }, { label: 'Why', key: 'why' }, { label: '', key: 'go', render: (r) => `<a class="btn g-act" href="${esc(recordHref(r.person_id))}">${mayPeople() ? 'Set it' : 'Open'}</a>` }], { cards: true, cardLead: 'name', sortable: true, sortId: 'do-mute' }), { shown: 15, total: list.length, noun: 'driver', key: 'do-mute' }); }
    pageFoot({ basis: 'A driver marked as left is not on this list.' }, root); return;
  }
  const at = await begin(root, `/api/people/one?person=${id}`, 'That driver\u2019s record'); if (!at) return; const { vHost, tilesHost, d } = at; const me = { person_id: d.person_id, name: d.name };
  const redraw = again(() => onePage(root, id), root); const hidden = d.phone == null; const ph = d.phone || {};
  lead(vHost, { claim: `${d.name}: ${d.accounts.length ? countOf(d.accounts.length, 'platform account') : 'no platform account yet'}, ${ph.phone ? `mobile ${ph.source}` : hidden ? 'mobile not shown to your role' : 'no mobile'}, ${d.fleet ? d.fleet.name : 'no fleet yet'}.`, sub: `Driver number ${d.person_id}.${ph.why_not ? ` ${ph.why_not}` : ''}` });
  glance(tilesHost, [{ key: 'do-phone', label: 'Mobile in use', value: ph.phone ? phoneWords(ph.phone) : hidden ? 'not shown to your role' : 'none', sub: ph.source || 'no text and no sign-in code can reach them' },
    { key: 'do-fleet', label: 'Fleet', value: d.fleet ? d.fleet.name : 'not set', sub: d.fleet ? (d.fleet.by === 'set' ? `from ${dayStr(d.fleet.since)}, set by HR` : 'read off the accounts, nobody set it') : 'nobody set it and no trip shows it' },
    { key: 'do-acc', label: 'Platform accounts', value: fmt(d.accounts.length), sub: d.accounts.length ? [...new Set(d.accounts.map((a) => a.platform_name))].join(', ') : 'none yet' }]);
  tabs(root, 'one'); chooser(root, d);
  const part = (title, sub, key, label, may, form) => { const P = panel(title, sub, key); root.append(P.panel); if (!may) return P; const host = el('div'); const row = el('div', 'depactions'); const b = button(label, () => { if (host.firstChild) { host.innerHTML = ''; return; } form(host, () => { host.innerHTML = ''; }); }); row.append(b); P.body.append(row, host); P.row = row; P.host = host; return P; };
  const M = part('Mobile', 'Texts and the driver\u2019s sign-in code go to the number set here first', 'do-phone', ph.set ? 'Set another mobile' : 'Set the mobile', mayPeople(), (host, cancel) => phoneForm(host, { person: me, done: redraw, cancel }));
  if (ph.set && mayPeople()) M.row.append(button('Take it back', () => { M.host.innerHTML = ''; whoField(reasonForm(M.host, { title: 'Take the mobile back', hint: 'The number a platform or the HR export has is used again.', save: 'Take it back', cancel: () => { M.host.innerHTML = ''; }, done: redraw, send: ({ why, ...x }) => sendCost('/api/people/phone', { ...x, note: why, person_id: d.person_id, remove: true }) }).who); }));
  M.body.append(hidden ? note('Mobiles are not shown to your role.') : d.phones.length ? tableFrom(d.phones, [{ label: 'Mobile', key: 'phone', render: (p) => (p.phone ? `<span class="g-nw">${esc(phoneWords(p.phone))}</span>` : none('not shown to your role')) }, { label: 'Set', key: 'entered_on', render: (p) => `${esc(dayStr(p.entered_on))}${small(esc(whoName(p.entered_by)))}` }, { label: 'Where it comes from', key: 'note', render: (p) => `<span data-fx="keep">${esc(p.note || '')}</span>` }, { label: 'Where it stands', key: 'state', render: (p) => (p.ended_by ? `Ended ${esc(dayStr(p.ended_on))}${small(`${esc(whoName(p.ended_by))}: ${esc(p.ended_why)}`)}` : '<b>In use</b>') }], { cards: true, cardLead: 'phone' }) : note('HR has set no mobile for this driver.'));
  const F = part('Fleet', 'Contracts, Leave, End of service and Driver category use it', 'do-fleet', 'Set the fleet', mayPeople(), (host, cancel) => fleetForm(host, { person: me, fleets: d.fleets_list, done: redraw, cancel }));
  if (d.fleets.length) {
    const t = tableFrom(d.fleets, [{ label: 'Fleet', key: 'name' }, { label: 'From', key: 'from_day', render: (x) => esc(dayStr(x.from_day)) }, { label: 'Where it is written', key: 'note', render: (x) => `<span data-fx="keep">${esc(x.note || '')}</span>${small(`${esc(whoName(x.entered_by))}, ${esc(dayStr(x.entered_on))}`)}` }, { label: 'Where it stands', key: 'state', render: (x) => `${x.state === 'in force' ? '<b>In force</b>' : esc(`${x.state[0].toUpperCase()}${x.state.slice(1)}`)}${x.undone_by ? small(`${esc(whoName(x.undone_by))}: ${esc(x.undone_why)}`) : ''}` },
      { label: 'Action', render: (x) => (x.undone_by || !mayPeople() ? none('nothing to do') : `<div class="g-acts">${act('undo', x.id, 'Take back')}</div>`) }], { cards: true, cardLead: 'name' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (b) openUnder(t, b, (host, cancel) => whoField(reasonForm(host, { title: 'Take this fleet line back', save: 'Take it back', cancel, done: redraw, send: (x) => sendCost('/api/people/fleet/undo', { ...x, id: Number(b.dataset.id) }) }).who)); });
    F.body.append(t);
  } else F.body.append(note(d.fleet ? `Nobody set it. ${d.fleet.name} is where the driver\u2019s last counted day was.` : 'Nobody set it yet.'));
  const A = panel('Platform accounts', 'The trips and the money of these accounts are counted as this driver\u2019s', 'do-accounts'); root.append(A.panel);
  if (!d.accounts.length) A.body.append(mustRead('No account yet. The first one that comes with this mobile, or with a platform id typed for this driver, is joined to this record.', 'c-says'));
  else {
    const t = tableFrom(d.accounts, [{ label: 'Platform', key: 'platform_name', render: (a) => chanChip(a.platform) }, { label: 'Name there', key: 'name', render: (a) => `${a.name ? esc(a.name) : none('no name')}${small(`<span class="mono">${esc(a.external_id)}</span>`)}` }, { label: OPS.BOOKINGS, key: 'trips', num: true, render: (a) => (a.trips == null ? none('not shown to your role') : fmt(a.trips)) }, { label: OPS.LAST_BOOKING, key: 'last_trip', render: (a) => (a.last_trip ? esc(dayStr(a.last_trip)) : none(a.trips == null ? 'not shown to your role' : 'none')) },
      { label: 'Action', render: (a) => (a.waiting ? none('waits for a second person') : mayDecide() ? `<div class="g-acts">${act('split', `${a.platform}:${a.external_id}`, 'This account is not theirs')}</div>` : none('needs another permission')) }], { cards: true, cardLead: 'platform_name' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const a = d.accounts.find((x) => `${x.platform}:${x.external_id}` === b.dataset.id); openUnder(t, b, (host, cancel) => splitForm(host, { person: me, account: a, done: redraw, cancel })); });
    A.body.append(t);
  }
  if (d.splits?.length) splitsPanel(root, d.splits, redraw);
  if (mayJoin()) {
    const J = panel('Join with another record', 'When one driver is here twice', 'do-join'); root.append(J.panel); const f = el('div', 'depform g-form'); J.body.append(f); const other = personField(f, 'The other record', { key: 'other' }); other.fill(); const host = el('div'); J.body.append(host);
    other.addEventListener('change', () => { host.innerHTML = ''; if (!other.value) return; if (Number(other.value) === d.person_id) { host.append(note('That is this very record.', 'warn')); return; } joinForm(host, { a: d.person_id, b: Number(other.value), cancel: () => { host.innerHTML = ''; other.value = ''; },
      done: async (o) => { const stays = o.keep; if (stays && stays !== d.person_id) { location.hash = recordHref(stays).replace(/^#/, ''); return; } await redraw(o); } }); });
  }
  pageFoot({ basis: 'Typed by a person, or read off the accounts where it says so. Nothing is deleted: an earlier line stays in the history.' }, root);
}
function chooser(root, d) {
  const f = el('div', 'depform g-form'); root.append(f); const s = personField(f, d ? 'Another driver' : 'Driver', { key: 'who' }); s.fill();
  s.addEventListener('change', () => { if (s.value) location.hash = recordHref(s.value).replace(/^#/, ''); });
}
