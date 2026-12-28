/* RECORD › IMPORT A SHEET — balances already owed or counted when the books
   started, brought in from a spreadsheet.
   ─────────────────────────────────────────────────────────────────────
   NOBODY IS MATCHED FOR YOU. The server offers a person for each row and says
   why; a person confirms it. What is sent back is the record chosen and never
   the name on the sheet, and the import is all or nothing (api/import_routes.js).

   What was wrong on 2026-12-25: the columns a sheet needs were inside folded
   notes and the kinds were printed as codes ("opening_balance"); nothing said
   where the rows would appear afterwards; the button looked ready before a
   file was chosen; and nothing listed the imports already made. The columns
   are a table with a template to download, a kind can be written in words, and
   every import made is listed, corrected rows counted apart. */
import { el, esc, panel, note, loading, tableFrom, pageFoot, verdict as headline, money, countOf, plural, dateStr } from './ui.js';
import { fmt } from './charts.js';
import { api, currentGen, alive, sendOnce, saidBy } from './data.js';
import { csvObjects, aed, recorderLabel } from './deposit_core.js';
import { formLine, formLink } from './money_parts.js';
import { pageBand, pageTiles, field, inputOf, recorderField } from './record_parts.js';

/* What a column might be called. The first hit wins. */
const FIELDS = {
  name: ['name', 'driver', 'driver_name', 'employee', 'employee_name', 'full_name'],
  type_code: ['kind', 'type', 'type_code', 'category'],
  amount: ['amount', 'value', 'balance', 'aed', 'sum'],
  effective_on: ['date', 'effective_on', 'day', 'as_of', 'as_at', 'dated'],
  note: ['note', 'notes', 'description', 'remarks', 'comment'],
};
const COLUMN = { name: 'Name', type_code: 'Kind', amount: 'Amount', effective_on: 'Date', note: 'Note' };

/* The four kinds the server takes (TYPES_ALLOWED, api/import_routes.js), the
   words for each, and the page its rows appear on. */
export const KINDS = [
  { code: 'opening_balance', words: 'Opening balance owed', also: ['balance owed', 'opening balance'], view: 'advances', page: 'Advances', means: 'What a driver already owed the fleet' },
  { code: 'cash_opening', words: 'Opening cash held', also: ['cash held', 'opening cash', 'opening cash balance'], view: 'opening', page: 'Opening cash balances', means: 'Cash counted with a driver on a day. 0 is a count' },
  { code: 'salik', words: 'Salik owed', also: ['tolls'], view: 'advances', page: 'Advances', means: 'Tolls the driver has to pay back' },
  { code: 'salary', words: 'Salary', also: ['gross pay', 'wage'], view: 'salary', page: 'Monthly payroll', means: 'Gross pay for a month, dated its last day' },
];
const plain = (s) => String(s || '').trim().toLowerCase().replace(/[_\s]+/g, ' ');
export const kindOf = (s) => KINDS.find((k) => [k.code, k.words, ...k.also].some((w) => plain(w) === plain(s))) || null;
const wordsOf = (code) => kindOf(code)?.words || code || '—';

const TEMPLATE = 'Name,Kind,Amount,Date,Note\r\nTest Driver One,Opening balance owed,1500,2026-01-31,From the 2025 sheet\r\n'
  + 'Test Driver Two,Opening cash held,0,2026-01-31,Counted at the office\r\n';

