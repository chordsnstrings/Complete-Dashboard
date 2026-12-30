/* RECORD › CASH OF ONE DAY: every hand-in of a day on one list.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, finding M1. The cash desk takes cash from many drivers in
   the evening. The form records one at a time, each with a driver to find, a
   picture and two buttons: about forty times the same work, 2026-12-28.

   Here everybody who holds cash is a row with what he holds and a box for the
   amount; one picture of the signed sheet serves all of them, one check names
   the rows that look wrong, and one save writes them all or none. Each row is
   the same ledger entry the single form writes, by the same function on the
   server, with a receipt number of its own.

   WHAT IS NOT CERTAIN IS SAID. What a driver holds is "at most": trips a
   platform sends late, card payments and hand-ins of before the last 30 days
   are not all in it (api/cash_held.js). So more than he holds is a question,
   never a refusal: a person ticks that it is right.

   #cash-day/2026-12-28 is another day, …/sheet the list to print and sign,
   …/receipts every receipt of the day, #cash-day/receipt/12 one of them. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, verdict, glance, glanceBand, pageFoot } from './ui.js';
import { href } from './data.js';
import { whoField, field, input, digits, today } from './garage_ui.js';
import { read, aed, sendCost, proofField, checkLine, checksList, heading, mustRead, whoName, plainDays, peopleList } from './cost_ui.js';
import { redrawer, lnk, small } from './company_ui.js';
import { mayCash } from './cashwait.js';
import { driverLink, takenWords } from './money_parts.js';
import { renderReceipts, renderSheet, receiptLink } from './cash_receipt.js';

const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d));
const cents = (s) => { const n = digits(s); return n == null ? null : Math.round(n * 100); };

/** The first sentence: who still has cash, and what came in. */
export function dayLine(d) {
  const n = d.rows.filter((r) => r.holds > 0).length; const now = d.day === d.today;
  const came = d.done.length ? `${countOf(d.done.length, 'hand-in')} ${d.done.length === 1 ? 'is' : 'are'} recorded ${now ? 'today' : `for ${dayStr(d.day)}`}, ${aed(d.handed_in)}.` : `No hand-in is recorded ${now ? 'today' : `for ${dayStr(d.day)}`} yet.`;
  return `${n ? `${countOf(n, 'driver')} ${n === 1 ? 'holds' : 'hold'} at most ${aed(d.holds)} in cash${now ? '' : ` as of ${dayStr(d.day)}`}.` : 'No driver holds cash of the last 30 days.'} ${came}`;
}

export async function renderCashDay(root, param, sub) {
  root.innerHTML = ''; if (param === 'receipt') return renderReceipts(root, { entry: sub });
  const on = isDay(param) ? param : today(); if (sub === 'receipts') return renderReceipts(root, { day: on });
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await read(`/api/cash/day?${new URLSearchParams({ day: on })}`); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(/^400/.test(e.message) ? 'That day has not come yet.' : `The cash of the day could not be read: ${e.message}`, 'err')); return null; }
  if (!root.isConnected) return null; if (sub === 'sheet') return renderSheet(root, d);
  const redraw = redrawer(root, (r) => renderCashDay(r, param, sub)); const n = d.rows.filter((r) => r.holds > 0).length;
  tilesHost.innerHTML = ''; verdict(vHost, { claim: dayLine(d) });
  glance(tilesHost, [
    { key: 'cd-hold', label: 'Drivers hold, at most', value: aed(d.holds), sub: n ? countOf(n, 'driver') : 'nobody holds cash of the last 30 days' },
    { key: 'cd-in', label: 'Handed in that day', value: d.done.length ? aed(d.handed_in) : null, na: d.done.length ? null : 'nobody has handed in yet', sub: d.done.length ? countOf(d.done.length, 'hand-in') : '' },
  ]);

  const p = panel('Who hands in cash', 'Type the amount beside each driver who hands in. Leave the others empty.', 'cash-day'); root.append(p.panel);
  const tools = el('div', 'depform g-form cx-tools'); p.body.append(tools);
  const pick = input(tools, 'Day', { type: 'date', value: on, max: d.today, key: 'day' }); pick.onchange = () => { if (isDay(pick.value) && pick.value !== on) location.hash = href('cash-day', pick.value === d.today ? null : pick.value); };
  const bar = el('div', 'depactions'); bar.innerHTML = `<a class="btn" href="${esc(href('cash-day', on, 'sheet'))}">Print the list to sign</a>${d.done.length ? `<a class="btn" href="${esc(href('cash-day', on, 'receipts'))}">Print ${d.done.length === 1 ? 'the receipt' : `all ${d.done.length} receipts`}</a>` : ''}`; tools.append(bar);
  if (d.closed) p.body.append(note(plainDays(d.closed), 'warn'));
  else if (!mayCash()) { p.body.append(note('Your role reads the cash and does not record it.')); drawHeld(p.body, d); } else drawForm(p.body, d, redraw);

  if (d.done.length) {
    const q = panel(`Handed in on ${dayStr(d.day)}`, null, 'cash-day-done'); root.append(q.panel);
    q.body.append(tableFrom(d.done, [
      { label: 'Receipt', key: 'no', render: (r) => receiptLink({ receipt_no: r.no, id: r.entry_id }) },
      { label: 'Driver', key: 'name', render: (r) => driverLink(r.person_id, r.name, 'money') },
      { label: 'Amount', key: 'amount', num: true, render: (r) => esc(aed(r.amount)) },
      { label: 'Taken by', key: 'entered_by', render: (r) => `${esc(whoName(r.entered_by))}${small(esc(r.typed.slice(11)))}` },
      { label: 'Picture', key: 'receipt_sha', render: (r) => (r.receipt_sha ? `<a class="lnk" href="/api/ledger/receipt/${esc(r.receipt_sha)}" target="_blank" rel="noopener">Open</a>` : '<span class="g-none">none</span>') },
    ], { cards: true, cardLead: 'name', sortable: true, sortId: 'cash-day-done', foot: { amount: esc(aed(d.handed_in)) } }));
    if (d.elsewhere?.count) q.body.append(mustRead(`${esc(aed(d.elsewhere.amount))} more came off drivers\u2019 cash that day and never reached the desk: paid into the bank, or kept back in a last money.`));
    q.body.append(mustRead(`A mistake is corrected on the driver\u2019s own page or under ${lnk('deposits', null, 'Cash hand-in')}. The receipt then says that it does not count.`));
  }
  pageFoot({ basis: 'What a driver holds is at most: cash fares of the last 30 days, less card payments and what was handed in.' });
  return null;
}

