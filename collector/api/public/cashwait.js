/* WHAT WAITS FOR A SECOND PERSON AT THE CASH DESK (api/cashbox_routes.js).
   An advance, or money paid out to a driver, above the cost book's limit is on
   no account until another person says yes (docs/RUN-PLAN.md: a cash advance of
   AED 50,000 was saved by one person alone). One panel, on Advance or repayment:
   the second person approves or turns down, the one who typed it takes it back.
   Until then nothing on the driver's account changes. */
import { el, esc, panel, note, tableFrom, countOf, dayStr } from './ui.js';
import { canDo } from './access.js';
import { whoField } from './garage_ui.js';
import { defaultRecorder } from './deposit_core.js';
import { read, aed, whoName, sendCost, reasonForm, mayApprove, plainDays } from './cost_ui.js';
import { nameForm, onAct, acts, small } from './company_ui.js';
import { driverLink } from './money_parts.js';

export const mayCash = () => canDo('cash.record');
const WAY = { cash: 'in cash', bank: 'by bank transfer', cash_in_hand: 'kept from the cash held' };
/** The three buttons of a row that waits, for an advance (`ask`) and for cash
    paid out of the box (`move`) alike. */
export const waitActs = (id, by) => { const me = defaultRecorder(); const mine = me && String(by || '').toLowerCase() === String(me).toLowerCase();
  return acts(id, [mayApprove() && !mine && ['approve', 'Approve', true], mayApprove() && !mine && ['refuse', 'Turn down'], mayCash() && (mine || !me) && ['withdraw', 'Take back']], 'waits for a second person'); };
export function waitForm(what, act, r, host, cancel, done) {
  if (act === 'approve') { nameForm(host, { title: r.approve, save: 'Approve', done, cancel, send: (x) => sendCost('/api/cash/answer', { ...x, what, id: r.id, answer: 'approve' }) }); return; }
  const down = act === 'refuse'; const R = reasonForm(host, { title: down ? r.refuse : r.back, save: down ? 'Turn it down' : 'Take it back', done, cancel, send: (x) => (down ? sendCost('/api/cash/answer', { ...x, what, id: r.id, answer: 'refuse' }) : sendCost('/api/cash/withdraw', { ...x, what, id: r.id })) }); whoField(R.who);
}

const STATE = { approved: 'approved by', refused: 'turned down by', taken_back: 'taken back by' };
/** Draws the panel into `host`; empty when nothing waits and nothing was answered lately. */
export async function waitingPanel(host, { done, only = null } = {}) {
  let d; try { d = await read('/api/cash/waiting'); } catch (e) { if (e?.name === 'WithheldError') { host.innerHTML = ''; return null; } d = { failed: e.message }; }
  if (!host.isConnected) return null; host.innerHTML = ''; const mine = (l) => (l || []).filter((a) => !only || only(a));
  const waiting = mine(d.waiting); const answered = mine(d.answered); if (!d.failed && !waiting.length && !answered.length) return d;
  const p = panel('Waiting for a second person', d.failed ? null : `Above ${aed(d.limit)} for one driver in one day a second person must say yes. Until then nothing is on the driver\u2019s account.`, 'cash-waiting'); host.append(p.panel);
  if (d.failed) { p.body.append(note(`What waits could not be read: ${d.failed}`, 'err')); return null; }
  if (!waiting.length) p.body.append(note('Nothing waits now.', 'ok'));
  else p.body.append(onAct(tableFrom(waiting, [
    { label: 'Driver', key: 'person_name', render: (a) => `<b>${driverLink(a.person_id, a.person_name)}</b>${small(esc(a.note || ''))}` },
    { label: 'Kind', key: 'label', render: (a) => `${esc(a.label)}${small(esc(WAY[a.settles_via] || ''))}` },
    { label: 'Amount', key: 'amount', num: true, render: (a) => `<b>${esc(aed(a.amount))}</b>` },
    { label: 'Day', key: 'on', render: (a) => `<span class="g-nw">${esc(dayStr(a.on))}</span>${small(esc(`typed by ${whoName(a.entered_by)}`))}` },
    { label: 'Picture', key: 'receipt_sha', render: (a) => (a.receipt_sha ? `<a class="lnk" href="/api/ledger/receipt/${esc(a.receipt_sha)}" target="_blank" rel="noopener">Open</a>` : '<span class="g-none">none</span>') },
    { label: 'Action', render: (a) => waitActs(a.id, a.entered_by) },
  ], { cards: true, cardLead: 'person_name' }), waiting, (a) => a.id, (act, a, h, cancel) => { const name = `${aed(a.amount)} to ${a.person_name || 'the driver'}`;
    waitForm('ask', act, { id: a.id, approve: `Approve ${name}, typed by ${whoName(a.entered_by)}. It goes on the driver\u2019s account now.`, refuse: `Turn down ${name}`, back: `Take back ${name}` }, h, cancel, done); }));
  if (answered.length) {
    const ul = el('ul', 'c-checks'); ul.dataset.fx = 'keep'; ul.innerHTML = answered.slice(0, 5).map((a) => `<li data-fx="keep">${esc(plainDays(`${a.label}, ${aed(a.amount)} to ${a.person_name || 'a driver'}: ${STATE[a.state]} ${whoName(a.approved_by || a.refused_by || a.entered_by)} on ${a.answered_on}${a.refused_why ? `. ${a.refused_why}` : ''}`))}</li>`).join('');
    p.body.append(el('p', 'c-head', esc(`Answered in the last 30 days${answered.length > 5 ? `, the newest 5 of ${countOf(answered.length, 'request')}` : ''}`)), ul);
  }
  return d;
}
