/* RECORD › SALIK STATEMENT — a file, its columns, its total.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3. The file is read by the columns a person
   confirms beside its own first lines, and is used only when its lines add up
   to the total printed on it (src/salik_statement.js). Salik's own report needs
   none of that since 2026-12-29: it is read by its content (dropfiles.js), and
   the columns are for a file of any other shape. Which driver
   each crossing belongs to is on Salik, under Finance (salik.js). */
import { el, esc, panel, note, loading, tableFrom, countOf, fmt, verdict, glance, glanceBand, statement, pageFoot, dayStr } from './ui.js';
import { whoField, input, select, choice, digits, today, addDays } from './garage_ui.js';
import { read, recorder, asked, aed, monthName, lastDay, spanWords, sendCost, sendFile, cap1, mustRead, whoName, plainDays, checkLine, checksList, heading, reasonForm, mayRecordCost, mayApprove } from './cost_ui.js';
import { approveForm } from './recordcost.js';
import { dropFiles, otherFile } from './dropfiles.js';

const STATUS = { ok: 'counts', waiting: 'waits for a second person', refused: 'refused, in no total', withdrawn: 'taken out, in no total' };

function statementTable(rows, redraw) {
  const t = tableFrom(rows, [
    { label: 'File', key: 'file_name', render: (s) => `<b>${esc(s.file_name)}</b><div class="dim" data-fx="keep">account ${esc(s.account)}, ${esc(s.fleet_name || s.fleet_id)}</div>` },
    { label: 'Days', key: 'covers_from', render: (s) => esc(spanWords(s.covers_from, s.covers_to)) },
    { label: 'Crossings', key: 'lines_live', num: true, render: (s) => esc(fmt(s.lines)) },
    { label: 'Total', key: 'stated_total', num: true, render: (s) => esc(aed(s.stated_total)) },
    { label: 'Where it stands', key: 'status', render: (s) => `${s.status === 'waiting' ? '<b>Waits for a second person</b>' : esc(STATUS[s.status])}<div class="dim" data-fx="keep">${esc([`loaded by ${whoName(s.loaded_by)}, ${dayStr(s.loaded_on)}`, s.approved_by ? `approved by ${whoName(s.approved_by)}` : null, s.why].filter(Boolean).join(' · '))}</div>` },
    { label: 'Action', render: (s) => { const b = (d, l) => `<button type="button" class="btn g-act" data-do="${d}" data-id="${s.id}">${l}</button>`;
      return `<div class="g-acts">${[s.status === 'waiting' && mayApprove() ? b('approve', 'Approve') + b('refuse', 'Turn down') : '', ['ok', 'waiting'].includes(s.status) && mayRecordCost() ? b('out', 'Take it out') : ''].join('') || '<span class="g-none">nothing to do</span>'}</div>`; } },
  ], { cards: true, cardLead: 'file_name' });
  t.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-do]'); if (!b) return; const s = rows.find((x) => String(x.id) === b.dataset.id); if (!s) return;
    t.querySelectorAll('.g-formrow').forEach((x) => x.remove()); const tr = b.closest('tr'); const fr = el('tr', 'g-formrow'); const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr); const cancel = () => fr.remove();
    if (b.dataset.do === 'approve') approveForm(td, { title: `Approve “${s.file_name}”, ${aed(s.stated_total)}, loaded by ${whoName(s.loaded_by)}`, body: { statement_id: s.id }, done: redraw, cancel });
    else {
      const R = reasonForm(td, b.dataset.do === 'refuse' ? { title: `Turn down “${s.file_name}”`, save: 'Turn it down', done: redraw, cancel, send: (x) => sendCost('/api/costs/approve', { ...x, statement_id: s.id, answer: 'refuse' }) }
        : { title: `Take “${s.file_name}” out`, hint: 'Its crossings stop counting. The file can be loaded again.', save: 'Take it out', done: redraw, cancel, send: (x) => sendCost('/api/costs/salik/withdraw', { ...x, id: s.id }) });
      whoField(R.who);
    }
    td.querySelector('button,input')?.focus({ preventScroll: true });
  });
  return t;
}

