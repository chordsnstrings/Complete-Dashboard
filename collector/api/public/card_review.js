/* CARD PAYMENTS WITH NO DRIVER: two lists, for whoever can say whose they are.
   ─────────────────────────────────────────────────────────────────────────
   Measured on a practice copy, 2026-12-28 (docs/RUN-PLAN.md, finding M3): a
   cash clerk and HR could not tell the rows of Emirates IDs on nobody apart, and
   the payments of a machine that names nobody had no action at all. A payment on
   nobody leaves a driver holding cash the card has already paid.

     idList       an Emirates ID the sheet names and we cannot place: its last
                  four digits tell the rows apart, and a person says whose it is;
     machineList  a machine whose payments name nobody: "this machine was with
                  … from day to day" is kept here, beside the Google Sheet, and
                  the payments of those days with no name follow it at once
                  (src/card_holder.js). A name in the sheet always wins.

   Drawn on Cash hand-in (card_panel.js) for the cash desk and Finance and on
   Same person (sameperson.js) for HR, who hold no cash: amounts are the cash
   desk's, so for HR that column says that they are not shown. */
import { el, esc, note, tableFrom, dayStr, countOf } from './ui.js';
import { api } from './data.js';
import { post, canDo } from './access.js';
import { whoField, input, recorder, today } from './garage_ui.js';
import { aed, sendCost, checkLine, checksList, mustRead, plainDays, personField, reasonForm, whoName } from './cost_ui.js';
import { onAct, acts, small } from './company_ui.js';

export const mayPlaceCards = () => canDo('cash.record') || canDo('identity.decide');
const days = (a, b) => (a && b && a !== b ? `${dayStr(a)} to ${dayStr(b)}` : a || b ? dayStr(a || b) : '');
const amount = (v) => (v == null ? '<span class="g-none">not shown to your role</span>' : esc(aed(v)));
const head = (t) => el('h4', 'subhead', esc(t));
const said = (host, words, undo = null) => { const n = note(words, 'ok'); n.dataset.fx = 'keep'; if (undo) { const b = el('button', 'btn btn-sm', 'Undo'); b.type = 'button'; b.onclick = () => undo(b); n.append(' ', b); } host.prepend(n); n.scrollIntoView({ block: 'center' }); };
/* What a list could not be read for, in the reader's own words. */
const failed = (host, e, what) => host.append(note(e?.name === 'WithheldError' || e?.status === 403 ? `${what} is for the cash desk, Finance and HR.` : `${what} could not be read: ${e.message}`, e?.name === 'WithheldError' || e?.status === 403 ? 'info' : 'err'));

export async function idList(host) {
  let r; try { r = await api('/api/card/review', { cache: 'no-store' }); } catch (e) { host.innerHTML = ''; failed(host, e, 'The list of Emirates IDs on no driver'); return; }
  if (!host.isConnected) return; host.innerHTML = ''; if (!(r.rows || []).length) { host.append(note('Every Emirates ID on the card payments has a driver.', 'ok')); return; }
  host.append(head(`${countOf(r.rows.length, 'Emirates ID')} on no driver`));
  const digits = (x) => (x.last4 ? `ends in ${x.last4}` : 'its last digits are not shown to your role');
  const draw = (act, x, h, cancel) => {
    const f = el('div', 'depform g-form'); h.append(f); f.append(el('p', 'g-formhead', esc(`Emirates ID that ${digits(x)}: ${countOf(x.payments, 'card payment')}, ${days(x.first_day, x.last_day)}`)));
    const s = personField(f, 'Whose is it', { key: 'person_id' }); s.fill(); const says = el('div', 'depverdict'); says.setAttribute('role', 'status'); const row = el('div', 'depactions'); const b = el('button', 'btn primary', 'It is this driver\u2019s'); b.type = 'button'; const c = el('button', 'btn', 'Cancel'); c.type = 'button'; c.onclick = cancel; row.append(b, c);
    f.append(mustRead('All its card payments go to this driver, and the cash this driver holds falls by them.'), says, row);
    b.onclick = async () => {
      says.innerHTML = ''; if (!s.value) { says.append(note('Choose the driver.', 'warn')); return; } b.disabled = true; const name = s.selectedOptions[0].textContent;
      try { await post('/api/card/link', { ref: x.ref, decision: 'link', person_id: Number(s.value) }); } catch (e) { if (!f.isConnected) return; b.disabled = false; says.append(note(e.message, 'err')); return; }
      await idList(host); said(host, `The Emirates ID that ${digits(x)} is ${name}\u2019s now.`, async (u) => { u.disabled = true; try { await post('/api/card/link', { ref: x.ref, decision: 'unlink' }); await idList(host); said(host, 'Undone. It is on no driver again.'); } catch (e) { u.disabled = false; said(host, e.message); } });
    };
  };
  host.append(onAct(tableFrom(r.rows, [
    { label: 'Emirates ID', key: 'last4', render: (x) => `<b class="g-nw">${esc(x.emirates_id || digits(x))}</b>` },
    { label: 'Card payments', key: 'payments', num: true }, { label: 'Amount', key: 'net', num: true, render: (x) => amount(x.net) },
    { label: 'Days', key: 'last_day', render: (x) => esc(days(x.first_day, x.last_day)) }, { label: 'Machine', key: 'terminals', render: (x) => esc((x.terminals || []).join(', ')) }, { label: 'Why', key: 'why', render: (x) => esc(x.why) },
    { label: 'Action', render: (x) => acts(x.ref, [mayPlaceCards() && ['link', 'Say whose it is', true]], 'your role reads this list') },
  ], { cards: true, cardLead: 'last4', sortable: true, sortId: 'card-ids' }), r.rows, (x) => x.ref, draw));
}

