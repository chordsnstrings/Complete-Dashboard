/* FINANCE › BANK MATCH — every line on the bank statement, and what it is.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 9; mockup new-bank-match. A person loads the
   bank's own file (src/bank_statement.js reads CSV, Excel, MT940 and camt.053)
   and says what each line is (api/bank_book.js). The app only suggests: a line
   is matched when somebody confirms it, one line has one match, and a match
   that is undone stays in the history.

   NO FILE FROM A REAL BANK HAS BEEN SEEN. The page says so until the first one
   is loaded, and asks for it to be checked line by line.

   WHERE THIS LEAVES THE MOCKUP. "Lines that overlap an earlier file are
   skipped" there; here the file is refused, because two files that disagree
   about one day cannot both be right, and skipping would hide it. And the
   mockup's list of cash put into the bank by the office comes from the Office
   cash box since 2026-12-28 (cashbox.js): a trip to the bank written down there
   is a row of ours like any other, and its line is matched to it.

   ONE LINE CAN BE SEVERAL ROWS. The bank pays the salaries of a month as one
   amount, a hotel pays two invoices with one transfer: a line of AED 99,051.37
   could be matched to nothing (docs/RUN-PLAN.md, M13). A person ticks the rows
   that make up the line; the salary bank file is one row of its own, with its
   number and its total. Undoing the line gives every row back. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, fmt, plural, verdict, glance, glanceBand, pageFoot, pill, statement, foldRows } from './ui.js';
import { href } from './data.js';
import { whoField, input, select, choice, today } from './garage_ui.js';
import { read, recorder, aed, monthName, sendCost, sendFile, mustRead, whoName, plainDays, checkLine, heading, reasonForm, spanWords, asked } from './cost_ui.js';
import { nameForm, monthPick, redrawer, acts, onAct, lnk, small, asMonth, mayLoadBank, mayMatch } from './company_ui.js';

const ST = { ok: 'in use', refused: 'refused, in no total', withdrawn: 'taken out, in no total' };
const inOut = (v) => `<span class="g-nw">${esc(aed(Math.abs(v)))}</span>${small(v > 0 ? 'in' : 'out')}`;
/** The page's first sentence. */
export function bankLine(d) {
  const L = d.lines; if (!d.ever) return 'No bank statement is loaded yet, so nothing here is checked against the bank.';
  if (!L.total) return `No bank line is loaded for ${d.month_name}.`;
  if (L.matched === L.total) return `Every one of the ${countOf(L.total, 'bank line')} of ${d.month_name} is matched.`;
  return `${fmt(L.matched)} of ${countOf(L.total, 'bank line')} ${plural(L.matched, 'is', 'are')} matched for ${d.month_name}. ${L.none ? `${countOf(L.none, 'line')} ${plural(L.none, 'has', 'have')} no match.` : 'The rest wait for you to confirm them.'}`;
}

