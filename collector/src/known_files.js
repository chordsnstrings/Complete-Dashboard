/* THE TWO FILES OPERATIONS REALLY DOWNLOADS, KNOWN BY WHAT IS IN THEM.
   ─────────────────────────────────────────────────────────────────────────
   Salik gives "Trips Report" and the traffic department "Detect Traffic
   Violations", both as .xls. Measured on 35 of them (2026-12-29,
   docs/COVERAGE.md "Salik and fine files as they are really downloaded"): one
   heading row each, never different; the account or the traffic file number, the
   days and the printed total are written on the file; one file in 35 had the
   wrong company in its NAME, another had none. So the name is never read, and
   nobody types an account, a day or a total: all of it is taken from here.

   A file that is not one of these two still goes the old way: its columns are
   proposed and a person confirms them (src/salik_statement.js, src/fine_file.js).

   SALIK. A line is one crossing under Salik's own Transaction ID, with VAT in
   the last column. Every file starts at the first of its month again, so the
   same crossing comes ten times over: the ID says so. The report is complete up
   to its last crossing, NOT to the day printed on it: Salik stops charging when
   the balance is short (nine days once) and charges it all when money is in. A
   day is taken as complete when the last crossing on it is after 22:00: on all
   54 full days measured the last one was at 22:37 or later.

   FINES. The printed total is the fines with status Yes, each less the 20 the
   fee carries where it ends in 20 or 70 (15 files of 15, to the fils). Status No
   means it is not in the total yet. A fine that is no longer on a later list was
   paid (the operator, 2026-12-29); which list is later is worked out where the
   lists are kept (api/fine_routes.js), so the order of loading does not matter.

   Pure: rows in, an answer out. No company is named here: which one an account
   number belongs to is learned from the cars and remembered in the database. */
