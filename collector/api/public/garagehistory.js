/* GARAGE › OLD RECORDS: the old invoices and the team's log, loaded once.
   ─────────────────────────────────────────────────────────────────────────
   docs/GARAGE-PLAN.md, api/garage_history_routes.js. The steps are the Salik
   statement's (salikstatement.js): choose the file, say which column is which
   beside its own first lines, read what it comes to, then type what it should
   come to. Nothing is kept until both are the same.

   What only a person knows is asked in plain questions: which documents are
   payments, which invoice was replaced by a revised copy, which rows of the log
   are one job written twice. Each answer moves the count, so a wrong one cannot
   pass the check at the end.

   A load is taken back whole, with a reason. The visits stay, cancelled. */
import { el, esc, panel, note, loading, tableFrom, countOf, fmt, statement, dayStr } from './ui.js';
import { href, alive } from './data.js';
import { closedBlock } from './access.js';
import { read, input, select, choice, digits, today, seesCosts, mayCost, whoField, recorder } from './garage_ui.js';
import { sendCost, sendFile, aed, monthName, plainDays, checkLine, checksList, heading, mustRead, whoName, spanWords, reasonForm } from './cost_ui.js';

/* Written out where it is called too: test/endpoint_coverage.test.mjs reads the
   addresses in the pages' own text. */
const PATH = '/api/garage/history';
const KIND = {
  invoices: { name: 'The old invoices', one: 'invoice', unit: 'document', about: 'The audit workbook. Each invoice becomes a cost of the month it is dated in.' },
  log: { name: 'The team\u2019s log', one: 'job', unit: 'row', about: 'The maintenance log. Its amounts are what was approved, so they count as no cost.' },
};
const TOP = 4 * 1024 * 1024;
/* What the last save did, carried across the redraw it causes. */
let flash = null;

/* ── what is loaded ───────────────────────────────────────────────────── */
function loadsTable(rows, redraw) {
  const t = tableFrom([...rows], [
    { label: 'Records', key: 'label', render: (r) => `<b>${esc(KIND[r.kind].name)}</b><div class="dim" data-fx="keep">${esc(r.file_name)}</div>` },
    { label: 'Loaded', key: 'loaded_on', render: (r) => `${esc(dayStr(r.loaded_on))}<div class="dim">by ${esc(whoName(r.loaded_by))}</div>` },
    { label: 'Count', key: 'kept', num: true, render: (r) => `${esc(countOf(r.kept, KIND[r.kind].one))}<div class="dim">from ${esc(countOf(r.documents, KIND[r.kind].unit))}</div>` },
    { label: 'Total', key: 'total', num: true, render: (r) => `${esc(aed(r.total))}<div class="dim">${r.kind === 'log' ? 'approved, not a cost' : 'with VAT'}</div>` },
    { label: 'Left out', key: 'left_out', sortValue: (r) => r.documents - r.kept, render: (r) => (r.left_out.length ? r.left_out.map((l) => `<div data-fx="keep">${esc(`${fmt(l.count)}: ${l.label}`)}</div>`).join('') : 'nothing') },
    { label: 'Where it stands', key: 'undone_on', render: (r) => (r.undone_on ? `<b>Undone</b><div class="dim" data-fx="keep">${esc(`${dayStr(r.undone_on)}, by ${whoName(r.undone_by)}: ${r.undone_why}`)}</div>`
      : `In use<div class="dim" data-fx="keep">${esc([countOf(r.visits, 'visit'), r.joined ? `${countOf(r.joined, 'job')} on the visit of an invoice` : null].filter(Boolean).join(', '))}</div>`) },
    { label: 'Action', render: (r) => (!r.undone_on && mayCost() ? `<button type="button" class="btn g-act" data-undo="${r.id}">Undo this load</button>` : '') },
  ], { cards: true, cardLead: 'label' });
  t.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-undo]'); if (!b) return; const r = rows.find((x) => String(x.id) === b.dataset.undo); if (!r) return;
    t.querySelectorAll('.g-formrow').forEach((x) => x.remove());
    const tr = b.closest('tr'); const fr = el('tr', 'g-formrow'); const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr);
    const R = reasonForm(td, { title: `Undo ${KIND[r.kind].name.toLowerCase()}: ${countOf(r.kept, KIND[r.kind].one)}, ${aed(r.total)}`, save: 'Undo the whole load', danger: true, cancel: () => fr.remove(), done: redraw,
      hint: r.kind === 'log' ? 'Every job goes back out. No cost changes.' : 'Every invoice goes back out, and the costs of those months go down.', send: (x) => sendCost('/api/garage/history/undo', { ...x, id: r.id }) });
    whoField(R.who); td.querySelector('input')?.focus({ preventScroll: true });
  });
  return t;
}