/* ── loading a statement: the file, its columns, its two balances ─────── */
function loader(host, d, { done }) {
  const f = el('div', 'depform g-form'); host.append(f); const live = d.accounts.filter((a) => !a.retired_on);
  const acc = select(f, 'Account', [{ code: '', label: 'Choose the account' }, ...live.map((a) => ({ code: a.id, label: `${a.name}${a.last4 ? `, ends in ${a.last4}` : ''}` }))], { value: live.length === 1 ? live[0].id : '', key: 'account' });
  const pick = input(f, 'The statement', { type: 'file', value: null, key: 'file', hint: 'CSV, Excel (.xlsx), MT940 or camt.053, up to 4 MB. A PDF cannot be read.' }); pick.accept = '.csv,.xlsx,.xml,.sta,.mt940,.940,.txt'; pick.classList.add('depfile'); whoField(f);
  const step = el('div', 'c-steps'); f.append(step); let bytes = null; let name = ''; const base = () => ({ name, by: recorder(), account_id: acc.value });
  const problem = (h, o) => h.append(note(plainDays(o.error), 'err'));
  const open = async (sheet = null) => {
    step.innerHTML = ''; if (!bytes) return; if (!recorder() || !acc.value) { step.append(note([acc.value ? null : 'Choose the account.', recorder() ? null : 'Say who is recording this.'].filter(Boolean).join(' '), 'warn')); return; }
    loading(step); const o = await sendFile('/api/costs/bank/statement', bytes, { ...base(), sheet, step: 'read' }); if (!f.isConnected) return; step.innerHTML = '';
    if (!o.ok) { problem(step, o); return; } if (o.step === 'columns') columns(o.file, sheet); else last(step, o, {});
  };
  pick.onchange = async () => { const x = pick.files?.[0]; step.innerHTML = ''; bytes = null; if (!x) return; name = x.name; bytes = await x.arrayBuffer(); open(); };
  acc.addEventListener('change', () => { if (bytes) open(); }); /* The name may be chosen after the file. */
  f.addEventListener('click', (e) => { if (bytes && !step.querySelector('.depform') && e.target.closest('.depchip[data-by]')) open(); });

  function columns(file, sheet) {
    const box = el('div', 'depform'); step.append(box); const M = file.map;
    box.append(heading('Which column is which'), el('p', 'depnote', `${esc(file.format_label)}${file.sheet ? `, sheet “${esc(file.sheet)}”` : ''}. These are the file’s own first lines. Change a column if the guess is wrong.`));
    if (file.sheets?.length > 1) { const s = select(box, 'Sheet', file.sheets.map((x) => ({ code: x, label: x })), { value: file.sheet, key: 'sheet' }); s.onchange = () => open(s.value); }
    const seen = tableFrom(file.sample.map((r) => Object.fromEntries(r.map((c, i) => [`c${i}`, c]))), file.names.map((n, i) => ({ label: n || `Column ${i + 1}`, key: `c${i}`, render: (r) => esc(r[`c${i}`] ?? '') })), { compact: true }); const wrap = el('div', 'c-wide'); wrap.append(seen); box.append(wrap);
    const grid = el('div', 'g-grid'); box.append(grid); const cols = {};
    for (const c of d.columns) cols[c.key] = select(grid, c.label, [{ code: '', label: c.need ? 'Choose the column' : 'Not in this file' }, ...file.names.map((n, i) => ({ code: i, label: n || `Column ${i + 1}` }))], { value: M[c.key] == null ? '' : M[c.key], key: `col-${c.key}` });
    const order = choice(box, file.order_known ? 'Dates are written' : 'Which comes first in a date like 03/04/2026? The file does not settle it.', [{ code: 'dmy', label: 'Day, then month' }, { code: 'mdy', label: 'Month, then day' }], { value: file.order_known ? M.order : null, key: 'order' });
    const g2 = el('div', 'g-grid'); box.append(g2); const S = file.suggested || {}; const at = (v) => (v == null ? '' : v.toFixed(2)); const hint = S.opening != null ? 'From the balance column. Check it against the statement.' : 'Copy it from the statement.';
    const o1 = input(g2, 'Opening balance (AED)', { mode: 'decimal', value: at(S.opening), key: 'opening', hint }); const c1 = input(g2, 'Closing balance (AED)', { mode: 'decimal', value: at(S.closing), key: 'closing', hint: 'With the lines between them it is the proof that nothing is missing.' });
    const a = input(g2, 'First day the statement covers', { type: 'date', max: today(), key: 'covers_from', hint: 'As printed. Empty means the day of its first line.' }); const z = input(g2, 'Last day it covers', { type: 'date', max: today(), key: 'covers_to' });
    const map = () => ({ order: order.value, ...Object.fromEntries(Object.entries(cols).filter(([, s]) => s.value !== '').map(([k, s]) => [k, Number(s.value)])) });
    const after = el('div'); const go = el('button', 'btn primary', 'Read the file'); go.type = 'button'; const row = el('div', 'depactions'); row.append(go); box.append(row, after);
    const stale = (e) => { if (!after.contains(e.target)) after.innerHTML = ''; }; box.addEventListener('change', stale); box.addEventListener('input', stale);
    const more = () => ({ sheet, map: map(), opening: o1.value.trim(), closing: c1.value.trim(), covers_from: a.value || null, covers_to: z.value || null });
    go.onclick = async () => {
      after.innerHTML = ''; const miss = [order.value ? null : 'Say which comes first, the day or the month.', o1.value.trim() && c1.value.trim() ? null : 'Type the opening and the closing balance.'].filter(Boolean); if (miss.length) { after.append(note(miss.join(' '), 'warn')); return; }
      go.disabled = true; const o = await sendFile('/api/costs/bank/statement', bytes, { ...base(), ...more(), step: 'read' }); if (!f.isConnected) return; go.disabled = false; if (!o.ok) { problem(after, o); return; } last(after, o, more());
    };
  }
  function last(h, o, more) {
    const R = o.reading; const box = el('div', 'depform'); h.append(box);
    box.append(heading('Does the statement add up?'), statement([{ label: 'Opening balance', value: aed(R.opening), note: dayStr(R.from) }, { label: 'Money in', value: aed(R.money_in), note: countOf(R.in_lines, 'line') }, { label: 'Money out', value: aed(-R.money_out), note: countOf(R.out_lines, 'line') }, { label: 'Closing balance', value: aed(R.closing), kind: 'total', note: `${dayStr(R.to)}. It is what the bank printed.` }]));
    box.append(mustRead(esc([R.account_known ? 'The file names this account.' : R.account_by_last4 ? `The file writes the account number in another way than it was typed here. Both end in ${R.account_last4}. Check that it is this one.` : R.account_last4 ? `The file is for an account that ends in ${R.account_last4}. Check that it is this one: no number was typed for it here.` : 'The file does not say which account it is for. Check that it is this one.', R.pending ? `${countOf(R.pending, 'line')} the bank has not booked yet ${plural(R.pending, 'is', 'are')} left out.` : null, R.skipped ? `${countOf(R.skipped, 'row')} with no amount ${plural(R.skipped, 'is', 'are')} left out.` : null].filter(Boolean).join(' '))));
    if (R.sample.length) box.append(tableFrom(R.sample, [{ label: 'Day', key: 'day', render: (l) => esc(dayStr(l.day)) }, { label: 'The bank says', key: 'words', render: (l) => esc(l.words) }, { label: 'Amount', key: 'amount', num: true, render: (l) => inOut(l.amount) }], { compact: true }));
    const g = el('div'); box.append(g); nameless(g, { save: 'Load the statement', send: () => sendFile('/api/costs/bank/statement', bytes, { ...base(), ...more, dry_run: false }), done: (x) => { if (x.refused) { h.append(note(plainDays(x.refused), 'err')); return undefined; } return done(x); } });
  }
}
/* A button that saves with the name already chosen above it. */
function nameless(host, { save, send, done }) {
  const says = el('div', 'depverdict'); says.setAttribute('role', 'status'); const row = el('div', 'depactions'); const b = el('button', 'btn primary', esc(save)); b.type = 'button'; row.append(b); host.append(says, row);
  b.onclick = async () => { says.innerHTML = ''; b.disabled = true; const o = await send(); if (!host.isConnected) return; b.disabled = false; if (!o.ok) { says.append(note(plainDays(o.error), 'err')); return; } await done(o); };
}
function accountForm(host, d, { done, cancel }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f);
  const name = input(f, 'Name', { key: 'acc-name', placeholder: 'Main account' }); const bank = input(f, 'Bank', { key: 'acc-bank' });
  const no = input(f, 'IBAN or account number', { key: 'acc-number', hint: 'It is not kept: only its last four characters are, and a one-way print of it, so a file for another account is refused.' });
  const fl = select(f, 'Whose money is on it', [{ code: '', label: 'Both fleets' }, ...d.fleets.map((x) => ({ code: x.id, label: x.name }))], { key: 'acc-fleet' }); const from = input(f, 'First month a statement is expected', { type: 'month', value: d.month.slice(0, 7), key: 'acc-from' }); whoField(f);
  checkLine(f, { check: 'Check it', save: 'Add the account', cancel, missing: () => [name.value.trim() ? null : 'Give it a name.', bank.value.trim() ? null : 'Type the bank.', from.value ? null : 'Choose the first month.'].filter(Boolean),
    ask: (x) => sendCost('/api/costs/bank/account', { ...x, name: name.value.trim(), bank: bank.value.trim(), number: no.value.trim() || null, fleet_id: fl.value || null, starts_on: `${from.value}-01` }), show: (b, x) => b.append(mustRead(esc(plainDays(x.sentence)), 'depsentence')), done });
}