export async function renderImport(root) {
  root.innerHTML = '';
  const gen = currentGen();
  const top = el('div');
  const guide = panel('What the sheet needs', 'One row per amount. A column may use any of the names shown.', 'import-guide');
  const step1 = panel('Step 1: choose the file', 'Your file stays on this computer until you confirm each row’s driver.', 'import');
  const step2 = panel('Step 2: confirm each row’s driver', null, 'import-review');
  const past = panel('Import history', null, 'import-history');
  root.append(top, guide.panel, step1.panel, step2.panel, past.panel);
  drawGuide(guide.body);
  const idle = () => { step2.body.innerHTML = ''; step2.body.append(el('p', 'cap import-idle', 'The rows appear here when a file is chosen.')); };
  idle();

  const form = el('div', 'depform'); step1.body.append(form);
  const file = inputOf('file'); file.classList.add('depfile'); file.accept = '.csv,text/csv';
  field(form, 'Spreadsheet saved as CSV', file, 'In Excel: File, Save As, CSV.');
  const who = recorderField(form, { label: 'Imported by', onChange: () => refresh() });
  const actions = el('div', 'depactions');
  const save = el('button', 'btn primary', 'Save 0 of 0 rows'); save.type = 'button'; save.disabled = true;
  actions.append(save); step1.body.append(actions);
  const wage = formLink('salary', 'To check a payroll workbook, use Monthly payroll');
  if (wage) step1.body.append(formLine(wage));

  /* Every driver on the books, so a row the matcher missed can still be
     placed. `key` is the one address both lists share (personKey). */
  let people = [];
  api('/api/ledger/people').then((d) => { people = (d?.people || []).filter((p) => p.name && p.key); }).catch(() => {});
  let preview = null; let again = false;
  const picks = new Map(); const byKey = new Map();
  const refresh = () => {
    const all = preview?.entries || [];
    const got = all.filter((e) => picks.get(e.row));
    const sum = got.reduce((a, e) => a + (e.parsed.amount || 0), 0);
    save.disabled = !who() || !got.length;
    save.textContent = `Save ${fmt(got.length)} of ${fmt(all.length)} rows${got.length ? `: ${money(sum)}` : ''}`;
  };
  await history();

  async function history() {
    const d = await api('/api/ledger/import/history').catch((e) => ({ failed: e.message }));
    if (!alive(gen)) return;
    top.innerHTML = ''; past.body.innerHTML = '';
    if (d.failed) { past.body.append(note(`The import history could not be read: ${d.failed}`, 'bad')); return; }
    const list = d.imports || []; const rows = list.reduce((a, x) => a + x.standing, 0);
    const sum = list.reduce((a, x) => a + (x.amount || 0), 0);
    const b = pageBand(top, 'All dates');
    headline(b, { claim: list.length ? `${countOf(list.length, 'sheet')} imported so far` : 'No import has been made',
      figure: fmt(list.length), unit: plural(list.length, 'import', 'imports'),
      sub: 'Bring in balances already owed, cash already counted, tolls or salaries.' });
    if (list.length) pageTiles(b, [
      { label: 'Rows in the books', value: fmt(rows), sub: 'corrected rows are not counted' },
      { label: 'Amount brought in', value: money(sum), sub: 'all kinds together' },
      { label: 'Last import', value: dateStr(list[0].imported_at.slice(0, 10)), sub: list[0].entered_by ? `by ${recorderLabel(list[0].entered_by)}` : 'nobody named' },
    ]);
    if (!list.length) { past.body.append(note(d.absent_reason || 'No import has been made.')); return; }
    past.body.append(tableFrom(list, [
      { label: 'Imported', key: 'imported_at', render: (r) => esc(dateStr(r.imported_at.slice(0, 10))) },
      { label: 'Imported by', key: 'entered_by', render: (r) => esc(r.entered_by ? recorderLabel(r.entered_by) : '—') },
      { label: 'Kinds', key: 'types', render: (r) => esc((r.types || []).map(wordsOf).join(', ')) },
      { label: 'Dated', key: 'first_day', render: (r) => esc(r.first_day === r.last_day ? dateStr(r.first_day) : `${dateStr(r.first_day)} to ${dateStr(r.last_day)}`) },
      { label: 'Drivers', key: 'drivers', num: true, render: (r) => fmt(r.drivers) },
      { label: 'Rows', key: 'rows', num: true, render: (r) => `${fmt(r.standing)}${r.standing < r.rows ? ` <span class="dim">${fmt(r.rows - r.standing)} corrected</span>` : ''}` },
      { label: 'Amount', key: 'amount', num: true, render: (r) => esc(money(r.amount)) },
    ], { cards: true, cardLead: 'imported_at', foot: { rows: fmt(rows), amount: esc(money(sum)) } }));
  }

  file.onchange = async () => {
    again = false; preview = null; picks.clear(); refresh();
    const f = file.files && file.files[0];
    if (!f) { idle(); return; }
    loading(step2.body);
    const { headers, objects } = csvObjects(await f.text());
    const map = {}; const missing = [];
    for (const [canon, names] of Object.entries(FIELDS)) {
      const hit = names.find((a) => headers.includes(a));
      if (hit) map[canon] = hit; else if (canon !== 'note') missing.push(COLUMN[canon]);
    }
    step2.body.innerHTML = '';
    if (missing.length) {
      step2.body.append(note(`The sheet has no column for: ${missing.join(', ')}. Its columns are: ${headers.join(', ') || 'none'}.`, 'bad'));
      return;
    }
    const rows = objects.map((o) => ({ name: o[map.name], type_code: kindOf(o[map.type_code])?.code || o[map.type_code], amount: o[map.amount],
      effective_on: o[map.effective_on], note: String(map.note ? o[map.note] : '').trim() || `imported from ${f.name}` }));
    let r;
    try { r = await sendOnce('/api/ledger/import/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) }); } catch (e) { step2.body.append(note(e.message, 'bad')); return; }
    const body = await r.json().catch(() => ({}));
    if (!r.ok) { step2.body.append(note(saidBy(body, r.status), 'bad')); return; }
    preview = body; draw();
  };

  function draw() {
    const s = preview.summary;
    step2.body.append(el('div', 'depsentence', esc(`${countOf(preview.entries.length, 'row')} read. ${fmt(s.exact + s.likely)} have a likely driver chosen. Check every one.`)));
    const open = s.ambiguous + s.weak + s.unmatched;
    if (open) step2.body.append(note(`${countOf(open, 'row')} ${plural(open, 'needs', 'need')} you to choose the driver.`, 'warn'));
    if (s.with_problems) step2.body.append(note(`${countOf(s.with_problems, 'row')} cannot be saved until the sheet is corrected.`, 'bad'));
    const t = el('table', 'tbl');
    t.innerHTML = '<thead><tr><th>Row</th><th>Name on the sheet</th><th>Kind</th><th class="num">Amount</th><th>Driver</th><th>Why this driver</th></tr></thead>';
    const tb = el('tbody'); t.append(tb);
    preview.entries.forEach((e) => {
      const tr = el('tr');
      tr.innerHTML = `<td>${e.row}</td><td>${esc(e.sheet.name || '—')}</td><td>${esc(wordsOf(e.sheet.type_code))}</td>`
        + `<td class="num">${esc(e.parsed.amount == null ? '—' : e.parsed.amount === 0 ? 'AED 0.00' : aed(e.parsed.amount))}</td><td class="pickcell"></td>`
        + `<td>${e.problems.length ? `<span class="bad">${esc(e.problems.join(' '))}</span>` : esc(e.match.why || '')}</td>`;
      if (!e.problems.length) tr.querySelector('.pickcell').append(pickFor(e));
      else tr.querySelector('.pickcell').innerHTML = '<span class="dash" title="this row cannot be saved until the sheet is corrected">—</span>';
      tb.append(tr);
    });
    const w = el('div', 'tscroll'); w.append(t); step2.body.append(w);
    refresh();
  }

  /* NOTHING IS CHOSEN FOR A ROW THAT FITS TWO PEOPLE: on a sheet of four
     hundred rows, a box already filled is a box nobody reads. */
  function pickFor(e) {
    const sel = el('select', 'depinput'); sel.setAttribute('aria-label', `Driver for row ${e.row}`);
    const pre = ['exact', 'likely'].includes(e.match.verdict) && e.match.person ? e.match.person.key : '';
    const opts = [{ v: '', l: e.match.verdict === 'ambiguous' ? 'Choose between these two' : 'Nobody chosen' }];
    const offer = (p, score) => {
      if (!p || !p.key || opts.some((o) => o.v === p.key)) return;
      byKey.set(p.key, p);
      opts.push({ v: p.key, l: `${p.name}${score != null ? ` (${Math.round(score * 100)}% match)` : ''}${p.on_the_ledger ? '' : ' (first entry)'}` });
    };
    offer(e.match.person, e.match.confidence);
    (e.match.alternatives || []).forEach((a) => offer(a, a.score));
    people.forEach((p) => offer(p, null));
    sel.innerHTML = opts.map((o) => `<option value="${esc(String(o.v))}"${String(o.v) === String(pre) ? ' selected' : ''}>${esc(o.l)}</option>`).join('');
    if (pre) picks.set(e.row, pre);
    sel.onchange = () => { if (sel.value) picks.set(e.row, sel.value); else picks.delete(e.row); refresh(); };
    return sel;
  }

  save.onclick = async () => {
    save.disabled = true;
    const batch = `sheet-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}`;
    const rows = preview.entries.filter((e) => picks.get(e.row)).map((e) => {
      const p = byKey.get(picks.get(e.row)) || {};
      return { ...(p.person_id != null ? { person_id: p.person_id } : { platform: p.platform, ext_id: p.ext_id }), person_name: p.name,
        type_code: e.sheet.type_code, amount: e.parsed.amount, effective_on: e.parsed.effective_on, note: e.sheet.note || `imported in ${batch}` };
    });
    /* sendOnce, as every other change: this one was a bare fetch, so a dropped
       connection left the button dead with nothing said. */
    let r;
    try { r = await sendOnce('/api/ledger/import/commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ batch, entered_by: who(), rows, ...(again ? { allow_duplicate: true } : {}) }) }); } catch (e) { step2.body.querySelector('.import-no')?.remove(); const no = el('div', 'stack import-no'); no.append(note(e.message, 'bad')); step2.body.append(no); save.disabled = false; return; }
    const body = await r.json().catch(() => ({}));
    if (r.status !== 202 && (!r.ok || body.ok === false)) {
      step2.body.querySelector('.import-no')?.remove();
      const no = el('div', 'stack import-no');
      no.append(note(`${(body.refused || []).join(' ') || saidBy(body, r.status)} Nothing was saved.`, 'bad'));
      /* A second, separate entry is possible; it is a person's word, not ours. */
      if (body.duplicate) {
        const l = el('label', 'depcheck'); const c = el('input'); c.type = 'checkbox';
        c.onchange = () => { again = c.checked; };
        l.append(c, document.createTextNode(' These are separate amounts. Save them as well.')); no.append(l);
      }
      step2.body.prepend(no);
      save.disabled = false;
      return;
    }
    again = false;
    const kinds = [...new Set(rows.map((x) => x.type_code))];
    step2.body.innerHTML = '';
    preview = null; picks.clear(); file.value = ''; refresh();
    /* Signed in, an import waits for a second person (docs/ULM-DESIGN.md §8). */
    if (r.status === 202) {
      step2.body.append(note(`Proposal ${body.proposal} waits for a second person. Nothing is imported yet.`, 'ok'));
      const a = el('a', null, 'Open Approvals'); a.href = '#approvals'; step2.body.append(a);
      return;
    }
    step2.body.append(note(`${countOf(body.wrote, 'row')} saved.`, 'ok'));
    step2.body.append(formLine(...kinds.map((k) => formLink(kindOf(k).view, `${kindOf(k).words}: see ${kindOf(k).page}`)).filter(Boolean)));
    await history();
  };
  pageFoot({ colophon: ['All dates'] }, root);
}

function drawGuide(host) {
  host.append(tableFrom([
    { col: 'Name', also: 'Driver, Employee', what: 'The driver’s name. You confirm who it is in step 2' },
    { col: 'Kind', also: 'Type, Category', what: 'One of the four kinds below' },
    { col: 'Amount', also: 'Balance, AED', what: 'Digits, such as 1,500.50' },
    { col: 'Date', also: 'Day, As at', what: 'Year-month-day, such as 2026-01-31' },
    { col: 'Note', also: 'Remarks', what: 'Not required' },
  ], [{ label: 'Column', key: 'col', render: (r) => `<b>${esc(r.col)}</b>` }, { label: 'Other names it may have', key: 'also' }, { label: 'What goes in it', key: 'what' }], { compact: true, cards: true, cardLead: 'col' }));
  host.append(el('h4', 'sec-lite', 'The four kinds'));
  host.append(tableFrom(KINDS, [
    { label: 'Kind', key: 'words', render: (r) => `<b>${esc(r.words)}</b>` },
    { label: 'What it means', key: 'means' },
    { label: 'Where the rows appear', key: 'page', render: (r) => formLink(r.view, r.page) || esc(r.page) },
  ], { compact: true, cards: true, cardLead: 'words' }));
  const a = el('a', 'import-template', 'Download a template (CSV)');
  a.href = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`; a.download = 'import-template.csv';
  host.append(el('p', 'cap', 'Every other kind needs a photograph, so a sheet cannot carry it.'), formLine(a));
}
