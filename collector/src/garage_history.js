/* READING THE GARAGE'S PAST FROM TWO WORKBOOKS.
   ─────────────────────────────────────────────────────────────────────────
   docs/GARAGE-PLAN.md "The existing records, consolidated" and "The work done
   most often"; sql/schema_v170.sql. The operator holds two files: the audit
   workbook built from the garages' own invoices, and the team's maintenance
   log. They hold plates, so they are not in the repository, and the audit
   workbook's own headings were never written down. So nothing here knows a
   heading by heart: it proposes which column is which, a person confirms it
   beside the file's first lines, and the proof that the reading is right is
   that the count and the total equal what that person says they should be
   (api/garage_history_routes.js refuses anything else).

   THE INVOICES. 367 documents were found to be 239 invoices, AED 423,841.96.
   The rules that make one into the other, in this order:
     1  a payment is not an invoice: a cheque's cover page, a payment advice.
        A person names those documents; nothing in a file proves it
     2  a revised copy replaces the one it revises: a person names the pair
     3  the same garage, number, car, date and total twice is one invoice
     4  a document with no date, of the same garage, car and total as one with
        a date, is a copy of it
   An invoice keeps its own work lines only when they fit it: its total divided
   by what they come to before VAT is within 1% of 1.05 (VAT on top) or of 1.00
   (VAT inside, or none). 1,443 of the audit's 1,715 lines were scaled to their
   invoice, so "they add up" proves nothing and this ratio does. Any other
   invoice is one line for its whole amount.

   THE LOG. 373 rows were found to be 357 jobs. A row with no car is not a job
   (blank, or a month's total). Two neighbouring rows that look like one job are
   SHOWN to the person, who says which are: four pairs look alike in the real
   log and only three of them were found to be one job.

   ITS AMOUNTS ARE NOT COSTS. They are what somebody approved before an invoice
   existed, or instead of one. They are kept beside the job.

   DATES IN TWO ORDERS. From row 250 the log writes the day first, and a
   spreadsheet set to American dates had already turned 11/08/2026 into 8
   November (37 of 248 date cells, measured on the live log on 2026-12-25).
   Nothing in such a cell says it is wrong, so a workbook that holds both kinds
   is refused with the way out: a CSV keeps each date as it is written. */
import { readTable, moneyOf, whenOf } from './salik_statement.js';
import { NO_CAR } from '../api/public/garage_model.js';

export { readTable, NO_CAR };
export const MAX_HISTORY = 4 * 1024 * 1024;

