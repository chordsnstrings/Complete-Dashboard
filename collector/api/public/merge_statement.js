/* How the merged records add up — ONE statement, on the two pages that count
   them: Driver records (#identity) and Possible duplicates (#same-person).
   ─────────────────────────────────────────────────────────────────────────
   The audit of 2026-12-25 read 543 on one page, 458 on the other and "450 of
   450" in a footnote, and nothing said how they meet. They do: 105 joined by
   themselves on a phone, 438 on a name somebody confirmed, and the 458 are
   those 438 with 20 pairs from HR's list, whose answers are recorded and
   merge nothing. The sum is the server's (api/merge_words.js mergeReckoning);
   this only draws it, so both pages print the same table. */
import { el, esc, fmt, tableFrom, sourceLabel } from './ui.js';

/** The statement as a table, or null when the server sent none. */
export function mergeStatement(rec) {
  if (!rec || !Number.isFinite(rec.merged) || !rec.merged) return null;
  const line = (label, o, extra = {}) => ({ label, pairs: o.pairs, in_totals: o.in_totals, apart: o.pairs - o.in_totals, ...extra });
  const rows = rec.by_basis.map((b) => line(b.automatic ? `${b.type}, joined automatically` : `${b.type}, confirmed by a person`, b));
  const names = rec.by_basis.filter((b) => !b.automatic);
  if (names.length > 1) {
    rows.push(line('All pairs joined on a name', names.reduce((a, b) => ({ pairs: a.pairs + b.pairs, in_totals: a.in_totals + b.in_totals }), { pairs: 0, in_totals: 0 }), { sub: true }));
  }
  const n = (k) => (r) => (r.sub ? `<b>${fmt(r[k])}</b>` : fmt(r[k]));
  const box = el('div');
  box.append(tableFrom(rows, [
    { label: 'How the pair was joined', key: 'label', render: (r) => (r.sub ? `<b>${esc(r.label)}</b>` : esc(r.label)) },
    { label: 'Pairs', key: 'pairs', num: true, render: n('pairs') },
    { label: 'One driver in every total', key: 'in_totals', num: true, render: n('in_totals') },
    { label: 'Driver pages only', key: 'apart', num: true, render: n('apart') },
  ], { compact: true, foot: { label: '<b>All merged pairs</b>', pairs: `<b>${fmt(rec.merged)}</b>`,
    in_totals: `<b>${fmt(rec.in_totals)}</b>`, apart: `<b>${fmt(rec.driver_pages_only)}</b>` } }));
  if (rec.hr_same) {
    const ul = el('ul', 'sp-facts');
    /* Fifteen words at most, each: a longer line is folded away (focus.js),
       and this is the line that joins the two pages' counts. */
    ul.append(el('li', null, `Possible duplicates counts ${fmt(rec.confirmed_same)} confirmed: these ${fmt(rec.on_names)}, and ${fmt(rec.hr_same)} from HR’s list.`),
      el('li', null, 'An answer about a pair from HR’s list is recorded and merges nothing.'));
    box.append(ul);
  }
  return box;
}

/** Which platforms a pair sits across, in words: two accounts on ONE platform
    is a different thing from one driver on two, and "Bolt – Bolt 37" did not
    say which it was. `merged` false for a list that also holds pairs somebody
    ruled two drivers: "one driver" is not true of those. */
export function pairAcross(a, b, merged = true) {
  if (a === b) return `Two ${sourceLabel(a)} accounts${merged ? ', one driver' : ''}`;
  return [sourceLabel(a), sourceLabel(b)].sort().join(' and ');
}
