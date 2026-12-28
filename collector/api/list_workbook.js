/* ONE EXCEL FILE FOR THE LISTS PEOPLE WORK FROM: the rows on the screen.
   ─────────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG (docs/RUN-PLAN.md, ROLES, 2026-12-28). Papers due, Off the
   road, Late starts, Joiners and leavers, Handovers, Accidents and Headcount
   are the lists a day is worked from, and none could leave the screen: the top
   bar's button makes the money workbook, which these roles are refused, and
   on the Today pages a revenue file. People copied the rows by hand.

   WHY THE PAGE SENDS ITS ROWS. Seven lists would have been seven queries here,
   each a second reading of a page that already has filters, a sort, a chosen
   day and the reader's own withheld figures: two of them would have disagreed
   within a month. The page sends the table it is showing (api/public/
   listexcel.js) and this only writes it down, so the file is what the reader
   saw: nothing is read from the database, nothing hidden can come out, and a
   list of 40 with a filter on is a file of 40 with the filter named on top.

   The file is written by src/xlsx_write.js and stamped with who took it and
   when (api/access/watermark.js) like every other. */
import { Workbook } from '../src/xlsx_write.js';

export const LISTS = Object.freeze({ 'papers-due': 'Papers due', 'off-road': 'Off the road', 'late-starts': 'Late starts', 'joiners-leavers': 'Joiners and leavers',
  handovers: 'Handovers', accidents: 'Accidents', headcount: 'Headcount' });
const MAX = Object.freeze({ sheets: 8, cols: 40, rows: 5000, text: 600 });
const KINDS = new Set(['text', 'money', 'int', 'num1', 'date', 'datetime']);
const no = (m) => { const e = new Error(m); e.status = 400; throw e; };
const words = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

/** Excel's rules for a tab: 31 characters, none of []:*?/\ and no name twice. */
export function tabName(name, taken) {
  const base = (words(name, 80).replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').replace(/^'+|'+$/g, '').trim() || 'List').slice(0, 31).trim();
  let out = base; for (let i = 2; taken.has(out.toLowerCase()); i += 1) out = `${base.slice(0, 28).trim()} ${i}`;
  taken.add(out.toLowerCase()); return out;
}

export function buildListWorkbook(body, { now = new Date() } = {}) {
  const list = LISTS[body?.list] ? body.list : no('That list has no file.');
  const sheets = Array.isArray(body.sheets) ? body.sheets : [];
  if (!sheets.length) no('There are no rows on the page to put in a file.');
  if (sheets.length > MAX.sheets) no(`A file holds ${MAX.sheets} lists at most.`);
  const wb = new Workbook({ created: now }); const taken = new Set(); let rows = 0;
  const day = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
  const at = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
  for (const s of sheets) {
    const cols = (Array.isArray(s?.cols) ? s.cols : []).map((c) => ({ label: words(c?.label, 80) || ' ', kind: KINDS.has(c?.kind) ? c.kind : 'text' }));
    const data = Array.isArray(s?.rows) ? s.rows : [];
    if (!cols.length || cols.length > MAX.cols) no('That list has no columns we can write.');
    if (data.length > MAX.rows) no(`This list has ${data.length.toLocaleString('en-US')} rows and a file holds ${MAX.rows.toLocaleString('en-US')}. Choose fewer and try again.`);
    const long = (i) => Math.max(cols[i].label.length, ...data.slice(0, 200).map((r) => Math.max(...String(Array.isArray(r) ? r[i] ?? '' : '').split('\n').map((x) => x.length))));
    const t = wb.sheet(tabName(s.name, taken), { widths: cols.map((_, i) => Math.min(46, Math.max(9, long(i) + 2))) });
    t.text(words(s.name, 120) || LISTS[list], 'title');
    t.text([`${LISTS[list]}, ${day} at ${at}, Dubai time`, words(s.said, 300) || null].filter(Boolean).join('. '), 'dim');
    t.blank(); t.header(cols.map((c) => c.label), cols.map((c) => c.kind));
    for (const r of data) {
      if (!Array.isArray(r)) no('A row of that list is not a row.');
      t.row(cols.map((c, i) => { const v = r[i]; return v == null || v === '' ? null : typeof v === 'number' && Number.isFinite(v) ? v : words(v, MAX.text); }));
    }
    rows += data.length;
  }
  return { wb, rows, name: `${list}-${day}.xlsx`, title: LISTS[list] };
}