/* ── the three steps: the file, its columns, its total ────────────────── */
function loader(host, form, { redraw }) {
  const f = el('div', 'depform g-form'); host.append(f);
  const pick = input(f, 'The statement, as a CSV or Excel file', { type: 'file', value: null, key: 'file', hint: 'Download it from the Salik account. A PDF cannot be read.' });
  pick.accept = '.csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; pick.classList.add('depfile'); whoField(f);
  const step = el('div', 'c-steps'); f.append(step); let bytes = null; let name = '';
  const base = () => ({ name, by: recorder() });
  const open = async (sheet = null) => {
    step.innerHTML = ''; if (!bytes) return;
    loading(step); const o = await sendFile('/api/costs/salik', bytes, { ...base(), sheet }); if (!f.isConnected) return; step.innerHTML = '';
    if (!o.ok) { step.append(note(plainDays(o.error), 'err')); return; }
    columns(o.file, sheet);
  };
  pick.onchange = async () => { const x = pick.files?.[0]; step.innerHTML = ''; bytes = null; if (!x) return; if (!recorder()) { step.append(note('Say who is recording this, then choose the file again.', 'warn')); pick.value = ''; return; } name = x.name; bytes = await x.arrayBuffer(); open(); };

  function columns(file, sheet) {
    const G = file.guess; const box = el('div', 'depform'); step.append(box);
    box.append(heading('Which column is which'), el('p', 'depnote', `${esc(countOf(file.rows, 'row'))} read${file.sheet ? ` from the sheet “${esc(file.sheet)}”` : ''}. These are the file’s own first lines. Change a column if the guess is wrong.`));
    if (file.sheets.length > 1) { const s = select(box, 'Sheet', file.sheets.map((x) => ({ code: x, label: x })), { value: file.sheet, key: 'sheet' }); s.onchange = () => open(s.value); }
    const names = G.heads.map((h) => h.label);
    const seen = tableFrom(G.sample.map((r) => Object.fromEntries(r.map((c, i) => [`c${i}`, c]))), names.map((n, i) => ({ label: n, key: `c${i}`, render: (r) => esc(r[`c${i}`] || '') })), { compact: true });
    const wrap = el('div', 'c-wide'); wrap.append(seen); box.append(wrap);
    const grid = el('div', 'g-grid'); box.append(grid); const cols = {};
    for (const c of form.salik_columns) cols[c.key] = select(grid, c.label, [{ code: '', label: c.need ? 'Choose the column' : 'Not in this file' }, ...G.heads.map((h) => ({ code: h.i, label: h.label }))], { value: G.columns[c.key] == null ? '' : G.columns[c.key], key: `col-${c.key}` });
    const head = input(grid, 'The headings are in row', { mode: 'numeric', value: G.header + 1, key: 'header' });
    const kind = select(grid, 'Which of them is a crossing', [{ code: '', label: 'Every line' }, ...G.types.map((t) => ({ code: t, label: t }))], { key: 'type_value' });
    const showKind = () => { kind.closest('.depfield').hidden = cols.type.value === '' || !G.types.length; }; cols.type.addEventListener('change', showKind); showKind();
    const order = choice(box, G.order_sure ? 'Dates are written' : 'Which comes first in a date like 03/04/2026? The file does not settle it.', [{ code: 'dmy', label: 'Day, then month' }, { code: 'mdy', label: 'Month, then day' }], { value: G.order_sure ? G.order : null, key: 'order' });
    const map = () => ({ header: Number(head.value) - 1, order: order.value, type_value: kind.value || null, columns: Object.fromEntries(Object.entries(cols).map(([k, s]) => [k, s.value === '' ? null : Number(s.value)])) });
    const after = el('div'); const go = el('button', 'btn primary', 'Read the file'); go.type = 'button'; const row = el('div', 'depactions'); row.append(go); box.append(row, after);
    const stale = () => { after.innerHTML = ''; }; box.addEventListener('change', (e) => { if (!after.contains(e.target)) stale(); });
    go.onclick = async () => {
      stale(); if (!order.value) { after.append(note('Say which comes first, the day or the month.', 'warn')); return; }
      go.disabled = true; const o = await sendFile('/api/costs/salik', bytes, { ...base(), sheet, map: map(), step: 'read' }); if (!f.isConnected) return; go.disabled = false;
      if (!o.ok) { after.append(note(plainDays(o.error), 'err')); return; }
      total(after, o, map(), sheet);
    };
  }
  function total(host2, o, map, sheet) {
    const R = o.reading; const box = el('div', 'depform'); host2.append(box);
    box.append(heading('What the file says'), statement([{ label: 'Crossings', value: fmt(R.lines), note: spanWords(R.from, R.to) }, ...(R.left_out.count ? [{ label: 'Lines left out', value: fmt(R.left_out.count), note: `not crossings, ${aed(Math.abs(R.left_out.amount))}` }] : []), { label: 'They come to', value: aed(R.read_total), kind: 'total' }]));
    const g = el('div', 'g-grid'); box.append(g); const m = `${R.from.slice(0, 7)}-01`; const end = lastDay(m); const yesterday = addDays(today(), -1);
    const stated = input(g, 'Total printed on the statement (AED)', { mode: 'decimal', key: 'stated_total', hint: o.file.guess.total != null ? `The file has a total row that says ${aed(o.file.guess.total)}. Type what the statement prints.` : 'Copy it from the statement. It is the proof that every line was read.' });
    const acc = input(g, 'Salik account number', { key: 'account' }); const fl = select(g, 'Fleet', [{ code: '', label: 'Choose the fleet' }, ...form.fleets.map((x) => ({ code: x.id, label: x.name }))], { key: 'fleet_id', value: form.fleets.length === 1 ? form.fleets[0].id : asked().get('f') || '' });
    const a = input(g, 'First day the statement covers', { type: 'date', value: R.from.slice(0, 7) === R.to.slice(0, 7) ? m : R.from, max: today(), key: 'covers_from' });
    const z = input(g, 'Last day it covers', { type: 'date', value: R.from.slice(0, 7) === R.to.slice(0, 7) ? (end < yesterday ? end : yesterday) : R.to, max: today(), key: 'covers_to', hint: 'The days printed on it, not only the days with a crossing.' });
    checkLine(box, { check: 'See what it will do', save: (x) => (x.needs_second ? 'Save and send for approval' : 'Save the statement'),
      missing: () => [digits(stated.value) ? null : 'Type the total printed on the statement.', acc.value.trim() ? null : 'Type the account number.', fl.value ? null : 'Choose the fleet.', a.value && z.value ? null : 'Type the days it covers.'].filter(Boolean),
      ask: async (x) => { const out = await sendFile('/api/costs/salik', bytes, { ...x, ...base(), sheet, map, fleet_id: fl.value, account: acc.value.trim(), covers_from: a.value, covers_to: z.value, stated_total: stated.value.trim() }); return out.ok && out.refused ? { ok: false, error: out.refused } : out; },
      show: (b, x) => { b.append(heading('What saving this will do'), el('p', 'depsentence', esc(plainDays(x.sentence))), heading('Checked for you'), checksList(x.checks)); b.querySelector('.depsentence').dataset.fx = 'keep'; },
      done: redraw });
  }
}