/* ── the file, step by step ───────────────────────────────────────────── */
const names = (s) => String(s || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
/* "R0395 > R0396": the old document, then the one that replaced it. */
const pairs = (s) => names(s).map((x) => { const [old, by] = x.split(/\s*(?:>|=>|replaced by|by)\s*/i); return { old: old?.trim(), by: by?.trim() }; });

function loader(host, standing, redraw) {
  const f = el('div', 'depform g-form'); host.append(f);
  const kinds = Object.keys(KIND).filter((k) => !standing[k]);
  let kind = kinds[0]; let bytes = null; let name = ''; let extra = {};
  const about = el('p', 'depnote'); const step = el('div', 'c-steps');
  const say = () => { about.textContent = KIND[kind].about; };
  if (kinds.length > 1) choice(f, 'What is in the file', kinds.map((k) => ({ code: k, label: KIND[k].name })), { value: kind, key: 'kind', onPick: (k) => { kind = k; say(); reset(); } });
  else f.append(el('p', 'g-formhead', esc(KIND[kind].name)));
  f.append(about); say();
  const pick = input(f, 'The file, as Excel or CSV', { type: 'file', value: null, key: 'file', hint: 'From a Google Sheet: File, Download, CSV keeps the dates as they are written.' });
  pick.accept = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; pick.classList.add('depfile'); whoField(f); f.append(step);
  const base = () => ({ kind, name, by: recorder(), ...extra });
  function reset() { step.innerHTML = ''; bytes = null; pick.value = ''; extra = {}; }
  const refused = (box, o, again) => {
    box.append(note(plainDays(o.error), 'err'));
    if (!o.ask_no_invoices) return;
    const b = el('button', 'btn', 'There are no old invoices to load. Load the log alone'); b.type = 'button'; b.onclick = () => { extra = { no_invoices: true }; again(); }; box.append(b);
  };
  const open = async (sheet = null) => {
    step.innerHTML = ''; if (!bytes) return; loading(step);
    const o = await sendFile(PATH, bytes, { ...base(), sheet }); if (!f.isConnected) return; step.innerHTML = '';
    if (!o.ok) { refused(step, o, () => open(sheet)); return; }
    columns(o.file, sheet);
  };
  pick.onchange = async () => {
    const x = pick.files?.[0]; step.innerHTML = ''; bytes = null; if (!x) return;
    if (!recorder()) { step.append(note('Say who is recording this, then choose the file again.', 'warn')); pick.value = ''; return; }
    if (x.size > TOP) { step.append(note('The file is over 4 MB. Save only the sheets that hold the records.', 'err')); pick.value = ''; return; }
    bytes = await x.arrayBuffer(); name = x.name; await open();
  };

  const columnGrid = (box, fields, G) => {
    const wrap = el('div', 'c-wide'); wrap.append(tableFrom(G.sample.map((r) => Object.fromEntries(r.map((c, i) => [`c${i}`, c]))), G.heads.map((h, i) => ({ label: h.label, key: `c${i}`, render: (r) => esc(r[`c${i}`] || '') })), { compact: true })); box.append(wrap);
    const grid = el('div', 'g-grid'); box.append(grid); const cols = {};
    for (const c of fields) cols[c.key] = select(grid, c.label, [{ code: '', label: c.need ? 'Choose the column' : 'Not in this file' }, ...G.heads.map((h) => ({ code: h.i, label: h.label }))], { value: G.columns[c.key] ?? '', key: `col-${c.key}` });
    const head = input(grid, 'The headings are in row', { mode: 'numeric', value: G.header + 1, key: 'header' });
    return () => ({ header: Number(head.value) - 1, columns: Object.fromEntries(Object.entries(cols).map(([k, s]) => [k, s.value === '' ? null : Number(s.value)])) });
  };
  function columns(file, sheet) {
    const box = el('div', 'depform'); step.append(box);
    box.append(heading('Which column is which'), el('p', 'depnote', `${esc(countOf(file.rows, 'row'))} read${file.sheet ? ` from the sheet \u201c${esc(file.sheet)}\u201d` : ''}. These are the file\u2019s own first lines. Change a column if it was guessed wrong.`));
    if (file.sheets.length > 1) { const s = select(box, 'Sheet', file.sheets.map((x) => ({ code: x, label: x })), { value: file.sheet, key: 'sheet' }); s.onchange = () => open(s.value); }
    const map = columnGrid(box, file.fields, file.guess);
    const order = choice(box, 'Dates are written', [{ code: 'dmy', label: 'Day, then month' }, { code: 'mdy', label: 'Month, then day' }], { value: 'dmy', key: 'order' });
    /* What only a person knows. */
    const R = { payments: null, replaced: null, lines: () => null };
    if (kind === 'invoices') {
      const g = el('div', 'g-grid'); box.append(g);
      R.payments = input(g, 'Documents that are payments, not invoices', { key: 'payments', hint: 'Their document numbers, with commas. The audit found two: R0368 and R0378.' });
      R.replaced = input(g, 'Invoices replaced by a revised copy', { key: 'replaced', hint: 'The old one, then the new one: R0395 > R0396. The audit found that one.' });
      const others = file.sheets.filter((x) => x !== file.sheet); const lh = el('div');
      if (others.length) {
        const s = select(g, 'Sheet with the work lines, if there is one', [{ code: '', label: 'None: one line an invoice' }, ...others.map((x) => ({ code: x, label: x }))], { key: 'lines-sheet', hint: 'A line list is used only where it comes to the invoice within 1%.' }); box.append(lh);
        s.onchange = async () => {
          lh.innerHTML = ''; R.lines = () => null; if (!s.value) return;
          const o = await sendFile(PATH, bytes, { ...base(), sheet, lines: { sheet: s.value } }); if (!f.isConnected) return;
          if (!o.ok) { lh.append(note(plainDays(o.error), 'err')); return; }
          lh.append(heading('The work lines')); const m = columnGrid(lh, o.file.lines.fields, o.file.lines.guess); R.lines = () => ({ sheet: s.value, ...m() });
        };
      }
    }
    const after = el('div'); const go = el('button', 'btn primary', 'Read the file'); go.type = 'button'; const row = el('div', 'depactions'); row.append(go); box.append(row, after);
    const stale = (e) => { if (!after.contains(e.target)) after.innerHTML = ''; }; box.addEventListener('change', stale); box.addEventListener('input', stale);
    const ask = (same = []) => ({ ...base(), sheet, map: { ...map(), order: order.value }, ...(kind === 'invoices' ? { payments: names(R.payments.value), replaced: pairs(R.replaced.value), lines: R.lines() } : { same }) });
    const readNow = async (same) => {
      go.disabled = true; const o = await sendFile(PATH, bytes, { ...ask(same), step: 'read' }); if (!f.isConnected) return; go.disabled = false; after.innerHTML = '';
      if (!o.ok) { after.append(note(plainDays(o.error), 'err')); return; }
      stated(after, o, ask(same), readNow);
    };
    go.onclick = () => readNow([]);
  }

  function stated(host2, o, sent, readAgain) {
    const R = o.reading; const K = KIND[kind]; const box = el('div', 'depform'); host2.append(box); const g0 = el('div');
    box.append(heading('What the file comes to'), statement([
      { label: `${K.unit === 'row' ? 'Rows' : 'Documents'} in the file`, value: fmt(R.documents) },
      ...R.left_out.map((l) => ({ label: `Left out: ${l.label.toLowerCase()}`, value: `\u2212${fmt(l.count)}`, note: [l.amount ? aed(l.amount) : null, l.refs.slice(0, 6).join(', ') + (l.count > 6 ? ` and ${fmt(l.count - 6)} more` : '')].filter(Boolean).join(': ') })),
      { label: kind === 'log' ? 'Jobs' : 'Invoices', value: fmt(R.kept), note: R.from ? spanWords(R.from, R.to) : 'no dates', kind: 'total' },
      { label: kind === 'log' ? 'Approved in all' : 'Total with VAT', value: aed(R.total), note: kind === 'log' ? 'not a cost' : 'a cost of the months below', kind: 'total' },
    ]));
    if (kind === 'log' && R.alike.length) {
      const q = el('fieldset', 'g-ticks'); q.innerHTML = `<legend>${esc(`${countOf(R.alike.length, 'row')} ${R.alike.length === 1 ? 'looks' : 'look'} like the job in the row above. Tick each one that is the same job.`)}</legend>`
        + R.alike.map((a) => `<label data-fx="keep"><input type="checkbox" value="${a.row}"${a.said ? ' checked' : ''}> Row ${a.row}, like row ${a.of}: ${esc(a.why)}</label>`).join('');
      q.addEventListener('change', (e) => { e.stopPropagation(); readAgain([...q.querySelectorAll('input:checked')].map((x) => Number(x.value))); }); box.append(q);
    }
    if (R.look?.length) box.append(note(`${R.look.map((l) => `Row ${l.row} is dated ${dayStr(l.day)}, among rows of ${monthName(l.near)}`).join('. ')}. If the year was typed wrong, correct it in the log and choose the file again.`, 'warn'));
    const fold = el('details', 'c-fold'); fold.innerHTML = '<summary>Month by month, and the garages</summary>'; box.append(fold);
    fold.append(tableFrom(R.by_month, [{ label: 'Month', key: 'month', render: (r) => esc(r.month ? monthName(r.month) : 'No date') }, { label: kind === 'log' ? 'Jobs' : 'Invoices', key: 'count', num: true, render: (r) => esc(fmt(r.count)) }, { label: 'Total', key: 'total', num: true, render: (r) => esc(aed(r.total)) }], { compact: true }),
      tableFrom(R.garages, [{ label: 'Garage', key: 'name' }, { label: kind === 'log' ? 'Jobs' : 'Invoices', key: 'count', num: true, render: (r) => esc(fmt(r.count)) }], { compact: true }));
    if (kind === 'invoices') box.append(el('p', 'depnote', esc(R.lines_read ? `${countOf(R.itemised.invoices, 'invoice')} keep ${R.itemised.invoices === 1 ? 'its' : 'their'} own work lines. The other ${fmt(R.whole.invoices)} are one line each.` : 'Every invoice is one line for its whole amount: no work lines were given.')));
    box.append(heading('What it should come to')); const g = el('div', 'g-grid'); box.append(g, g0);
    const count = input(g, kind === 'log' ? 'How many jobs there should be' : 'How many invoices there should be', { mode: 'numeric', key: 'stated_count', hint: kind === 'log' ? 'From your own count of the log.' : 'The audit says 239.' });
    const total = input(g, 'What they should come to (AED)', { mode: 'decimal', key: 'stated_total', hint: kind === 'log' ? 'From your own total of the log.' : 'The audit says 423,841.96.' });
    const undated = R.undated ? input(g, `Which day to put the ${countOf(R.undated, K.one)} with no date on`, { type: 'date', value: '', max: today(), key: 'undated_day', hint: `${R.unread_days.length ? `Written as: ${R.unread_days.slice(0, 3).join(', ')}. ` : ''}Each is marked \u201cday not known\u201d.` }) : null;
    checkLine(box, { check: 'See what it will do', save: kind === 'log' ? 'Load the log' : 'Load the invoices',
      missing: () => [/^\d+$/.test(count.value.replace(/,/g, '').trim()) ? null : `Type how many ${K.one}s there should be.`, digits(total.value) == null ? 'Type the total.' : null, undated && !undated.value ? 'Choose the day for the ones with no date.' : null].filter(Boolean),
      ask: (x) => sendFile(PATH, bytes, { ...sent, ...x, stated_count: count.value, stated_total: total.value, undated_day: undated?.value || null }),
      show: (b, x) => { b.append(heading('What saving this will do'), mustRead(esc(plainDays(x.sentence)), 'depsentence'), heading('Checked for you'), checksList(x.checks)); }, done: redraw });
  }
}

export async function tabHistory(host, gen, redraw) {
  if (!seesCosts()) { host.append(closedBlock({ cls: 'GAR', view: 'garage/history', title: 'Garage costs are not open to your role' })); return; }
  const p = panel('The old records', null, 'garage-history'); host.append(p.panel); loading(p.body);
  const d = await read(PATH); if (!alive(gen)) return; p.body.innerHTML = '';
  const live = d.loads.filter((r) => !r.undone_on); const of = (k) => live.find((r) => r.kind === k);
  if (flash) { const n = note(flash, 'ok'); n.dataset.fx = 'keep'; p.panel.before(n); flash = null; }
  const again = (out) => { flash = out?.sentence ? plainDays(out.sentence) : null; redraw(); };
  const inv = of('invoices'); const log = of('log');
  p.body.append(mustRead(esc(inv || log
    ? `${[inv ? `${countOf(inv.kept, 'old invoice')}, ${aed(inv.total)}, ${inv.facts.from ? spanWords(inv.facts.from, inv.facts.to) : 'no dates'}` : 'The old invoices are not loaded', log ? `${countOf(log.kept, 'job')} from the team\u2019s log` : 'the team\u2019s log is not loaded'].join('; ')}.`
    : 'The garage\u2019s past is not loaded yet, so its costs before these pages were opened are missing from every total.')));
  if (d.loads.length) p.body.append(loadsTable(d.loads, again));
  if (live.length) p.body.append(el('p', 'g-links', `<a class="lnk" href="${href('garage', 'visits', 'history')}">Every visit from the old records</a>`));
  const l = panel('Load a file', 'You confirm the columns, then the count and the total. Nothing is kept until the last step.', 'garage-history-load');
  if (inv && log) return;
  if (!mayCost()) { p.body.append(note('Loading a file needs the right to enter garage costs.')); return; }
  host.append(l.panel); loader(l.body, { invoices: inv, log }, again);
}