export async function machineList(host) {
  let d; try { d = await api('/api/card/machines', { cache: 'no-store' }); } catch (e) { host.innerHTML = ''; failed(host, e, 'The list of card machines'); return; }
  if (!host.isConnected) return; host.innerHTML = ''; if (!d.machines.length) { host.append(note('Every card payment names its driver in the sheet.', 'ok')); return; }
  host.append(head(d.open ? `${countOf(d.open, 'card payment')} on ${countOf(d.with_open, 'machine')} ${d.open === 1 ? 'names' : 'name'} nobody` : 'Every card payment has a driver now'), mustRead('Say who had the machine and on which days. The payments of those days that name nobody go to that driver at once. A name in the sheet always wins.'));
  const redraw = async (o) => { await machineList(host); said(host, plainDays(o.sentence)); };
  const holdLine = (h) => esc(`${h.name || 'a driver'}, ${h.to_day ? days(h.from_day, h.to_day) : `from ${dayStr(h.from_day)}, and still`}`);
  const draw = (act, m, h, cancel) => {
    if (act !== 'with') { const x = m.holds.find((y) => `undo-${y.id}` === act); const R = reasonForm(h, { title: `Take back: machine ${m.terminal_id} was with ${x.name || 'a driver'}, ${x.to_day ? days(x.from_day, x.to_day) : `from ${dayStr(x.from_day)}`}`, hint: 'Its card payments that name nobody are on no driver again.', save: 'Take it back', done: redraw, cancel, send: (b) => sendCost('/api/card/machine', { ...b, undo: x.id }) }); whoField(R.who); return; }
    const f = el('div', 'depform g-form g-grid'); h.append(f); f.append(el('p', 'g-formhead g-wide', esc(`Who had machine ${m.terminal_id}`))); const s = personField(f, 'It was with', { key: 'person_id', wide: true }); s.fill();
    const from = input(f, 'From', { type: 'date', max: today(), value: m.first_day || '', key: 'from_day', hint: 'The first day the driver had it.' }); const to = input(f, 'To', { type: 'date', max: today(), value: m.last_day || '', key: 'to_day', hint: 'Leave it empty if the driver still has it.' }); const why = input(f, 'Note, if there is one', { key: 'note', wide: true }); whoField(f);
    checkLine(f, { check: 'See what it will do', save: 'Save it', cancel, missing: () => [s.value ? null : 'Choose the driver.', from.value ? null : 'Choose the first day.'].filter(Boolean), done: redraw,
      ask: (b) => sendCost('/api/card/machine', { ...b, terminal_id: m.terminal_id, person_id: Number(s.value), from_day: from.value, to_day: to.value || null, note: why.value.trim() }),
      show: (b, o) => b.append(checksList(o.checks), ...(o.net == null || !o.moves ? [] : [mustRead(esc(`${aed(o.net)} of card payments come off the cash this driver holds, where they paid cash fares.`))])) });
  };
  host.append(onAct(tableFrom(d.machines, [
    { label: 'Machine', key: 'terminal_id', render: (m) => `<b class="g-nw">${esc(m.terminal_id)}</b>` }, { label: 'Payments that name nobody', key: 'open', num: true, render: (m) => (m.open ? esc(String(m.open)) : '<span class="g-none">none</span>') }, { label: 'Amount', key: 'net', num: true, render: (m) => (m.open || m.net == null ? amount(m.net) : '<span class="g-none">none</span>') },
    { label: 'Days', key: 'last_day', render: (m) => (m.last_day ? esc(days(m.first_day, m.last_day)) : '<span class="g-none">none</span>') },
    { label: 'Who had it', key: 'holds', render: (m) => `${m.holds.map((h) => `<div>${holdLine(h)} <span class="dim">${esc(`(${whoName(h.set_by)})`)}</span></div>`).join('') || '<span class="g-none">nobody wrote it down</span>'}${says(m)}${m.sheet.length ? small(`The sheet names ${esc(m.sheet.map((x) => `${x.name}, ${days(x.first_day, x.last_day)}`).join('; '))}`) : ''}` },
    { label: 'Action', render: (m) => acts(m.terminal_id, mayPlaceCards() ? [['with', 'Say who had it', m.open > 0], ...m.holds.map((h) => [`undo-${h.id}`, m.holds.length > 1 ? `Take back ${h.name || 'one'}` : 'Take it back'])] : [], 'your role reads this list') },
  ], { cards: true, cardLead: 'terminal_id', sortable: true, sortId: 'card-machines', defaultSort: { key: 'open', dir: 'desc' } }), d.machines, (m) => m.terminal_id, draw));
}
/* The sheet's own words where it wrote some instead of a number. */
const OWN = new Set(['unreadable Emirates ID', 'no driver named']);
const says = (m) => { const l = (m.labels || []).filter((x) => !OWN.has(x)); return l.length ? small(`The sheet says ${esc(l.map((x) => `\u201c${x}\u201d`).join(', '))}`) : ''; };
/** Both lists, one under the other. */
export async function cardReview(host) { host.innerHTML = ''; const a = el('div'); const b = el('div'); host.append(a, b); await Promise.all([idList(a), machineList(b)]); }