export async function renderSalikStatement(root, kept = null) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  const now = today(); const A = asked(); const y = Number(now.slice(0, 4)) - 1;
  let form; let book; let miss;
  const last = `${new Date(Date.parse(`${now.slice(0, 7)}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 7)}-01`; const month = /^\d{4}-\d{2}-01$/.test(A.get('month') || '') ? A.get('month') : last;
  try { [form, book, miss] = await Promise.all([read('/api/costs/form'), read(`/api/costs/entries?from=${y}${now.slice(4)}&to=${now}`), read(`/api/costs/missing?month=${month}`)]); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The statements could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const redraw = async (out) => { await renderSalikStatement(root); if (out?.sentence) { const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); n.scrollIntoView({ block: 'center' }); } };
  const names = new Map(form.fleets.map((x) => [x.id, x.name])); const st = book.statements.map((s) => ({ ...s, fleet_name: names.get(s.fleet_id) }));
  const live = st.filter((s) => s.status === 'ok'); const wait = st.filter((s) => s.status === 'waiting'); const line = miss.lines.find((l) => l.key === 'salik_paid') || {};
  verdict(vHost, { claim: live.length ? `${countOf(live.length, 'Salik statement')} in use. Every line of ${live.length === 1 ? 'it' : 'each'} adds up to its own printed total.` : 'No Salik statement is loaded yet.' });
  tilesHost.innerHTML = '';
  glance(tilesHost, [
    { key: 's-month', label: `Salik paid, ${monthName(month)}`, value: line.value == null ? null : aed(-line.value), na: line.value == null ? cap1(line.state_text) : null, sub: line.value == null ? null : line.state_text },
    { key: 's-wait', label: 'Waiting for a second person', value: wait.length, sub: wait.length ? 'not in any total until approved' : 'nothing waits' },
    { key: 's-acc', label: 'Salik accounts for each fleet', value: form.settings.salik_accounts?.value ?? null, na: form.settings.salik_accounts ? null : 'not set', sub: form.settings.salik_accounts?.set_by === 'starting value' ? 'assumed until somebody sets it' : null },
  ]);
  if (mayRecordCost()) { const p = panel('Load the Salik files', 'Nothing is kept until you press Save. Fine files can go in here too.', 'salik-load'); root.append(p.panel); dropFiles(p.body, { kind: 'salik', after: (x) => renderSalikStatement(root, x), kept }); otherFile(p.body, (b) => loader(b, form, { redraw })); }
  const l = panel('Loaded in the last twelve months', null, 'salik-list'); root.append(l.panel);
  if (st.length) l.body.append(statementTable(st, redraw)); else l.body.append(note('None. Until one is, the monthly total typed by hand is used.'));
  pageFoot({ basis: 'A crossing counts once, however many files hold it. Which driver crossed, and what each one owes, is on Salik, under Finance.', colophon: [countOf(st.length, 'file'), 'Dubai time'] }, root);
}