/* ── one line: what it may be ─────────────────────────────────────────── */
async function matchForm(host, l, { done, cancel }) {
  loading(host); let c; try { c = await read(`/api/costs/bank/line?id=${l.id}`); } catch (e) { host.innerHTML = ''; host.append(note(e.message, 'err')); return; } if (!host.isConnected) return; host.innerHTML = '';
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(`${aed(Math.abs(l.amount))} ${l.amount > 0 ? 'in' : 'out'} on ${dayStr(l.booked_on)}: what is it?`)));
  const opts = c.choices.map((r, i) => ({ code: `r${i}`, label: `${plainDays(r.words)}, ${aed(Math.abs(r.amount))}, ${dayStr(r.on)}${r.difference ? ` (${aed(Math.abs(r.difference))} ${r.difference > 0 ? 'less' : 'more'} than the bank)` : ''}` })); const nm = c.named.map((n) => ({ code: `n${n.code}`, label: n.label }));
  const bag = new Set(); let many = false; const whole = () => c.choices.filter((r) => bag.has(r)); const sum = () => Math.round(whole().reduce((a, r) => a + r.amount, 0) * 100) / 100; const off = () => Math.round((Math.abs(l.amount) - Math.abs(sum())) * 100) / 100;
  const s = select(f, 'It is', [{ code: '', label: 'Choose' }, ...opts, ...(l.amount > 0 ? [{ code: 'cash', label: 'Cash the office put into the bank' }] : []), ...nm], { key: 'match-to', hint: `${opts.length ? `${countOf(opts.length, 'row')} of ours near it, the nearest amount first${c.more ? `, and ${c.more} further away that are not listed` : ''}. ` : 'No row of ours within 60 days could be this money. '}The last ones on the list are names only: they change no figure.` });
  /* Several rows of ours that the bank paid as one amount. */
  const fold = el('div', 'g-wide'); f.append(fold); const list = el('ul', 'cx-doubts bk-rows'); list.dataset.fx = 'keep'; const total = el('p', 'cx-sum'); total.setAttribute('role', 'status'); total.dataset.fx = 'keep';
  const say = () => { const d = off(); total.innerHTML = bag.size ? `<b>${esc(countOf(bag.size, 'row'))}, ${esc(aed(Math.abs(sum())))}</b>. ${d ? `The bank line is ${esc(aed(Math.abs(d)))} ${d > 0 ? 'more' : 'less'}.` : 'That is the bank line.'}` : 'Tick the rows that make up this line.'; };
  const several = (rows = []) => { many = true; bag.clear(); for (const r of rows) bag.add(r); s.closest('.depfield').hidden = true; fold.innerHTML = ''; list.innerHTML = '';
    c.choices.forEach((r, i) => { const li = el('li'); const w = el('label', 'hi-tick'); const box = el('input'); box.type = 'checkbox'; box.dataset.row = i; box.checked = bag.has(r); box.onchange = () => { if (box.checked) bag.add(r); else bag.delete(r); say(); }; w.append(box, el('span', null, `${esc(plainDays(r.words))}<span class="dim">, ${esc(aed(Math.abs(r.amount)))}, ${esc(dayStr(r.on))}</span>`)); li.append(w); list.append(li); });
    const one = el('button', 'btn', 'It is one row'); one.type = 'button'; one.onclick = () => { many = false; bag.clear(); s.closest('.depfield').hidden = false; offer(); }; const row = el('div', 'depactions'); row.append(one); fold.append(heading('Which rows of ours make up this line'), list, total, row); say(); };
  const offer = () => { fold.innerHTML = ''; if (c.choices.length < 2) return; const found = (c.adds_up || []).map((x) => c.choices.find((r) => r.kind === x.kind && r.target === x.target)).filter(Boolean); const row = el('div', 'depactions');
    if (found.length > 1) { fold.append(mustRead(`${esc(countOf(found.length, 'row'))} of ours add up to this line: ${esc(found.map((r) => `${plainDays(r.words)}, ${aed(Math.abs(r.amount))}`).join('; '))}.`)); const yes = el('button', 'btn', 'Take these rows'); yes.type = 'button'; yes.onclick = () => several(found); row.append(yes); }
    const b = el('button', 'btn', 'It is several rows together'); b.type = 'button'; b.onclick = () => several(); row.append(b); fold.append(row); };
  offer();
  const why = input(f, 'Why, in a few words', { key: 'match-why', hint: 'Needed when the amounts differ, and for a line that is only named.' }); whoField(f);
  const need = () => { if (many) return off() !== 0; const r = s.value[0] === 'r' ? c.choices[Number(s.value.slice(1))] : null; return !r || r.difference !== 0; };
  checkLine(f, { check: 'Check it', save: 'Match it', cancel, missing: () => [many ? (bag.size > 1 ? null : 'Tick at least two rows, or choose one row.') : s.value ? null : 'Choose what it is.', (many ? bag.size > 1 : s.value) && need() && why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean),
    ask: (x) => { if (many) return sendCost('/api/costs/bank/match', { ...x, matches: [{ line_id: l.id, rows: whole().map((r) => ({ kind: r.kind, target: r.target })), why: why.value.trim() || null }] }); const r = s.value[0] === 'r' ? c.choices[Number(s.value.slice(1))] : null; const m = r ? { kind: r.kind, target: r.target } : s.value === 'cash' ? { kind: 'cash' } : { kind: 'named', named: s.value.slice(1) }; return sendCost('/api/costs/bank/match', { ...x, matches: [{ line_id: l.id, ...m, why: why.value.trim() || null }] }); },
    show: (b, x) => b.append(mustRead(esc(plainDays(x.sentence)), 'depsentence')), done });
  if (l.amount < 0) f.append(mustRead(`Is it a cost nobody has recorded, like a bank charge? ${lnk('record-cost', null, 'Record the cost', { type: 'bank_charges', month: `${l.booked_on.slice(0, 7)}-01` })} first, then match the line to it. A cost recorded with a supplier is paid on ${lnk('suppliers', null, 'Suppliers')}: record the payment there, and match the line to that payment.`));
}

