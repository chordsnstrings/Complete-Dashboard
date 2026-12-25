/* READING A BANK STATEMENT: CSV, EXCEL, MT940 AND CAMT.053.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 9, COMPANY-SYSTEM-PLAN 4.9.

   NO REAL FILE FROM ONE OF THE COMPANY'S BANKS HAS BEEN SEEN YET. The two bank
   formats are read by their published rules (SWIFT MT940 and ISO 20022
   camt.053), and a CSV or an Excel file by columns a person confirms, because
   every bank names and orders them in its own way. The first real file may
   still hold something this reader refuses; it is made to refuse and say why,
   never to guess.

   ONE RULE DECIDES IF A FILE IS READ: what the account opened with, and every
   line in it, must come to what it closed with, to the fils. A file that fails
   it has a line missing, a line read twice or a column read wrong, and nobody
   can say which, so none of it is kept.

   A line's amount is signed as the account sees it: money in is above nought
   and money out is below. Nothing here touches the database.

   TRAPS, each with a line in test/bank_statement.test.mjs:
     · MT940 writes a REVERSED credit as RC and a reversed debit as RD. RC takes
       money out. Read as "C" it is counted twice over.
     · MT940 gives a line's booking day with no year. A line of 31 December on a
       statement that closes on 1 January belongs to the year before.
     · One MT940 file can hold a statement for every day. Each must open with
       what the one before it closed with.
     · camt.053 lists lines that are only PENDING beside the booked ones. They
       are not in the closing balance, so they are left out and counted.
     · camt.053 can print one booked line that covers many payments. The line is
       one line at the bank and stays one here.
     · A bank's CSV can begin with the newest line or the oldest, and with some
       rows about the account before the columns begin. */
import { createHash } from 'node:crypto';
import { readTable, whenOf } from './salik_statement.js';

export const MAX_BANK_FILE = 4 * 1024 * 1024;
export const MAX_BANK_LINES = 20000;
/** What a person ties to a column of a CSV or an Excel file. */
export const BANK_FIELDS = Object.freeze([
  { key: 'date', label: 'Date', need: true, words: ['transaction date', 'posting date', 'booking date', 'post date', 'date'] },
  { key: 'words', label: 'What the bank printed', need: true, words: ['description', 'narration', 'narrative', 'transaction details', 'details', 'particulars', 'remarks'] },
  { key: 'amount', label: 'Amount, in one column', need: false, words: ['amount', 'transaction amount', 'amount aed', 'amount (aed)'] },
  { key: 'in', label: 'Money in', need: false, words: ['credit', 'deposit', 'deposits', 'credits', 'money in', 'paid in', 'credit amount'] },
  { key: 'out', label: 'Money out', need: false, words: ['debit', 'withdrawal', 'withdrawals', 'debits', 'money out', 'paid out', 'debit amount'] },
  { key: 'balance', label: 'Balance after the line', need: false, words: ['running balance', 'balance', 'account balance', 'available balance', 'closing balance'] },
  { key: 'reference', label: 'The bank\u2019s reference', need: false, words: ['reference', 'reference number', 'reference no', 'ref', 'ref no', 'transaction reference', 'transaction id', 'cheque number', 'cheque no'] },
  { key: 'value', label: 'Value date', need: false, words: ['value date', 'val date'] },
]);

