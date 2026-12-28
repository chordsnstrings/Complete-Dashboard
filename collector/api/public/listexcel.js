/* "DOWNLOAD (EXCEL)" ON THE LISTS PEOPLE WORK FROM: one button, one address.
   ─────────────────────────────────────────────────────────────────────────
   Papers due, Off the road, Late starts, Joiners and leavers, Handovers,
   Accidents and Headcount (docs/RUN-PLAN.md, ROLES, 2026-12-28). The file is
   the table as it stands on the page when the button is pressed: its rows in
   their order, the filter and the day that are on, folded rows too, and no
   column the reader is not shown. Read from the page itself, so the file cannot
   say something the page does not (api/list_workbook.js). */
import { el, esc } from './ui.js';
import { canDo } from './access.js';

const tidy = (s) => String(s ?? '').replace(/\u00a0/g, ' ').split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
/* What a cell says, with buttons and the narrow layout's own labels left out.
   textContent and a line break a block, not innerText: a folded row has no
   layout, and innerText of it is empty. */
function cellText(td) {
  const c = td.cloneNode(true);
  /* A mark stands for its name: a platform's badge, a lamp. */
  c.querySelectorAll('[aria-label], img[alt], [title]').forEach((x) => { if (!tidy(x.textContent).length) x.textContent = ` ${x.getAttribute('aria-label') || x.getAttribute('alt') || x.getAttribute('title') || ''} `; });
  c.querySelectorAll('button, .btn, input, select, svg, .sr, [hidden]').forEach((x) => x.remove());
  c.querySelectorAll('br').forEach((x) => x.replaceWith('\n'));
  c.querySelectorAll('div, p, li, small').forEach((x) => { x.prepend('\n'); x.append('\n'); });
  return tidy(c.textContent).join(', ');
}
const NUM = /^(AED )?([−-]?)(AED )?(\d[\d,]*)(\.\d+)?$/;
const asNumber = (t) => { const m = NUM.exec(t); return m ? { v: Number(`${m[2] ? '-' : ''}${m[4].replace(/,/g, '')}${m[5] || ''}`), money: Boolean(m[1] || m[3]), dec: m[5] ? m[5].length - 1 : 0 } : null; };

/** One table of the page as { name, cols, rows }, or null where it has none. */
export function sheetOf(table, name) {
  const heads = [...(table?.tHead?.rows?.[table.tHead.rows.length - 1]?.cells || [])]; const body = [...(table?.tBodies?.[0]?.rows || [])].filter((r) => r.cells.length === heads.length);
  if (!heads.length || !body.length) return null;
  const label = heads.map((h) => { const c = h.cloneNode(true); c.querySelectorAll('svg, .sr, .sarr, [aria-hidden="true"]').forEach((x) => x.remove()); return tidy(c.textContent).join(' '); });
  const text = body.map((r) => [...r.cells].map(cellText));
  /* A column of buttons, or an empty one, is not data. */
  const keep = label.map((_, i) => i).filter((i) => !/^actions?$/i.test(label[i]) && text.some((r) => r[i]));
  const num = new Map(keep.map((i) => { const n = text.map((r) => r[i]).filter((t) => t && t !== '\u2014').map(asNumber); return [i, n.length && n.every(Boolean) ? { money: n.some((x) => x.money || x.dec === 2), dec: Math.max(...n.map((x) => x.dec)), aed: n.some((x) => x.money) } : null]; }));
  return { name,
    cols: keep.map((i) => { const n = num.get(i); return { label: n?.aed && !/AED/.test(label[i]) ? `${label[i]} (AED)` : label[i], kind: !n ? 'text' : n.money ? 'money' : n.dec ? 'num1' : 'int' }; }),
    rows: text.map((r) => keep.map((i) => (r[i] === '\u2014' ? '' : num.get(i) ? asNumber(r[i])?.v ?? '' : r[i]))) };
}

/** The button. `panels`: the data-panel names of the lists, in the file's order;
    `sheets`: for a screen that has no table (the phone's Late starts), its rows;
    `said`: the filter, the day or the dates that are on. */
export function excelButton(host, { list, root, panels = [], sheets = null, said = null, before = null }) {
  const box = el('div', 'xl-row'); const b = el('button', 'btn', 'Download (Excel)'); b.type = 'button'; b.dataset.xlsx = list;
  const says = el('span', 'xl-says'); says.setAttribute('role', 'status'); box.append(b, says);
  if (!canDo('export')) return null;
  if (before) host.insertBefore(box, before); else host.append(box);
  const name = (p) => tidy(p.querySelector('h2, h3')?.textContent).join(' ');
  b.onclick = async () => {
    b.disabled = true; says.textContent = '';
    try {
      const got = (sheets ? sheets() : panels.flatMap((id) => [...root.querySelectorAll(`[data-panel="${id}"]`)].map((p) => sheetOf(p.querySelector('table'), name(p))))).filter((s) => s && s.rows.length);
      if (!got.length) { says.textContent = 'There are no rows on this page to put in a file.'; return; }
      const extra = typeof said === 'function' ? said() : said;
      const r = await fetch('/api/export/list.xlsx', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list, sheets: got.map((s) => ({ ...s, said: extra })) }) });
      if (!r.ok) { let why = ''; try { why = (await r.json()).detail || ''; } catch { /* not json */ } says.textContent = why || `The file could not be made (${r.status}).`; return; }
      const file = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || `${list}.xlsx`;
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = file; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      const n = got.reduce((s, x) => s + x.rows.length, 0); says.innerHTML = `${esc(file)}: ${n.toLocaleString('en-US')} ${n === 1 ? 'row' : 'rows'}`;
    } catch { says.textContent = 'The server could not be reached. Try again.'; } finally { b.disabled = false; }
  };
  return box;
}