const FIELDS = Object.freeze({
  invoices: [
    { key: 'doc', label: 'Document number', need: false, like: /^(doc|document|ref|reference|record|source|file)\b.*(id|no|num|ref|#)?|^id$|^r-?no/i },
    { key: 'garage', label: 'Garage', need: true, like: /vendor|garage|supplier|workshop|issued by/i },
    { key: 'number', label: 'Invoice number', need: true, like: /invoice.*(no|num|#|id|ref)|^invoice$|bill.*(no|num)/i },
    { key: 'day', label: 'Invoice date', need: true, like: /invoice.*date|bill.*date|^date/i },
    { key: 'plate', label: 'Car (plate)', need: true, like: /plate|^car$|^vehicle$|vehicle.*(no|number|id)|car.*(no|number)/i },
    { key: 'total', label: 'Total with VAT', need: true, like: /total.*(incl|vat|invoice|amount|aed)|invoice.*(total|amount|value)|grand total|gross|^total|^amount/i },
    { key: 'vat', label: 'VAT, if it is a column of its own', need: false, like: /^vat\b(?!.*(incl|excl|%|rate))|vat.*amount|tax amount/i },
    { key: 'words', label: 'What was done', need: false, like: /desc|work|job|repair|service|item/i },
  ],
  lines: [
    { key: 'doc', label: 'Document number', need: true, like: /^(doc|document|ref|reference|record|source|file)\b.*(id|no|num|ref|#)?|^id$|^r-?no/i },
    { key: 'words', label: 'What was done', need: true, like: /desc|item|work|job|part|repair/i },
    { key: 'amount', label: 'Amount before VAT', need: true, like: /amount|net|total|price|aed/i },
  ],
  log: [
    { key: 'plate', label: 'Car (plate)', need: true, like: /plate|^car$|^vehicle$/i },
    { key: 'garage', label: 'Garage', need: true, like: /garage|vendor|workshop/i },
    { key: 'day', label: 'Date it went in', need: true, like: /entry.*date|^date|in.*date/i },
    { key: 'out', label: 'Date it came out', need: false, like: /exit.*date|out.*date|return.*date/i },
    { key: 'words', label: 'What was done', need: true, like: /desc|work|job|repair/i },
    { key: 'amount', label: 'Amount', need: true, like: /^cost( aed)?$|^amount|cost.*aed/i },
    { key: 'after', label: 'Amount after a discount', need: false, like: /discount/i },
    { key: 'number', label: 'Invoice number', need: false, like: /invoice.*(no|num|#)/i },
  ],
});
export const HISTORY_KINDS = Object.freeze({
  invoices: { label: 'The old invoices', noun: 'invoice', unit: 'document' },
  log: { label: 'The team\u2019s log', noun: 'job', unit: 'row' },
});
export const historyFields = (kind) => FIELDS[kind].map(({ key, label, need }) => ({ key, label, need }));

/* ── words ────────────────────────────────────────────────────────────── */
const cell = (v) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'object' ? '' : String(v).replace(/\s+/g, ' ').trim());
const squash = (s) => cell(s).toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
const cents = (n) => Math.round(Number(n) * 100);
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/** One plate as the register writes it, or null when the cell is not one car. */
export const plateOf = (v) => { const s = cell(v).toUpperCase().replace(/[\s.-]+/g, ''); return /^(?=.*\d)[A-Z0-9]{2,12}$/.test(s) ? s : null; };

/* What was done, read from the job's own words: the kind of work named FIRST.
   It is a reading, so nothing that warns or compares uses it (the pages say
   "history"), and words that name nothing we know stay "work not named". */
const WORK = [
  ['srs', /\b(air ?bags?|srs|seat ?belts?)\b/], ['recovery', /\b(recover(y|ed)|tow(ing|ed)?|flat ?bed)\b|^ *[a-z][a-z0-9 &.]* to [a-z0-9 &.]+$/],
  ['alignment', /\b(ali[gn]n?ments?|balanc(e|ing))\b/], ['wheels', /\b(rims?|wheel (cover|repair|cap)s?|alloy)\b/],
  ['tyres', /\b(t[yi]re?s?|ty?re?change|puncture)\b|t[yi]re ?change/], ['brakes', /\b(brakes?|brea?ke?s?|brae?ks?|brake ?pads?|calipers?|discs?|disk)\b/],
  ['ac', /\ba\/? ?c\b|\b(air ?con\w*|compressors?\w*|condensers?|evaporators?|gas ?filling|cool(ing|ant)\w*|radiators?|heat ?pump|super ?mani\w*|exp\w+ valve)\b/],
  ['suspension', /\b(suspension|shock\w*|control ?arms?\w*|lower ?arms?\w*|low arms?|upper ?arms?|(l|c|f)?\.? ?ara?ms?|(hub)?bearings?\w*|bushe?s?|stabili[sz]er|ball ?joints?|tie ?rods?|steering|wheel ?bearings?|hub|la|ca)\b/],
  ['glass', /\b(glass|wind ?(shield|screen)|windows?|mirrors?)\b/], ['diagnostics', /\b(program\w*|diagnos\w*|scan\w*|software|coding)\b/],
  ['electrical', /\b(batter(y|ies)|pcs|charg(er|ing) ?(port|unit)?|electric\w*|wiring|sensors?|camera|hv|lv|fuse|alternator)\b/],
  ['service', /\b(oil|filters?|service|servicing|fluids?|coolantrefill)\b/], ['body', /\b(body|paint\w*|dent\w*|bumpers?\w*|polish|fenders?|doors?|bonnet|hood|trunk|quarter|denting)\b/],
  ['exterior', /\b(under ?(body|cover|shield)|liners?|lamps?|lights?|bulbs?|wipers?|grill?e|trims?|handles?|covers?)\b/],
  ['engine', /\b(engine|motors?|gear ?box|transmission|drive ?(shaft|train|unit)|axles?|turbo|mounts?|timing|head ?gasket)\b/],
];
export function workOf(words) {
  const s = ` ${cell(words).toLowerCase()} `; let best = null;
  for (const [code, re] of WORK) { const m = re.exec(s); if (m && (best == null || m.index < best.at)) best = { code, at: m.index }; }
  return best ? best.code : 'not_named';
}

/* ── the columns ──────────────────────────────────────────────────────── */
/** A first guess at the heading row and the columns of one sheet. */
export function proposeColumns(kind, rows) {
  const F = FIELDS[kind]; let header = 0; let best = -1;
  for (let i = 0; i < Math.min(rows.length, 25); i += 1) {
    const cells = (rows[i] || []).map(cell); const hits = F.filter((f) => cells.some((c) => c && c.length < 40 && f.like.test(c))).length;
    if (hits > best) { best = hits; header = i; }
  }
  const heads = (rows[header] || []).map(cell); const taken = new Set(); const columns = {};
  for (const f of F) { const i = heads.findIndex((h, k) => h && !taken.has(k) && f.like.test(h)); columns[f.key] = i < 0 ? null : i; if (i >= 0) taken.add(i); }
  return { header, columns, heads: heads.map((h, i) => ({ i, label: h || `Column ${i + 1}` })),
    sample: rows.slice(header + 1, header + 5).map((r) => heads.map((_, i) => cell(r[i]))) };
}
const reader = (kind, map) => {
  const c = map?.columns || {}; const at = (k) => (Number.isInteger(c[k]) && c[k] >= 0 ? c[k] : null);
  const lacks = FIELDS[kind].filter((f) => f.need && at(f.key) == null).map((f) => f.label);
  return { at, lacks, get: (r, k) => (at(k) == null ? null : r[at(k)]), from: (Number.isInteger(map?.header) ? map.header : 0) + 1 };
};
const chooseThem = (lacks) => `Choose the column for: ${lacks.join(', ')}.`;
const blankRow = (r) => (r || []).every((x) => cell(x) === '');
const nameSet = (list, what) => { const out = new Map(); for (const x of [].concat(list || [])) { const s = cell(x); if (s) out.set(squash(s), s); } return { has: (v) => out.has(squash(v)), delete: (v) => out.delete(squash(v)), left: () => [...out.values()], what }; };

/* A date cell, and whether it can be one: a garage's paper is not from before
   2015, nor from next month. */
const dayIn = (v, order, last) => { const w = whenOf(v, order); const d = w?.day || null; return d && d >= '2015-01-01' && d <= last ? d : null; };

/* ═══ THE INVOICES ════════════════════════════════════════════════════════
   → { documents, kept: [{ ref, row, garage, number, plate, words, day, total,
       vat, lines }], left_out: [{ rule, label, count, amount, refs }], total }
   or { refused }. */
export function readInvoices(rows, map, { payments = [], replaced = [], today, lineRows = null, lineMap = null } = {}) {
  const R = reader('invoices', map); if (R.lacks.length) return { refused: chooseThem(R.lacks) };
  const docs = []; const bad = []; const order = map.order === 'mdy' ? 'mdy' : 'dmy';
  for (let i = R.from; i < rows.length; i += 1) {
    const r = rows[i]; if (blankRow(r)) continue;
    const garage = cell(R.get(r, 'garage')); const number = cell(R.get(r, 'number')); const total = moneyOf(R.get(r, 'total'));
    /* The sheet's own sum, not a document. */
    if (!garage && !number) { if (r.some((c) => /\btotal\b/i.test(cell(c))) || total == null) continue; bad.push(`Row ${i + 1} has an amount and no garage.`); continue; }
    if (total == null) { bad.push(`Row ${i + 1} (${number || garage}) has no total that can be read.`); continue; }
    if (total < 0) { bad.push(`Row ${i + 1} (${number || garage}) is below zero. A credit note is not an invoice.`); continue; }
    const wrote = cell(R.get(r, 'day')); const day = dayIn(R.get(r, 'day'), order, today);
    docs.push({ row: i + 1, ref: cell(R.get(r, 'doc')) || `row ${i + 1}`, garage, number, plate: plateOf(R.get(r, 'plate')), car_words: cell(R.get(r, 'plate')), day,
      unread_day: wrote && !day ? wrote : null, total, vat: moneyOf(R.get(r, 'vat')), words: cell(R.get(r, 'words')) });
  }
  if (bad.length) return { refused: `${bad.slice(0, 5).join(' ')}${bad.length > 5 ? ` And ${bad.length - 5} more like it.` : ''}` };
  if (!docs.length) return { refused: 'No document was found under those headings.' };
  const seen = new Set(); for (const d of docs) { const k = squash(d.ref); if (seen.has(k)) return { refused: `Two rows are both called ${d.ref}. Choose the column that names each document once, or none.` }; seen.add(k); }

  const left = new Map(); const LABEL = { payment: 'Payments, not invoices', replaced: 'Replaced by a revised copy', same: 'The same invoice again', undated: 'An undated copy of a dated invoice' };
  const out = (rule, d, of = null) => { if (!left.has(rule)) left.set(rule, { rule, label: LABEL[rule], count: 0, amount: 0, refs: [] }); const l = left.get(rule); l.count += 1; l.amount = r2(l.amount + d.total); l.refs.push(d.ref); d.gone = rule; if (of) (of.copies = of.copies || []).push(d); };
  const pay = nameSet(payments); const old = new Map([].concat(replaced || []).filter((x) => x?.old && x?.by).map((x) => [squash(x.old), { ...x }]));
  for (const d of docs) if (pay.has(d.ref) || pay.has(d.number)) { out('payment', d); pay.delete(d.ref); pay.delete(d.number); }
  if (pay.left().length) return { refused: `No document is called ${pay.left().join(', ')}. Check the payments you named.` };
  for (const [k, x] of old) {
    const a = docs.find((d) => squash(d.ref) === k || squash(d.number) === k); const b = docs.find((d) => squash(d.ref) === squash(x.by) || squash(d.number) === squash(x.by));
    if (!a || !b || a === b) return { refused: `${!a ? x.old : x.by} is not in the file. Check the revised invoice you named.` };
    out('replaced', a, b);
  }
  const firstOf = new Map();
  for (const d of docs) { if (d.gone) continue; const k = [squash(d.garage), squash(d.number), d.plate || squash(d.car_words), d.day || '', cents(d.total)].join('|'); if (firstOf.has(k)) out('same', d, firstOf.get(k)); else firstOf.set(k, d); }
  const dated = new Map();
  for (const d of docs) if (!d.gone && d.day) { const k = [squash(d.garage), d.plate || squash(d.car_words), cents(d.total)].join('|'); if (!dated.has(k)) dated.set(k, d); }
  for (const d of docs) if (!d.gone && !d.day) { const of = dated.get([squash(d.garage), d.plate || squash(d.car_words), cents(d.total)].join('|')); if (of) out('undated', d, of); }

  /* The work lines, by the document they name. */
  const linesOf = new Map(); let lineCount = 0;
  if (lineRows) {
    const L = reader('lines', lineMap); if (L.lacks.length) return { refused: `On the sheet of work lines: ${chooseThem(L.lacks)}` };
    for (let i = L.from; i < lineRows.length; i += 1) { const r = lineRows[i]; if (blankRow(r)) continue; const k = squash(L.get(r, 'doc')); const amount = moneyOf(L.get(r, 'amount')); if (!k || amount == null || amount < 0) continue;
      lineCount += 1; if (!linesOf.has(k)) linesOf.set(k, []); linesOf.get(k).push({ words: cell(L.get(r, 'words')), amount }); }
    if (!lineCount) return { refused: 'No work line was found on that sheet under those headings.' };
  }
  const kept = docs.filter((d) => !d.gone);
  for (const d of kept) d.lines = linesFor(d, linesOf);
  const own = kept.filter((d) => d.itemised);
  return { documents: docs.length, kept, left_out: [...left.values()], total: r2(kept.reduce((s, d) => s + cents(d.total), 0) / 100), lines_read: lineCount,
    itemised: { invoices: own.length, lines: own.reduce((s, d) => s + d.lines.length, 0) }, whole: { invoices: kept.length - own.length, amount: r2(kept.filter((d) => !d.itemised).reduce((s, d) => s + cents(d.total), 0) / 100) } };
}
/* An amount shared out over weights to the last fils. */
function share(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0); if (!sum) return weights.map((_, i) => (i ? 0 : total));
  const raw = weights.map((w) => (total * w) / sum); const out = raw.map(Math.floor); let rest = total - out.reduce((a, b) => a + b, 0);
  for (const i of raw.map((x, k) => [x - Math.floor(x), k]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, k]) => k)) { if (rest <= 0) break; out[i] += 1; rest -= 1; }
  return out;
}
function linesFor(d, linesOf) {
  const T = cents(d.total); const said = d.vat != null && d.vat >= 0 && cents(d.vat) < T ? cents(d.vat) : null;
  /* Its own lines first; then those of a copy of the same paper. */
  for (const x of [d, ...(d.copies || [])]) {
    const list = linesOf.get(squash(x.ref)) || linesOf.get(squash(x.number)); const sum = (list || []).reduce((s, l) => s + l.amount, 0); if (!sum) continue;
    const ratio = d.total / sum; const onTop = Math.abs(ratio / 1.05 - 1) <= 0.01; if (!onTop && Math.abs(ratio - 1) > 0.01) continue;
    const V = said ?? (onTop ? Math.round((T * 5) / 105) : 0); const w = list.map((l) => cents(l.amount)); const net = share(T - V, w); const vat = share(V, w);
    d.itemised = true;
    return list.map((l, i) => ({ words: l.words || d.words, work_type: workOf(l.words || d.words), parts: net[i] / 100, vat: vat[i] / 100 })).filter((l) => l.parts || l.vat);
  }
  return [{ words: [d.words, 'whole invoice, not split into lines'].filter(Boolean).join(': '), work_type: workOf(d.words), parts: (T - (said || 0)) / 100, vat: (said || 0) / 100 }];
}

/* ═══ THE LOG ═════════════════════════════════════════════════════════════
   `same`: the rows a person says repeat the row above them. A repeat by the
   same garage adds nothing; another garage's bill for the same job adds its
   amount to it. */
export function readLog(rows, map, { same = [], today } = {}) {
  const R = reader('log', map); if (R.lacks.length) return { refused: chooseThem(R.lacks) };
  const order = map.order === 'mdy' ? 'mdy' : 'dmy';
  /* Both kinds of date in one column: see the header. */
  const column = rows.slice(R.from).map((r) => R.get(r, 'day'));
  if (column.some((c) => c instanceof Date) && column.some((c) => { const m = /^(\d{1,2})[-/](\d{1,2})[-/]\d{2,4}$/.exec(c instanceof Date ? '' : cell(c)); return m && Number(m[1]) > 12; })) {
    return { refused: 'This sheet holds dates written in two orders, and the spreadsheet has already read some of them the wrong way round. Open the tab, choose File, Download, CSV, and load that file: a CSV keeps every date as it is written.' };
  }
  const all = []; const left = { blank: [], total: [], same: [] }; let leftTotal = 0; let sameAmount = 0;
  for (let i = R.from; i < rows.length; i += 1) {
    const r = rows[i] || []; const car = cell(R.get(r, 'plate')); const words = cell(R.get(r, 'words')); const amount = moneyOf(R.get(r, 'after')) ?? moneyOf(R.get(r, 'amount'));
    if (!car) { if (/\btotal\b/i.test(words) || amount != null) { left.total.push(i + 1); leftTotal = r2(leftTotal + (amount || 0)); } else left.blank.push(i + 1); continue; }
    const wrote = cell(R.get(r, 'day')); const day = dayIn(R.get(r, 'day'), order, today); const out = dayIn(R.get(r, 'out'), order, today);
    all.push({ row: i + 1, ref: `log row ${i + 1}`, plate: plateOf(car), car_words: car, garage: cell(R.get(r, 'garage')), number: cell(R.get(r, 'number')), day, unread_day: wrote && !day ? wrote : null, out: out && day && out >= day ? out : null, words, amount });
  }
  if (!all.length) return { refused: 'No job was found under those headings.' };
  /* The sheet's empty tail is not part of what it holds. */
  const last = Math.max(...all.map((j) => j.row), ...left.total); left.blank = left.blank.filter((n) => n <= last || rows.slice(n - 1).some((r) => !blankRow(r)));
  const alike = []; const said = new Set([].concat(same || []).map(Number)); const known = new Set(all.map((j) => j.row));
  for (const n of said) if (!known.has(n)) return { refused: `Row ${n} is not a job in this file.` };
  const jobs = [];
  for (const j of all) {
    const p = jobs[jobs.length - 1]; const near = p && (p.last || p.row) >= j.row - 2 && (p.plate || p.car_words) === (j.plate || j.car_words) ? p : null;
    const oneGarage = near && squash(near.garage) === squash(j.garage);
    if (near && ((oneGarage && near.amount != null && near.amount === j.amount) || (near.day && near.day === j.day && squash(near.words) && squash(near.words) === squash(j.words)))) {
      alike.push({ row: j.row, of: near.row, why: oneGarage ? 'the same car, garage and amount' : 'the same car, day and work, from another garage', said: said.has(j.row) });
    }
    if (said.has(j.row)) {
      if (!near) return { refused: `Row ${j.row} is not the same car as the row above it, so it cannot be the same job.` };
      near.last = j.row; left.same.push(j.row);
      if (oneGarage) sameAmount = r2(sameAmount + (j.amount || 0)); else near.amount = r2((near.amount || 0) + (j.amount || 0));
      continue;
    }
    jobs.push(j);
  }
  for (const j of jobs) j.work_type = workOf(j.words);
  /* A year typed wrong stands out against the rows around it. */
  const look = [];
  jobs.forEach((j, i) => { const near = jobs.slice(Math.max(0, i - 3), i + 4).filter((x) => x !== j && x.day).map((x) => x.day).sort(); if (!j.day || near.length < 3) return; const mid = near[Math.floor(near.length / 2)];
    if (Math.abs(Date.parse(j.day) - Date.parse(mid)) > 200 * 864e5) look.push({ row: j.row, day: j.day, near: mid }); });
  const L = (rule, label, refs, amount) => (refs.length ? [{ rule, label, count: refs.length, amount, refs: refs.map((n) => `row ${n}`) }] : []);
  return { documents: all.length + left.blank.length + left.total.length, kept: jobs, alike, look,
    left_out: [...L('blank', 'Rows with no car and no amount', left.blank, 0), ...L('total', 'A total, not a job', left.total, leftTotal), ...L('same', 'The same job as the row above', left.same, sameAmount)],
    total: r2(jobs.reduce((s, j) => s + cents(j.amount || 0), 0) / 100), no_amount: jobs.filter((j) => j.amount == null).length };
}
