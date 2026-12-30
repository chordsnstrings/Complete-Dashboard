/* A FILE, ITS COLUMNS, WHAT EVERY ROW WILL DO.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars. Three lists are loaded the same way: new cars
   (addcar.js), fines from the police or the RTA (fine.js) and the kilometers of
   every car (servicedue.js). The server answers all three in one shape: first
   { step: 'columns', file }, then { step: 'read', ...what each row does }
   (src/salik_statement.js reads the file; car_sheet, fine_file and km_sheet
   each guess their own columns). So the three steps are written once, here.

   A person confirms the columns beside the file's own first lines, reads what
   each row would do, and then saves. Nothing is kept before the last step. */
import { el, esc, note, tableFrom, foldRows, countOf } from './ui.js';
import { input, select, whoField } from './garage_ui.js';
import { recorder, sendFile, checkLine, checksList, heading, mustRead, plainDays } from './cost_ui.js';

/** `o`: path, columns [{ key, label, need, note }], check, save (words or a
    function of the answer), missing(ctx) → [sentence], about(ctx) → more for
    the server (may give { error }), extra(host, ctx) → fields of its own,
    show(box, answer, ctx), done(answer, host), again() → back to the page. */
export function sheetLoader(host, o) {
  const f = el('div', 'depform g-form g-grid'); host.append(f);
  const pick = input(f, 'The file', { type: 'file', value: null, key: 'file', wide: true, hint: o.hint || 'Excel (.xlsx) or CSV. A PDF cannot be read.' }); pick.accept = '.xlsx,.csv,.tsv,.txt'; pick.classList.add('depfile');
  const box = el('div', 'g-wide'); f.append(box); let bytes = null; let name = '';
  /* Reading the columns writes nothing, so it does not wait for a name. */
  const open = async (sheet = null) => {
    box.innerHTML = ''; box.append(note('Reading the file.')); const out = await sendFile(o.path, bytes, { by: recorder() || 'ahsan', name, sheet, dry_run: true }); if (!f.isConnected) return; box.innerHTML = '';
    if (!out.ok) { box.append(note(plainDays(out.error), 'err')); return; } columns(out.file, sheet);
  };
  pick.onchange = async () => { box.innerHTML = ''; bytes = null; const file = pick.files?.[0]; if (!file) return; name = file.name; bytes = new Uint8Array(await file.arrayBuffer()); await open(); };

  function columns(file, sheet) {
    const g = file.guess; box.append(heading('Which column is which'), mustRead(`${esc(file.name)}: ${countOf(file.rows, 'row')} read, the titles are on row ${g.header + 1}. Check every column we matched. The first rows are shown below.`, 'c-says'));
    if ((file.sheets || []).length > 1) { const s = select(box, 'Page of the workbook', file.sheets.map((x) => ({ code: x, label: x })), { key: 'sheet', value: file.sheet }); s.addEventListener('change', () => open(s.value)); }
    const map = {}; const grid = el('div', 'depform g-form g-grid c-map'); box.append(grid);
    for (const c of o.columns) map[c.key] = select(grid, `${c.label}${c.need ? ' (needed)' : ''}`, [{ code: '', label: 'Not in the file' }, ...g.heads.map((h) => ({ code: String(h.i), label: h.label }))], { key: `col-${c.key}`, value: g.columns[c.key] == null ? '' : String(g.columns[c.key]), hint: c.note || null });
    const order = select(grid, 'Dates are written', [{ code: 'dmy', label: 'Day first, 31/12/2026' }, { code: 'mdy', label: 'Month first, 12/31/2026' }], { key: 'order', value: g.order || 'dmy', hint: g.order_sure ? 'The file itself shows it.' : 'The file does not settle it. Check one date you know.' });
    if ((g.sample || []).length) { const w = el('div', 'c-wide'); w.append(tableFrom(g.sample.map((r) => Object.fromEntries(r.map((v, i) => [`c${i}`, v]))), g.heads.map((h) => ({ label: h.label, key: `c${h.i}` })), { compact: true })); box.append(w); }
    const ctx = { map, file, chosen: {} }; const last = el('div', 'depform g-form'); box.append(last); o.extra?.(last, ctx); whoField(last);
    checkLine(last, { self: false, check: o.check || 'See what every row will do', save: o.save || 'Save the list',
      missing: () => [...o.columns.filter((c) => c.need === true && map[c.key].value === '').map((c) => `Choose the column for "${c.label}".`), ...(o.missing?.(ctx) || [])],
      ask: async (m) => { const more = (await o.about?.(ctx)) || {}; if (more.error) return { ok: false, error: more.error };
        return sendFile(o.path, bytes, { ...m, ...more, name, sheet: sheet || file.sheet, map: { header: g.header, order: order.value, columns: Object.fromEntries(Object.entries(map).map(([k, s]) => [k, s.value === '' ? null : Number(s.value)])) } }); },
      show: (b, out) => { b.append(mustRead(esc(plainDays(out.sentence)), 'c-says')); if (out.checks?.length) b.append(heading('Checked for you'), checksList(out.checks)); o.show(b, out, ctx, true); },
      done: async (out) => { await o.saved?.(out); if (!host.isConnected) return; box.innerHTML = ''; pick.value = ''; const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; box.append(n); o.show(box, out, ctx, false); const b = el('button', 'btn', o.back || 'Back to the list'); b.type = 'button'; b.onclick = () => o.again(); const r = el('div', 'depactions'); r.append(b); box.append(r); n.scrollIntoView({ block: 'center' }); } });
    grid.addEventListener('change', () => last.dispatchEvent(new Event('change')));
  }
  return f;
}
/** The rows the server did not take, each with its reason. */
export function leftOut(host, rows, { title = 'Rows we refuse', lead = 'plate', label = 'Plate' } = {}) {
  if (!rows?.length) return; host.append(heading(title));
  foldRows(host, tableFrom(rows, [{ label: 'Row', key: 'row', num: true, render: (r) => esc(r.row == null ? '' : r.row) }, { label, key: lead, render: (r) => `<b>${esc(r[lead] || 'none')}</b>` }, { label: 'Why', key: 'why', render: (r) => `<span data-fx="keep">${esc(plainDays(r.why))}</span>` }], { cards: true, cardLead: lead }), { shown: 12, total: rows.length, noun: 'row' });
}