export async function renderBankMatch(root, param = null) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); const m0 = asMonth(param) || asMonth(asked().get('month')); let d;
  try { d = await read(`/api/costs/bank${m0 ? `?month=${m0}` : ''}`); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The bank lines could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return; const redraw = redrawer(root, (r) => renderBankMatch(r, d.month)); const L = d.lines;
  verdict(vHost, { claim: bankLine(d) }); tilesHost.innerHTML = '';
  const none = !d.ever ? 'no statement is loaded' : !L.total ? `no line for ${d.month_name}` : null;
  glance(tilesHost, [
    { key: 'bk-ok', label: 'Matched', value: none ? null : fmt(L.matched), na: none, sub: `of ${countOf(L.total, 'line')}` }, { key: 'bk-sug', label: 'Suggested, to confirm', value: none ? null : fmt(L.suggested), na: none, sub: L.suggested ? 'same amount, and the days fit' : 'nothing waits for you' },
    { key: 'bk-none', label: 'No match', value: none ? null : fmt(L.none), na: none, sub: L.none ? 'somebody must say what they are' : 'every line is known' }, { key: 'bk-acc', label: 'Bank accounts', value: d.accounts.filter((a) => !a.retired_on).length, sub: d.accounts.length ? d.accounts.filter((a) => !a.retired_on).map((a) => a.name).join(', ') : 'add the first one below' },
  ]);

  const p1 = panel('Does the statement add up?', 'A file that does not come to the closing balance the bank printed is refused.', 'bank-statements'); root.append(p1.panel);
  monthPick(p1.body, d.months.map((m) => ({ code: m.month, label: `${m.name}${m.loaded ? '' : ', nothing loaded'}` })), d.month, (m) => href('bank-match', m.slice(0, 7)));
  const good = d.statements.filter((s) => s.status === 'ok'); const bad = d.statements.filter((s) => s.status !== 'ok');
  for (const s of good) {
    p1.body.append(heading(`${s.account}, ${spanWords(s.covers_from, s.covers_to)}`), statement([{ label: 'Opening balance', value: aed(s.opening) }, { label: 'Money in', value: aed(s.money_in), note: countOf(s.in_lines, 'line') }, { label: 'Money out', value: aed(-s.money_out), note: countOf(s.out_lines, 'line') }, { label: 'Closing balance', value: aed(s.closing), kind: 'total', note: 'as the bank printed it' }]));
    p1.body.append(mustRead(esc(`“${s.file_name}”, loaded by ${whoName(s.loaded_by)} on ${dayStr(s.loaded_on)}. ${fmt(s.matched)} of its ${countOf(s.lines, 'line')} ${plural(s.matched, 'is', 'are')} matched.`)));
    if (mayLoadBank()) { const u = el('div', 'g-under'); const b = el('button', 'btn g-act', 'Take it out'); b.type = 'button'; b.onclick = () => { if (u.childElementCount) { u.innerHTML = ''; return; } const R = reasonForm(u, { title: `Take “${s.file_name}” out`, hint: 'Its lines stop counting and its matches are undone. The file can be loaded again.', save: 'Take it out', done: redraw, cancel: () => { u.innerHTML = ''; }, send: (x) => sendCost('/api/costs/bank/statement/withdraw', { ...x, id: s.id }) }); whoField(R.who); }; const row = el('div', 'g-acts'); row.append(b); p1.body.append(row, u); }
  }
  if (!good.length) p1.body.append(note(d.accounts.length ? `No statement is loaded for ${d.month_name}.` : 'No bank account is on the list yet. Add it below, then load its statement.'));
  for (const h of d.holes) p1.body.append(note(`${h.account}: no statement covers ${spanWords(h.from, h.to)}.${h.moved ? ` The balance moved by ${aed(h.moved)} in those days.` : ''}`, 'warn'));
  if (bad.length) p1.body.append(tableFrom(bad, [{ label: 'File', key: 'file_name', render: (s) => `<b>${esc(s.file_name)}</b>${small(esc(`${s.account}, ${whoName(s.loaded_by)}, ${dayStr(s.loaded_on)}`))}` }, { label: 'Where it stands', key: 'status', render: (s) => `${esc(ST[s.status])}${small(esc(plainDays(s.why || (s.withdrawn_by ? `${whoName(s.withdrawn_by)}: ${s.withdrawn_why}` : ''))))}` }], { cards: true, cardLead: 'file_name' }));
  if (d.older.lines) p1.body.append(note(`${countOf(d.older.lines, 'line')} of earlier months ${plural(d.older.lines, 'has', 'have')} no match, the oldest of ${dayStr(d.older.from)}.`, 'warn'));

  const p2 = panel('No match: somebody must say what they are', null, 'bank-none'); root.append(p2.panel);
  if (!d.none.length) p2.body.append(note(none ? 'There is no bank line to look at.' : 'Every line is matched or has a suggestion.', none ? undefined : 'ok'));
  else p2.body.append(onAct(tableFrom(d.none, [
    { label: 'Day', key: 'booked_on', render: (l) => `<b class="g-nw">${esc(dayStr(l.booked_on))}</b>` }, { label: 'The bank says', key: 'words', render: (l) => `${esc(l.words || 'nothing')}${small(esc([l.reference, d.accounts.length > 1 ? l.account : null].filter(Boolean).join(' \u00b7 ')))}` }, { label: 'Amount', key: 'amount', num: true, render: (l) => inOut(l.amount) },
    { label: 'What it may be', key: 'could_be', render: (l) => (!l.could_be ? '<span class="g-none">nothing of ours is near it</span>' : `${esc(plainDays(l.could_be.words))}${small(esc([l.could_be.on ? dayStr(l.could_be.on) : null, l.could_be.difference ? `${aed(Math.abs(l.could_be.difference))} ${l.could_be.difference > 0 ? 'more' : 'less'} at the bank` : null].filter(Boolean).join(', ')))}`) },
    { label: 'Action', render: (l) => acts(l.id, [mayMatch() ? ['match', 'Say what it is', true] : null], 'view only') },
  ], { cards: true, cardLead: 'booked_on', sortable: true, sortId: 'bank-none' }), d.none, (l) => l.id, (_w, l, host, cancel) => matchForm(host, l, { done: redraw, cancel })));

  const p3 = panel('Suggested: the same amount, and the days fit', 'One such row of ours, one such line at the bank. Nothing is matched until you confirm it.', 'bank-suggested'); root.append(p3.panel);
  /* The server takes 500 at once; a year loaded in one file can hold more. */
  const batch = d.suggested.slice(0, 500);
  if (!d.suggested.length) p3.body.append(note('Nothing is suggested.'));
  else {
    if (mayMatch()) { const u = el('div', 'g-under'); const b = el('button', 'btn primary g-add', esc(`Confirm the ${batch.length < d.suggested.length ? 'first ' : ''}${countOf(batch.length, 'suggestion')}`)); b.type = 'button';
      b.onclick = () => { if (u.childElementCount) { u.innerHTML = ''; return; } nameForm(u, { title: `Confirm ${countOf(batch.length, 'match', 'matches')}? Each can be undone.`, save: 'Yes, they are right', done: redraw, cancel: () => { u.innerHTML = ''; }, send: (x) => sendCost('/api/costs/bank/match', { ...x, suggested: true, matches: batch.map((l) => ({ line_id: l.id, kind: l.suggestion.kind, target: l.suggestion.target })) }) }); }; p3.body.append(b, u); }
    const t = onAct(tableFrom(d.suggested, [
      { label: 'Day', key: 'booked_on', render: (l) => `<b class="g-nw">${esc(dayStr(l.booked_on))}</b>` }, { label: 'The bank says', key: 'words', render: (l) => esc(l.words || 'nothing') }, { label: 'Amount', key: 'amount', num: true, render: (l) => inOut(l.amount) },
      { label: 'It looks like', key: 'suggestion', render: (l) => `${esc(plainDays(l.suggestion.words))}${small(esc(dayStr(l.suggestion.on)))}` }, { label: 'Action', render: (l) => acts(l.id, [mayMatch() ? ['yes', 'Confirm', true] : null, mayMatch() ? ['match', 'It is something else'] : null], 'view only') },
    ], { cards: true, cardLead: 'booked_on', sortable: true, sortId: 'bank-suggested' }), d.suggested, (l) => l.id, (w, l, host, cancel) => (w === 'match' ? matchForm(host, l, { done: redraw, cancel })
      : nameForm(host, { title: `${aed(Math.abs(l.amount))} is ${plainDays(l.suggestion.words)}`, save: 'Confirm', done: redraw, cancel, send: (x) => sendCost('/api/costs/bank/match', { ...x, suggested: true, matches: [{ line_id: l.id, kind: l.suggestion.kind, target: l.suggestion.target }] }) }))); foldRows(p3.body, t, { shown: 12, total: d.suggested.length, noun: 'suggestion', key: 'bank-suggested' });
  }

  const p4 = panel('Platform settlements against the bank', `What each says it paid in ${d.month_name}, and what the bank shows for the matched ones.`, 'bank-platforms'); root.append(p4.panel);
  if (!d.platforms.length) p4.body.append(note(`No platform reports a settlement in ${d.month_name}.`));
  else if (!good.length) p4.body.append(note(`No bank statement is loaded for ${d.month_name}, so nobody can say what the bank received.`));
  if (d.platforms.length) p4.body.append(tableFrom(d.platforms, [{ label: 'Platform', key: 'label', render: (g) => `<b>${esc(g.label)}</b>${small(esc(countOf(g.rows, 'settlement')))}` }, { label: 'It says it paid', key: 'said', num: true, render: (g) => esc(aed(g.said)) }, { label: 'The bank received', key: 'bank', num: true, render: (g) => (g.bank == null ? `<span class="g-none">${good.length ? 'nothing is matched' : 'no statement'}</span>` : esc(aed(g.bank))) },
    { label: 'Difference', key: 'difference', num: true, render: (g) => (g.difference == null ? '\u2014' : `${esc(aed(g.difference))}${small('on the matched ones')}`) }, { label: 'Not matched yet', key: 'not_found', num: true, render: (g) => (!good.length && !g.found ? '\u2014' : g.not_found ? esc(`${g.not_found} of ${g.rows}`) : 'none') }], { cards: true, cardLead: 'label' }));
  p4.body.append(mustRead(`${lnk('payouts', null, 'Settlements received')} shows a settlement as at the bank only when its line is matched here. A payout of the last days of a month can be on the next month\u2019s statement.`));

  const p5 = panel('Cash handed in against cash put into the bank', null, 'bank-cash'); root.append(p5.panel);
  p5.body.append(statement([{ label: 'Drivers handed in to the office', value: aed(d.cash.handed_in), note: d.month_name }, { label: 'Taken to the bank from the office cash', value: aed(d.cash.taken), note: 'written down on Office cash box' }, good.length || d.cash.banked ? { label: 'Put into the bank', value: aed(d.cash.banked), note: 'the bank lines matched as cash' } : { label: 'Put into the bank', value: null, na: `no bank statement is loaded for ${d.month_name}` }]));
  p5.body.append(mustRead(`They need not be equal: cash can be spent or kept in the office. What should be in the box now is on ${lnk('cash-box', null, 'Office cash box')}.`));

  const p6 = panel('Matched', 'What each line is, who said so, and any difference.', 'bank-matched'); root.append(p6.panel);
  if (!d.matched.length) p6.body.append(note('No line is matched yet.'));
  else {
    const t = onAct(tableFrom(d.matched, [
      { label: 'Day', key: 'booked_on', render: (m) => `<b class="g-nw">${esc(dayStr(m.booked_on))}</b>` }, { label: 'The bank says', key: 'words', render: (m) => esc(m.words || 'nothing') }, { label: 'Amount', key: 'amount', num: true, render: (m) => inOut(m.amount) },
      { label: 'It is', key: 'is', render: (m) => `${m.parts ? esc(`${m.parts.length} rows of ours together`) : esc(plainDays(m.is))}${m.parts ? small(m.parts.map((p) => `${esc(plainDays(p.is))}${p.said_amount == null ? '' : `, ${esc(aed(Math.abs(p.said_amount)))}`}${p.gone ? ` ${pill('undone', 'warn')}` : ''}`).join('<br>')) : ''}${m.gone ? ` ${pill('our row was undone', 'warn')}` : ''}${small(esc([m.kind_label, m.difference ? `${aed(Math.abs(m.difference))} ${m.difference > 0 ? 'more' : 'less'} at the bank` : null, m.why].filter(Boolean).join(' \u00b7 ')))}` },
      { label: 'Said by', key: 'by_whom', render: (m) => `${esc(whoName(m.by_whom))}${small(esc(`${dayStr(m.matched_on)}${m.how === 'suggested' ? ', a suggestion confirmed' : ''}`))}` }, { label: 'Action', render: (m) => acts(m.id, [mayMatch() ? ['undo', 'Undo'] : null], 'view only') },
    ], { cards: true, cardLead: 'booked_on', sortable: true, sortId: 'bank-matched' }), d.matched, (m) => m.id, (_w, m, host, cancel) => { const R = reasonForm(host, { title: m.parts ? `This line is not these ${m.parts.length} rows` : `This line is not ${plainDays(m.is)}`, hint: m.parts ? `The line and all ${m.parts.length} rows go back to the list. The old match is kept with your reason.` : 'It goes back to the list. The old match is kept with your reason.', save: 'Undo the match', done: redraw, cancel, send: (x) => sendCost('/api/costs/bank/unmatch', { ...x, line_id: m.id }) }); whoField(R.who); });
    foldRows(p6.body, t, { shown: 12, total: d.matched.length, noun: 'line', key: 'bank-matched' });
  }
  if (d.undone.length) { const ul = el('ul', 'c-checks'); ul.innerHTML = d.undone.map((u) => `<li data-fx="keep">${esc(`${dayStr(u.booked_on)}, ${aed(Math.abs(u.amount))}: it was “${plainDays(u.was)}” (${whoName(u.by_whom)}). ${whoName(u.undone_by)} undid it on ${dayStr(u.undone_on)}: ${u.undone_why}`)}</li>`).join(''); p6.body.append(heading('Matches that were undone'), ul); }

  const p7 = panel('Load a statement', 'You see that it adds up before anything is kept.', 'bank-load'); if (d.ever) root.append(p7.panel); else p1.panel.after(p7.panel);
  if (!d.ever) p7.body.append(mustRead('This page has not read a real bank file yet: nobody has sent one. It reads CSV, Excel, MT940 and camt.053 by their published rules. Check the first file line by line against the statement.'));
  if (!mayLoadBank()) p7.body.append(note('You can read this page. Loading a statement needs another permission.'));
  else { if (d.accounts.some((a) => !a.retired_on)) loader(p7.body, d, { done: async (x) => { await renderBankMatch(root, x.reading?.from?.slice(0, 7) || d.month); const n = note(plainDays(x.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); } }); else p7.body.append(note('Add the bank account first.')); }

  const p8 = panel('Bank accounts', 'A statement is expected for each, every month.', 'bank-accounts'); if (d.ever) root.append(p8.panel); else p1.panel.after(p8.panel);
  if (d.accounts.length) p8.body.append(onAct(tableFrom(d.accounts, [{ label: 'Account', key: 'name', render: (a) => `<b>${esc(a.name)}</b>${small(esc([a.bank, a.last4 ? `ends in ${a.last4}` : 'no number typed'].join(' \u00b7 ')))}` }, { label: 'Whose money', key: 'fleet_name', render: (a) => esc(a.fleet_name || 'Both fleets') }, { label: 'Read up to', key: 'covered_to', render: (a) => (a.covered_to ? esc(dayStr(a.covered_to)) : '<span class="g-none">nothing loaded</span>') },
    { label: 'Expected', key: 'starts_on', render: (a) => esc(`from ${monthName(a.starts_on)}${a.retired_on ? `, closed on ${dayStr(a.retired_on)}` : ''}`) }, { label: 'Action', render: (a) => acts(a.id, [mayLoadBank() && !a.retired_on ? ['shut', 'It was closed'] : null]) }], { cards: true, cardLead: 'name' }), d.accounts, (a) => a.id,
  (_w, a, host, cancel) => { const f = el('div', 'depform g-form'); host.append(f); const on = input(f, 'Day it was closed at the bank', { type: 'date', max: today(), key: 'closed-on' }); nameForm(f, { title: `${a.name} was closed`, save: 'Save it', done: redraw, cancel, send: (x) => sendCost('/api/costs/bank/account', { ...x, retire: a.id, on: on.value }) }); }));
  else p8.body.append(note('No account is on the list.'));
  if (mayLoadBank()) { const u = el('div', 'g-under'); const b = el('button', `btn g-add${d.accounts.length ? '' : ' primary'}`, 'Add a bank account'); b.type = 'button'; b.onclick = () => { if (u.childElementCount) { u.innerHTML = ''; return; } accountForm(u, d, { done: redraw, cancel: () => { u.innerHTML = ''; } }); u.querySelector('input')?.focus({ preventScroll: true }); }; p8.body.append(b, u); }
  pageFoot({ basis: 'The bank\u2019s own lines, as a person loaded them. A match says what a line is; it adds nothing to a cost, to a revenue or to a driver\u2019s account.', colophon: [d.month_name, countOf(L.total, 'bank line'), 'Dubai time'] }, root);
}