/* A count stands at the end of its day (api/cash_held.js), so a hand-in of the
   same day was before it and does not lower the figure: said, or the row reads
   as if the hand-in was lost. */
const holdsWords = (r) => [r.counted ? 'counted that day, after its hand-ins' : r.since ? `since ${dayStr(r.since)}` : null, r.fleet, r.handed_in ? `${aed(r.handed_in)} already handed in that day` : null, takenWords(r.taken)].filter(Boolean).join(' \u00b7 ');
function drawHeld(host, d) {
  const rows = d.rows.filter((r) => r.holds > 0); if (!rows.length) return;
  host.append(tableFrom(rows, [{ label: 'Driver', key: 'name', render: (r) => `${driverLink(r.person_id, r.name, 'money')}${small(esc(holdsWords(r)))}` }, { label: 'Holds at most', key: 'holds', num: true, render: (r) => esc(aed(r.holds)) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'cash-held', foot: { holds: esc(aed(d.holds)) } }));
}

function drawForm(host, d, redraw) {
  const f = el('div', 'depform g-form cx-day'); host.append(f); const list = d.rows.map((r) => ({ ...r })); const sure = new Set();
  const find = input(f, 'Find a driver on the list', { type: 'search', key: 'find' });
  const ul = el('ul', 'cx-rows'); ul.dataset.fx = 'keep'; f.append(ul); const nobody = el('p', 'depnote', 'Nobody on the list has that name.'); nobody.hidden = true; f.append(nobody);
  const boxes = new Map();
  const add = (r) => {
    const li = el('li', 'cx-row'); li.dataset.pid = r.person_id; li.innerHTML = `<span class="cx-who"><b>${esc(r.name || 'no name on record')}</b>${small(esc(holdsWords(r)))}</span><span class="cx-holds">${r.holds > 0 ? `${esc(aed(r.holds))}<span class="dim">holds at most</span>` : '<span class="dim">holds no cash of the last 30 days</span>'}</span>`;
    const w = el('span', 'cx-amt'); const i = el('input', 'depinput'); i.inputMode = 'decimal'; i.autocomplete = 'off'; i.placeholder = 'AED'; i.setAttribute('aria-label', `Amount from ${r.name || 'the driver'}, AED`); w.append(i);
    if (r.holds > 0) { const b = el('button', 'btn', 'All of it'); b.type = 'button'; b.setAttribute('aria-label', `${r.name}: all of it, ${aed(r.holds)}`); b.onclick = () => { i.value = r.holds.toFixed(2); i.dispatchEvent(new Event('input', { bubbles: true })); }; w.append(b); }
    i.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const all = [...ul.querySelectorAll('.cx-row:not([hidden]) input')]; (all[all.indexOf(i) + 1] || all[0]).focus(); });
    li.append(w); ul.append(li); boxes.set(r.person_id, { r, i, li });
  };
  list.forEach(add); find.closest('.depfield').hidden = list.length < 8;
  find.addEventListener('input', (e) => { e.stopPropagation(); const s = find.value.trim().toLowerCase(); let n = 0; for (const { r, li } of boxes.values()) { li.hidden = Boolean(s) && !String(r.name || '').toLowerCase().includes(s); if (!li.hidden) n += 1; } nobody.hidden = n > 0 || !s; });
  /* Three letters of the name, Enter, and the cursor is in that driver's amount
     (OPS, 2026-12-30): the box found the row, and the hand went to the mouse. */
  find.enterKeyHint = 'next'; find.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const i = find.value.trim() && ul.querySelector('.cx-row:not([hidden]) input'); if (i) { i.focus(); i.select(); } });
  if (!list.length) nobody.textContent = 'Nobody holds cash of the last 30 days. Add the driver below.', nobody.hidden = false;

  /* A driver whose cash is older than 30 days, or not known, still hands in. */
  const w = field(f, 'Somebody who is not on the list', { key: 'add' }); const s = el('select', 'depinput'); s.innerHTML = '<option value="">Choose a driver to add</option>'; w.bind(s);
  peopleList().then((l) => { if (!s.isConnected) return; if (!l.length) { s.innerHTML = '<option value="">The list of drivers could not be read</option>'; return; } s.innerHTML += l.map((x) => `<option value="${esc(x.person_id)}">${esc(x.name)}</option>`).join(''); });
  s.onchange = (e) => { e.stopPropagation(); const id = Number(s.value); if (!id) return; if (!boxes.has(id)) add({ person_id: id, name: s.selectedOptions[0].textContent, holds: 0, handed_in: 0 }); find.value = ''; find.dispatchEvent(new Event('input')); s.value = ''; boxes.get(id).i.focus(); };

  const sum = el('p', 'cx-sum g-wide'); sum.setAttribute('role', 'status'); sum.dataset.fx = 'keep'; f.append(sum);
  const typed = () => [...boxes.values()].filter((b) => b.i.value.trim());
  const add2 = () => { const t = typed(); const bad = t.filter((b) => !(cents(b.i.value) > 0)); for (const b of boxes.values()) b.i.toggleAttribute('aria-invalid', bad.includes(b)); const all = t.reduce((a, b) => a + (cents(b.i.value) || 0), 0) / 100; sum.innerHTML = t.length ? `<b>${esc(aed(all))}</b> from ${esc(countOf(t.length, 'driver'))}${bad.length ? `. ${esc(bad.map((b) => b.r.name).join(', '))}: that is not an amount` : ''}` : 'No amount is typed yet.'; return { t, bad }; };
  ul.addEventListener('input', add2); add2();
  const pic = proofField(f, { label: 'One picture of the signed sheet', hint: 'It is kept with every hand-in on the list. A photo or a screenshot, not a PDF.' }); pic.why.closest('.depfield').remove(); const say = input(f, 'Note, if there is one', { key: 'note' }); whoField(f);
  checkLine(f, { check: 'Check the list', save: (o) => `Save ${countOf(o.count, 'hand-in')}, ${aed(o.total)}`,
    missing: () => { const { t, bad } = add2(); return [t.length ? null : 'Type an amount beside at least one driver.', bad.length ? `Correct the amount of ${bad.map((b) => b.r.name).join(', ')}.` : null, pic.pick.files?.length ? null : 'Add the picture of the signed sheet.'].filter(Boolean); },
    ask: async (more) => { const x = await pic.send(); if (x.error) return { ok: false, error: x.error }; return sendCost('/api/cash/day', { ...more, day: d.day, receipt_sha: x.receipt_sha, note: say.value.trim(), rows: typed().map((b) => ({ person_id: b.r.person_id, amount: b.i.value.trim() })), sure: [...sure] }); },
    show: (box, o) => {
      const go = box.nextElementSibling.querySelectorAll('.btn.primary')[1];
      if (o.doubts.length) {
        box.append(heading(o.doubts.length === 1 ? 'One row needs a second look' : `${o.doubts.length} rows need a second look`)); const u = el('ul', 'cx-doubts'); u.dataset.fx = 'keep'; box.append(u);
        const open = () => { go.disabled = o.doubts.some((x) => !sure.has(x.person_id)); };
        for (const x of o.doubts) {
          const li = el('li'); const l = el('label', 'hi-tick'); const c = el('input'); c.type = 'checkbox'; c.checked = sure.has(x.person_id); l.append(c, el('span', null, `${esc(aed(x.amount))} is right`)); li.append(mustRead(`<b>${esc(x.name)}</b>: ${esc(plainDays(x.why))}`, 'cx-why'), l); u.append(li);
          /* A tick answers the question; it does not change what was checked. */
          c.addEventListener('input', (e) => e.stopPropagation()); c.addEventListener('change', (e) => { e.stopPropagation(); if (c.checked) sure.add(x.person_id); else sure.delete(x.person_id); open(); });
        }
        box.append(mustRead('Tick each row that is right, or change its amount. Then the list can be saved.')); open();
      } else box.append(heading('Checked for you'), checksList([{ ok: true, text: 'No driver is on the list twice, and nobody hands in more than the cash we know of.' }]));
      box.append(mustRead(esc(plainDays(o.sentence))));
    },
    done: redraw });
}