const fils = (n) => Math.round(Number(n) * 100);
const aed = (f) => `AED ${(f / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const some = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const realDay = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
/** A one-way print of an account number, so a file for another account can be
    refused without the number itself being kept. */
export const accountPrint = (v) => { const s = String(v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase(); return s.length < 6 ? null : createHash('sha256').update(`bank-account:${s}`).digest('hex'); };
export const accountLast4 = (v) => { const s = String(v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase(); return s.length < 6 ? null : s.slice(-4); };

/** Which of the four formats a file is, from its first bytes. */
export function formatOf(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) return { refused: 'The file arrived empty. Choose it again.' };
  if (buf[0] === 0x50 && buf[1] === 0x4b) return { format: 'xlsx' };
  const head = buf.subarray(0, 4000).toString('utf8').replace(/^\uFEFF/, '');
  if (/^\s*</.test(head)) {
    if (/camt\.053/i.test(head) || /<(\w+:)?BkToCstmrStmt\b/.test(head)) return { format: 'camt053' };
    return { refused: /camt\.05[24]/i.test(head) ? 'That is a report of the day (camt.052 or camt.054), not a statement. It has no closing balance, so it cannot be checked. Download the statement, camt.053.' : 'That XML file is not a bank statement in the camt.053 format.' };
  }
  if (/(^|\n)\s*:20:/.test(head) && /(^|\n)\s*:(25|60F|60M):?/.test(buf.subarray(0, 20000).toString('latin1'))) return { format: 'mt940' };
  return { format: 'csv' };
}

/* The one rule, for all four formats. */
function settle(out) {
  const { opening, closing, lines } = out;
  const moved = lines.reduce((a, l) => a + l.fils, 0); const off = opening + moved - closing;
  if (off !== 0) {
    return { ...out, refused: `The statement does not add up. It opens with ${aed(opening)}, its ${some(lines.length, 'line')} come to ${aed(moved)}, and it closes with ${aed(closing)}: ${aed(Math.abs(off))} ${off > 0 ? 'too much' : 'too little'}. A line is missing, or a column was read wrong. Nothing was kept.`, off };
  }
  return { ...out, in: lines.filter((l) => l.fils > 0).reduce((a, l) => a + l.fils, 0), out: -lines.filter((l) => l.fils < 0).reduce((a, l) => a + l.fils, 0) };
}

/* ── MT940 ─────────────────────────────────────────────────────────────── */
const mtFils = (s) => { const m = /^(\d{1,15})(?:,(\d{0,2}))?$/.exec(s); return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : null; };
const mtDay = (s) => realDay(2000 + Number(s.slice(0, 2)), Number(s.slice(2, 4)), Number(s.slice(4, 6)));
const mtBalance = (v) => { const m = /^([CD])(\d{6})([A-Z]{3})([\d,]+)/.exec(v.trim()); if (!m) return null; const f = mtFils(m[4]); const day = mtDay(m[2]); return f == null || !day ? null : { fils: m[1] === 'D' ? -f : f, day, currency: m[3] }; };

export function readMt940(buf) {
  const text = buf.toString(buf.includes(0xC3) ? 'utf8' : 'latin1').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  /* Every field starts a row with :NN: or :NNx:. A row that does not is the
     rest of the field above it. The envelope ({1:..}{4: and -}) is not a field. */
  const fields = [];
  for (const raw of text.split('\n')) {
    const row = raw.replace(/^\{1:.*?\{4:/, '').replace(/^\s*-\}.*$/, '').replace(/^-$/, '');
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(row);
    if (m) fields.push({ tag: m[1], v: m[2] }); else if (fields.length && row.trim() && !/^\{/.test(row)) fields[fields.length - 1].v += `\n${row}`;
  }
  const parts = []; let cur = null; let account = null;
  for (const { tag, v } of fields) {
    if (tag === '20') { cur = { open: null, close: null, lines: [] }; parts.push(cur); continue; }
    if (!cur) continue;
    if (tag === '25') {
      const a = v.split('\n')[0].trim();
      if (account && accountPrint(a) !== accountPrint(account)) return { refused: 'The file holds statements of more than one account. Download one account at a time.' };
      account = a;
    } else if (tag === '60F' || tag === '60M' || tag === '62F' || tag === '62M') {
      const b = mtBalance(v); if (!b) return { refused: `The balance "${v.trim().slice(0, 40)}" could not be read.` };
      if (b.currency !== 'AED') return { refused: `The statement is in ${b.currency}. Only accounts in AED are read.` };
      if (tag[0] === '6' && tag[1] === '0') cur.open = b; else cur.close = b;
    } else if (tag === '61') {
      const m = /^(\d{6})(\d{4})?(R?[CD])([A-Z])?([\d]+,\d{0,2})([NFS][A-Z0-9]{3})?([^\n]*)(?:\n([\s\S]*))?$/.exec(v.trim());
      const f = m && mtFils(m[5]); const value = m && mtDay(m[1]);
      if (!m || !f || !value) return { refused: `Line ${cur.lines.length + 1} could not be read: "${v.trim().slice(0, 60)}".` };
      let day = value;
      if (m[2]) {
        const y = Number(value.slice(0, 4)); const at = [y - 1, y, y + 1].map((yy) => realDay(yy, Number(m[2].slice(0, 2)), Number(m[2].slice(2)))).filter(Boolean);
        day = at.sort((a, b) => Math.abs(Date.parse(a) - Date.parse(value)) - Math.abs(Date.parse(b) - Date.parse(value)))[0] || value;
      }
      const sign = m[3] === 'C' || m[3] === 'RD' ? 1 : -1;
      const refs = (m[7] || '').split('//');
      cur.lines.push({ day, value, fils: sign * f, reference: (refs[1] || refs[0] || '').trim() || null, extra: (m[8] || '').trim(), words: '' });
    } else if (tag === '86' && cur.lines.length && !cur.close) {
      cur.lines[cur.lines.length - 1].words = v.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  if (!parts.length) return { refused: 'No statement was found in the file.' };
  for (let i = 0; i < parts.length; i += 1) {
    if (!parts[i].open || !parts[i].close) return { refused: `Statement ${i + 1} in the file has no ${parts[i].open ? 'closing' : 'opening'} balance, so it cannot be checked.` };
    if (i && parts[i].open.fils !== parts[i - 1].close.fils) return { refused: `Statement ${i + 1} in the file opens with ${aed(parts[i].open.fils)} and the one before it closed with ${aed(parts[i - 1].close.fils)}. One between them is missing.` };
  }
  const lines = parts.flatMap((p) => p.lines).map((l, i) => ({ line_no: i + 1, day: l.day, value: l.value, fils: l.fils, balance: null, reference: l.reference, words: [l.words, l.extra].filter(Boolean).join(' ') || l.reference || 'No text from the bank' }));
  const first = parts[0].open.day; const last = parts[parts.length - 1].close.day; const days = lines.map((l) => l.day).sort();
  /* The opening balance is dated the evening before the first day it covers,
     unless a line is booked on that same day. */
  const from = [days[0], plus(first, 1)].filter(Boolean).sort()[0]; const to = [last, days[days.length - 1] || last].sort().pop();
  return settle({ format: 'mt940', account, from: from > to ? to : from, to, opening: parts[0].open.fils, closing: parts[parts.length - 1].close.fils, lines, pending: 0 });
}

/* ── camt.053 ──────────────────────────────────────────────────────────── */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (all, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? all));
/* A small reader for a tree of tags. A file with its own entity rules is
   refused before this: a camt file has none, and they are how an XML file is
   made to open other files or to grow without end. */
function tree(xml) {
  const root = { name: '', kids: [], text: '', at: {} }; const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(\/)?([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>|([^<]+)/g;
  let m; let at = 0;
  while ((m = re.exec(xml))) {
    if (m.index !== at) return null; at = re.lastIndex;
    const top = stack[stack.length - 1];
    if (m[1] != null) top.text += m[1];
    else if (m[6] != null) top.text += plain(m[6]);
    else if (m[3]) {
      const name = m[3].replace(/^.*:/, '');
      if (m[2]) { if (top.name !== name || stack.length === 1) return null; stack.pop(); } else {
        const node = { name, kids: [], text: '', at: Object.fromEntries([...(m[4] || '').matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((x) => [x[1], plain(x[2] ?? x[3])])) };
        top.kids.push(node); if (!m[5]) stack.push(node); if (stack.length > 60) return null;
      }
    }
  }
  return at === xml.length && stack.length === 1 ? root : null;
}
const all = (n, name) => (n ? n.kids.filter((k) => k.name === name) : []);
const at = (n, path) => path.split('/').reduce((x, p) => (x ? x.kids.find((k) => k.name === p) : null), n);
const val = (n, path) => { const x = path ? at(n, path) : n; return x ? x.text.trim() || null : null; };
const deep = (n, name, out = []) => { for (const k of n?.kids || []) { if (k.name === name) out.push(k); deep(k, name, out); } return out; };
const xmlFils = (s) => { const m = /^(\d{1,15})(?:\.(\d{1,5}))?$/.exec(String(s || '').trim()); if (!m) return null; const dec = (m[2] || '').padEnd(2, '0'); return /^0*$/.test(dec.slice(2)) ? Number(m[1]) * 100 + Number(dec.slice(0, 2)) : null; };
const xmlDay = (n, path) => { const v = val(n, `${path}/Dt`) || val(n, `${path}/DtTm`); const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || ''); return m ? realDay(Number(m[1]), Number(m[2]), Number(m[3])) : null; };

export function readCamt053(buf) {
  const xml = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (/<!(DOCTYPE|ENTITY)/i.test(xml)) return { refused: 'The file has its own rules in it (DOCTYPE), which a bank statement never has. It was not opened.' };
  const root = tree(xml); if (!root) return { refused: 'The file is not whole: its tags do not match. Download it again.' };
  const stmts = deep(root, 'Stmt'); if (!stmts.length) return { refused: 'No statement was found in the file.' };
  const parts = []; let account = null; let pending = 0;
  for (const s of stmts) {
    const acct = val(s, 'Acct/Id/IBAN') || val(s, 'Acct/Id/Othr/Id');
    if (account && acct && accountPrint(acct) !== accountPrint(account)) return { refused: 'The file holds statements of more than one account. Download one account at a time.' };
    account = account || acct;
    const bal = {};
    for (const b of all(s, 'Bal')) {
      const code = val(b, 'Tp/CdOrPrtry/Cd'); const f = xmlFils(val(b, 'Amt')); if (f == null) return { refused: 'A balance in the file could not be read.' };
      const cur = at(b, 'Amt')?.at.Ccy; if (cur && cur !== 'AED') return { refused: `The statement is in ${cur}. Only accounts in AED are read.` };
      bal[code] = { fils: val(b, 'CdtDbtInd') === 'DBIT' ? -f : f, day: xmlDay(b, 'Dt') };
    }
    /* PRCD is what the statement before this one closed with. */
    const open = bal.OPBD || bal.PRCD; const close = bal.CLBD;
    if (!open || !close) return { refused: `A statement in the file has no ${open ? 'closing' : 'opening'} balance, so it cannot be checked.` };
    const lines = [];
    for (const e of all(s, 'Ntry')) {
      const status = val(e, 'Sts/Cd') || val(e, 'Sts'); if (status && status !== 'BOOK') { pending += 1; continue; }
      const f = xmlFils(val(e, 'Amt')); const day = xmlDay(e, 'BookgDt') || xmlDay(e, 'ValDt'); const dir = val(e, 'CdtDbtInd');
      if (f == null || !day || !['CRDT', 'DBIT'].includes(dir)) return { refused: `Line ${lines.length + 1} could not be read.` };
      const cur = at(e, 'Amt')?.at.Ccy; if (cur && cur !== 'AED') return { refused: `Line ${lines.length + 1} is in ${cur}. Only AED is read.` };
      if (f === 0) continue;
      /* CdtDbtInd already says which way the money went, also on a line that
         reverses another (RvslInd): it is not turned round a second time. */
      const d = at(e, 'NtryDtls'); const who = [...new Set(deep(d, dir === 'CRDT' ? 'Dbtr' : 'Cdtr').map((x) => val(x, 'Nm') || val(x, 'Pty/Nm')).filter(Boolean))];
      const words = [...new Set([...deep(d, 'Ustrd').map((x) => x.text.trim()), val(e, 'AddtlNtryInf')].filter(Boolean))]; const many = deep(d, 'TxDtls').length;
      lines.push({ day, value: xmlDay(e, 'ValDt'), fils: dir === 'CRDT' ? f : -f, reference: val(e, 'AcctSvcrRef') || val(e, 'NtryRef') || deep(d, 'EndToEndId').map((x) => x.text.trim()).find((x) => x && x !== 'NOTPROVIDED') || null,
        words: [...who.slice(0, 2), ...words.slice(0, 3), many > 1 ? `${many} payments in one line` : null].filter(Boolean).join(' \u00b7 ').slice(0, 400) || 'No text from the bank' });
    }
    parts.push({ open, close, lines, from: xmlFrom(s), to: xmlTo(s) });
  }
  parts.sort((a, b) => String(a.close.day || '').localeCompare(String(b.close.day || '')));
  for (let i = 1; i < parts.length; i += 1) if (parts[i].open.fils !== parts[i - 1].close.fils) return { refused: `Statement ${i + 1} in the file opens with ${aed(parts[i].open.fils)} and the one before it closed with ${aed(parts[i - 1].close.fils)}. One between them is missing.` };
  const lines = parts.flatMap((p) => p.lines).map((l, i) => ({ line_no: i + 1, balance: null, ...l }));
  const days = lines.map((l) => l.day).sort(); const pick = (...v) => v.filter(Boolean).sort();
  const from = parts[0].from || pick(days[0], parts[0].open.day)[0] || parts[0].close.day; const to = pick(parts[parts.length - 1].to, parts[parts.length - 1].close.day, days[days.length - 1]).pop();
  if (!from || !to) return { refused: 'The file does not say which days it is for.' };
  return settle({ format: 'camt053', account, from: days[0] && days[0] < from ? days[0] : from, to, opening: parts[0].open.fils, closing: parts[parts.length - 1].close.fils, lines, pending });
}
const xmlFrom = (s) => (val(s, 'FrToDt/FrDtTm') || val(s, 'FrToDt/FrDt') || '').slice(0, 10) || null;
const xmlTo = (s) => (val(s, 'FrToDt/ToDtTm') || val(s, 'FrToDt/ToDt') || '').slice(0, 10) || null;

/* ── CSV and Excel ─────────────────────────────────────────────────────── */
const cell = (v) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'object' ? '' : String(v).trim());
const low = (v) => cell(v).toLowerCase().replace(/[\s_]+/g, ' ').replace(/[.:]$/, '').trim();
/** An amount cell: 1,234.50 · (1,234.50) · -1,234.50 · 1,234.50- · 1,234.50 DR.
    { fils } or null when it is not an amount; an empty cell or a dash is 0. */
export function amountOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-4 ? fils(v) : null;
  let s = cell(v).replace(/^AED\s*|\s*AED$/i, '').replace(/,/g, '').trim();
  if (!s || /^[-\u2013\u2014]$/.test(s)) return 0;
  let sign = 1; const dc = /\s*(CR|DR|C|D)$/i.exec(s); if (dc) { if (/^d/i.test(dc[1])) sign = -1; s = s.slice(0, dc.index).trim(); }
  if (/^\(.*\)$/.test(s)) { sign = -sign; s = s.slice(1, -1).trim(); } if (/-$/.test(s)) { sign = -sign; s = s.slice(0, -1).trim(); }
  const m = /^([-+])?(\d{1,15})(?:\.(\d{1,2}))?$/.exec(s); if (!m) return null;
  return (m[1] === '-' ? -sign : sign) * (Number(m[2]) * 100 + Number((m[3] || '').padEnd(2, '0')));
}
/** The table of a CSV or an Excel file and a first guess at its columns, for a
    person to confirm. */
export function openTable(buf, { sheet = null } = {}) {
  const t = readTable(buf, { sheet }); if (t.refused) return t;
  const rows = t.rows; if (!rows.length) return { refused: 'The file has no rows in it.' };
  let head = -1; let best = 0;
  rows.slice(0, 40).forEach((r, i) => { const n = BANK_FIELDS.filter((f) => r.some((c) => f.words.includes(low(c)))).length; if (n > best) { best = n; head = i; } });
  if (best < 2) head = 0;
  const names = Array.from({ length: Math.max(...rows.slice(head, head + 50).map((r) => r.length)) }, (_, i) => cell(rows[head][i]) || `Column ${i + 1}`);
  const map = { header: head }; const used = new Set();
  for (const f of BANK_FIELDS) for (const w of f.words) { const i = names.findIndex((n, k) => !used.has(k) && low(n) === w); if (i >= 0) { map[f.key] = i; used.add(i); break; } }
  if (map.in != null && map.out != null && map.amount != null) { delete map.amount; }
  const dated = map.date == null ? [] : rows.slice(head + 1).map((r) => cell(r[map.date])).filter(Boolean);
  let order = null;
  for (const d of dated) { const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(d); if (!m) continue; if (Number(m[1]) > 12) { order = 'dmy'; break; } if (Number(m[2]) > 12) { order = 'mdy'; break; } order = 'ask'; }
  map.order = order === 'ask' ? null : order || 'dmy';
  const read = map.date != null ? readRows(rows, { ...map, order: map.order || 'dmy' }) : null;
  return { sheet: t.sheet, sheets: t.sheets, rows, names, map, order_known: order !== 'ask', sample: rows.slice(head + 1, head + 6).map((r) => names.map((_, i) => cell(r[i]))), suggested: read && !read.refused ? { opening: read.opening, closing: read.closing, from: read.lines[0]?.day ?? null, to: read.lines[read.lines.length - 1]?.day ?? null } : null };
}
function readRows(rows, map) {
  const has = (k) => map[k] != null && map[k] !== ''; const get = (r, k) => (has(k) ? r[Number(map[k])] : null);
  if (!has('date') || !has('words')) return { refused: 'Choose the column with the date and the column with the bank\u2019s text.' };
  if (!has('amount') && !(has('in') && has('out'))) return { refused: 'Choose the column with the amount, or both columns for money in and money out.' };
  if (has('amount') && (has('in') || has('out'))) return { refused: 'Choose one amount column, or money in and money out. Not both.' };
  const cols = BANK_FIELDS.map((f) => map[f.key]).filter((v) => v != null && v !== '').map(Number); if (new Set(cols).size !== cols.length) return { refused: 'One column is chosen twice.' };
  const lines = []; const bad = []; let skipped = 0;
  for (let i = Number(map.header) + 1; i < rows.length; i += 1) {
    const r = rows[i]; if (!r || r.every((c) => cell(c) === '')) continue;
    const d = whenOf(get(r, 'date'), map.order); const inn = has('amount') ? null : amountOf(get(r, 'in')); const outt = has('amount') ? null : amountOf(get(r, 'out')); const one = has('amount') ? amountOf(get(r, 'amount')) : null;
    const f = has('amount') ? one : inn == null || outt == null ? null : Math.abs(inn) - Math.abs(outt); const bal = has('balance') ? amountOf(get(r, 'balance')) : null;
    /* A row with no date and no movement is the bank's own note: "Opening
       balance", a total, a page foot. Counted, so nobody has to wonder. */
    if (!d?.day && !(f && has('balance') && bal)) { skipped += 1; continue; }
    if (d?.day && f === 0) { skipped += 1; continue; }
    if (!d?.day || f == null) { bad.push(`row ${i + 1}: ${!d?.day ? `"${cell(get(r, 'date')) || 'nothing'}" is not a date` : 'the amount is not a number'}`); continue; }
    lines.push({ row: i + 1, day: d.day, value: has('value') ? whenOf(get(r, 'value'), map.order)?.day || null : null, fils: f, balance: has('balance') && cell(get(r, 'balance')) !== '' ? bal : null, reference: cell(get(r, 'reference')).slice(0, 120) || null, words: cell(get(r, 'words')).replace(/\s+/g, ' ').slice(0, 400) || 'No text from the bank' });
    if (lines.length > MAX_BANK_LINES) return { refused: `The file holds more than ${MAX_BANK_LINES.toLocaleString('en-US')} lines. Load it in shorter periods.` };
  }
  if (bad.length) return { refused: `${some(bad.length, 'row')} could not be read: ${bad.slice(0, 3).join('; ')}${bad.length > 3 ? '; and more' : ''}. Nothing was kept.` };
  if (!lines.length) return { refused: 'No line with a date and an amount was found. Check the columns.' };
  /* Newest first is turned round, so a balance can be followed down the page. */
  const down = lines[0].day > lines[lines.length - 1].day || (lines[0].day === lines[lines.length - 1].day && lines.length > 1 && follows([...lines].reverse()) && !follows(lines));
  if (down) lines.reverse();
  const b0 = lines[0].balance; const b1 = lines[lines.length - 1].balance;
  return { lines, skipped, opening: b0 == null ? null : b0 - lines[0].fils, closing: b1 };
}
const follows = (lines) => lines.every((l, i) => !i || l.balance == null || lines[i - 1].balance == null || lines[i - 1].balance + l.fils === l.balance);

/** The lines of a CSV or an Excel file, by the columns a person confirmed, and
    checked against the two balances printed on the statement. */
export function readTableStatement(rows, map, { opening, closing, from, to }) {
  if (!['dmy', 'mdy'].includes(map.order)) return { refused: 'Say if the dates are day first or month first. The file does not show it.' };
  const r = readRows(rows, map); if (r.refused) return r;
  if (opening == null || closing == null) return { refused: 'Type the opening and the closing balance the bank printed. Without them the lines cannot be checked.' };
  const lines = r.lines;
  for (let i = 1; i < lines.length; i += 1) {
    const a = lines[i - 1].balance; const l = lines[i];
    if (a != null && l.balance != null && a + l.fils !== l.balance) return { refused: `The balance does not follow at row ${l.row}: it was ${aed(a)}, the line is ${aed(l.fils)}, and the bank shows ${aed(l.balance)}. A line is missing, or a column was read wrong. Nothing was kept.` };
  }
  const first = lines[0].day; const last = lines[lines.length - 1].day;
  if (from && from > first) return { refused: `The first line is of ${first}, before the first day you typed.` };
  if (to && to < last) return { refused: `The last line is of ${last}, after the last day you typed.` };
  return settle({ account: null, from: from || first, to: to || last, opening, closing, lines: lines.map((l, i) => ({ ...l, line_no: i + 1 })), pending: 0, skipped: r.skipped });
}