import { cellText, moneyOf, whenOf } from './salik_statement.js';
import { normPlate } from './config.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const plain = (v) => cellText(v).toLowerCase().replace(/\s+/g, ' ');
const DAY_FULL = '22:00:00';
const dayBefore = (d) => new Date(Date.parse(`${d}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);

const SALIK = Object.freeze({ txn: 'transaction id', date: 'trip date', time: 'trip time', posted: 'transaction post date', gate: 'toll gate', direction: 'direction', tag: 'tag number', letter: 'code', digits: 'number', amount: /^total amount \(aed\)/ });
const FINES = Object.freeze({ digits: 'plate number', category: 'plate category', letter: 'plate code', number: 'ticket number', date: 'ticket date', time: 'ticket time', source: 'fines source', fee: 'ticket fee', status: 'ticket status', what: /^the terms of the off?en[cs]e/ });

/** The row that holds every heading of `want`, and where each stands. */
function headings(rows, want) {
  for (let i = 0; i < Math.min(rows.length, 40); i += 1) {
    const cells = rows[i].map(plain); const at = {};
    for (const [k, w] of Object.entries(want)) { const c = cells.findIndex((x) => (w instanceof RegExp ? w.test(x) : x === w)); if (c < 0) break; at[k] = c; }
    if (Object.keys(at).length === Object.keys(want).length) return { row: i, at };
  }
  return null;
}
/** The plate as we write it: its letter and its number. */
const plateOf = (letter, digits) => { const l = cellText(letter).toUpperCase(); const d = cellText(digits).replace(/\D/g, ''); return !d ? null : normPlate(/^[A-Z]{1,3}$/.test(l) ? `${l}${d}` : `${l} ${d}`.trim()); };
const refuse = (kind, bad) => ({ kind, refused: `${bad.length === 1 ? 'One line' : `${bad.length} lines`} could not be read, so the file was not used. Row ${bad[0].row}: ${bad[0].why}.` });

/** Salik's own report. */
function salik(rows, h) {
  const top = rows.slice(0, h.row).flat().map(cellText).filter(Boolean).join(' \n '); const at = h.at;
  const account = /Account\s*No\.?\s*:?\s*(\d{4,})/i.exec(top)?.[1] || null; const span = /From\s+(\d\d-\d\d-\d{4})\s+To\s+(\d\d-\d\d-\d{4})/i.exec(top); const type = /Trip\(s\)\s*Type\s*:\s*([^\n]+)/i.exec(top)?.[1].trim() || null;
  if (type && !/^charged trips$/i.test(type)) return { kind: 'salik', refused: `This report holds “${type.slice(0, 40)}”. Download the one with the charged trips.` };
  if (!account) return { kind: 'salik', refused: 'This report does not say its account number. Download it again from the Salik account.' };
  const lines = []; const bad = []; const ids = new Map(); let printed = null; let count = null;
  for (let i = h.row + 1; i < rows.length; i += 1) {
    const r = rows[i]; if (r.every((c) => cellText(c) === '')) continue;
    const txn = cellText(r[at.txn]);
    if (!txn && r.some((c) => /^total ?trips\b/i.test(cellText(c)))) { const n = r.map(moneyOf).filter((x) => x != null); count = n[0] ?? null; printed = moneyOf(r[at.amount]); continue; }
    const w = whenOf(r[at.date], 'dmy'); const t = whenOf(r[at.time], 'dmy'); const posted = whenOf(r[at.posted], 'dmy'); const amount = moneyOf(r[at.amount]); const plate = plateOf(r[at.letter], r[at.digits]);
    const why = !/^\d+$/.test(txn) ? 'it has no transaction number' : !w?.day ? 'it has no date' : !t?.time ? 'it has no time' : amount == null || amount < 0 ? 'it has no amount' : !plate ? 'it has no plate' : ids.has(txn) ? `transaction ${txn} is also on row ${ids.get(txn)}` : null;
    if (why) { bad.push({ row: i + 1, why }); continue; } ids.set(txn, i + 1);
    lines.push({ row: i + 1, txn, day: w.day, time: t.time, posted: posted?.day || null, gate: cellText(r[at.gate]) || null, direction: cellText(r[at.direction]) || null, tag: cellText(r[at.tag]) || null, plate, amount, nth: 1 });
  }
  if (bad.length) return refuse('salik', bad); if (!lines.length) return { kind: 'salik', refused: 'There is no crossing on this report.' };
  const read_total = r2(lines.reduce((a, l) => a + l.amount, 0));
  if (printed == null || count == null) return { kind: 'salik', refused: 'The last row, with the number of trips and the total, is missing, so the file is not whole. Download it again.' };
  if (count !== lines.length || printed !== read_total) return { kind: 'salik', refused: `The report says ${count} trips and AED ${printed.toFixed(2)}, and its lines are ${lines.length} and AED ${read_total.toFixed(2)}. It is not whole. Download it again.` };
  const sorted = [...lines].sort((a, b) => (`${a.day} ${a.time}` < `${b.day} ${b.time}` ? -1 : 1)); const last = sorted[sorted.length - 1];
  const iso = (d) => d.split('-').reverse().join('-'); const from = span ? iso(span[1]) : sorted[0].day; const to = span ? iso(span[2]) : last.day;
  if (sorted[0].day < from || last.day > to) return { kind: 'salik', refused: `The report says ${from} to ${to} and holds crossings of other days.` };
  return { kind: 'salik', account, from, to, lines, read_total, last: { day: last.day, time: last.time }, complete_to: last.time >= DAY_FULL ? last.day : dayBefore(last.day),
    quiet_days: Math.round((Date.parse(to) - Date.parse(last.day)) / 864e5), plates: [...new Set(lines.map((l) => l.plate))] };
}

/* ── the traffic department's list ─────────────────────────────────────── */
export const AUTHORITIES = Object.freeze(['Dubai Police', 'RTA', 'Abu Dhabi Police', 'Sharjah Police', 'Sharjah Municipality', 'Ajman Police', 'Ras Al Khaimah Police', 'Umm Al Quwain Police', 'Fujairah Police', 'Other']);
/* PTA is the RTA's Public Transport Agency; TAM is its inspection. */
const GIVEN = [[/\brta\b|\bpta\b|bus lanes?/i, 'RTA'], [/sharjah municipality/i, 'Sharjah Municipality'], [/dubai/i, 'Dubai Police'], [/abu dhabi/i, 'Abu Dhabi Police'], [/sharjah/i, 'Sharjah Police'], [/ajman/i, 'Ajman Police'], [/ras al/i, 'Ras Al Khaimah Police'], [/umm al/i, 'Umm Al Quwain Police'], [/fujairah/i, 'Fujairah Police']];
/** Who gave a fine, from the words a list uses. Null when it says nothing. */
export const authorityOf = (v) => { const s = cellText(v); return !s ? null : AUTHORITIES.find((a) => a.toLowerCase() === s.toLowerCase()) || GIVEN.find(([re]) => re.test(s))?.[1] || 'Other'; };
/** "Arabic / English": the English, when there is any. */
export const englishOf = (v) => { const s = cellText(v).replace(/\s+/g, ' '); const p = s.split(' / ').map((x) => x.trim()).filter(Boolean); return p.find((x) => /[a-z]{3}/i.test(x)) || p[0] || s; };
/** What the fine adds to the list's total to pay. */
const owed = (fee) => ([20, 70].includes(fee % 100) ? fee - 20 : fee);

function fines(rows, h) {
  const top = rows.slice(0, h.row); const at = h.at; const names = top.findIndex((r) => r.some((c) => plain(c) === 'traffic file no')); const under = (label) => { const c = names < 0 ? -1 : top[names].findIndex((x) => plain(x) === label); return c < 0 ? null : cellText(top[names + 1]?.[c]) || null; };
  const file_no = under('traffic file no'); const count = moneyOf(under('total tickets')); const printed = moneyOf(under('total amount'));
  if (!file_no || !/^\d{4,}$/.test(file_no)) return { kind: 'fines', refused: 'This list does not say its traffic file number. Download it again.' };
  const lines = []; const bad = []; const seen = new Map();
  for (let i = h.row + 1; i < rows.length; i += 1) {
    const r = rows[i]; if (r.every((c) => cellText(c) === '')) continue;
    const number = cellText(r[at.number]); const w = whenOf(r[at.date], 'dmy'); const t = whenOf(r[at.time], 'dmy'); const amount = moneyOf(r[at.fee]); const plate = plateOf(r[at.letter], r[at.digits]); const status = plain(r[at.status]);
    const why = !/[a-z0-9]/i.test(number) ? 'it has no ticket number' : seen.has(number) ? `ticket ${number} is also on row ${seen.get(number)}` : !w?.day ? 'it has no date' : !t?.time ? 'it has no time' : amount == null || amount <= 0 ? 'it has no fee' : !plate ? 'it has no plate' : !['yes', 'no'].includes(status) ? `its status is “${status || 'empty'}”` : null;
    if (why) { bad.push({ row: i + 1, why }); continue; } seen.set(number, i + 1);
    const source = cellText(r[at.source]);
    lines.push({ row: i + 1, number, plate, day: w.day, time: t.time.slice(0, 5), amount, payable: status === 'yes', source, authority: authorityOf(source) || 'Other', reason: englishOf(r[at.what]).slice(0, 300) || 'The list does not say what it is for' });
  }
  if (bad.length) return refuse('fines', bad);
  if (count != null && count !== lines.length) return { kind: 'fines', refused: `The list says ${count} tickets and holds ${lines.length}. It is not whole. Download it again.` };
  const to_pay = r2(lines.filter((l) => l.payable).reduce((a, l) => a + owed(l.amount), 0)); const when = lines.map((l) => `${l.day} ${l.time}`).sort();
  return { kind: 'fines', file_no, lines, printed, to_pay, agrees: printed == null ? null : printed === to_pay, total: r2(lines.reduce((a, l) => a + l.amount, 0)), first: when[0] || null, last: when[when.length - 1] || null, plates: [...new Set(lines.map((l) => l.plate))] };
}

/** What a file is, from its rows: { kind: 'salik' | 'fines', … }, the same with
    `refused` in words when it is one of them and cannot be used, or null. */
export function knownFile(rows) {
  const s = headings(rows, SALIK); if (s) return salik(rows, s);
  const f = headings(rows, FINES); return f ? fines(rows, f) : null;
}

/** WHOSE FILE IT IS. The cars on it say: on all 35 files every car was one
    company's. The number is remembered from the file before (`was`), and the two
    must agree: a wrong answer would put a month of tolls on the other company.
    `cars` maps a plate to its fleet. → { fleet } or { ask } or { refused }. */
export function companyOf({ plates, cars, was = null, chosen = null }) {
  const by = new Map(); const strange = [];
  for (const p of plates) { const f = cars.get(p); if (f) by.set(f, (by.get(f) || 0) + 1); else strange.push(p); }
  const fleets = [...by.keys()]; const one = fleets.length === 1 ? fleets[0] : null; const how = { strange, cars: plates.length - strange.length };
  if (was) return one && one !== was ? { ...how, refused: 'other', fleet: one, was } : { ...how, fleet: was, by: 'number' };
  if (one) return { ...how, fleet: one, by: 'cars' };
  return chosen ? { ...how, fleet: chosen, by: 'person' } : { ...how, ask: fleets };
}
