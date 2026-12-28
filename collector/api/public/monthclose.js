/* FINANCE › MONTH CLOSE — what still has to be done before the month is final.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 9; mockup new-month-close. The checklist is worked
   out by the server from the records themselves (api/month_close.js), so
   nobody ticks a box here: a check is met when its subject is complete. One
   person says the month is ready, another closes it. The lock itself is Stage
   3's (api/period_lock.js) and stays the only one.

   WHAT IT KEEPS. Closing keeps the Income Statement, the checks and the
   suppliers' balances as they stood. A platform can still correct its own
   figures afterwards, and the product goes on showing today's figure
   everywhere, one figure and not two; this page shows the kept one, today's
   beside it, and every line that has moved.

   WHERE THIS LEAVES THE MOCKUP. "Close with named exceptions" there covers any
   check. A missing COST cannot be left open here: Operating Profit is made of
   it, and a profit without the rent is not one. It is recorded, or set aside
   with a reason on What is missing. The other checks can be left, each for a
   named person, and the closed month prints them. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, plural, verdict, glance, glanceBand, pageFoot, pill, statement } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { T } from './terms.js';
import { whoField, input } from './garage_ui.js';
import { read, aed, asked, sendCost, mustRead, whoName, plainDays, heading, reasonForm, mayRecordCost, mayApprove } from './cost_ui.js';
import { nothingDue } from './nothingdue.js';
import { nameForm, monthPick, redrawer, acts, onAct, linkBtn, small, asMonth } from './company_ui.js';

const STATE = { done: ['done', 'good'], left: ['left open, with a reason', 'warn'], open: ['not done', 'warn'] };
const EVENT = { closed: 'Closed', reopened: 'Reopened', asked: 'Asked for it to be closed', refused: 'Turned the closing down', withdrawn: 'Took the request back' };
const stamp = (s) => `${dayStr(String(s).slice(0, 10))}${String(s).length > 10 ? ` at ${String(s).slice(11, 16)}` : ''}`;
/* A check left open with a reason is not a check that is met. */
const readyLine = (d) => (d.left_open ? `${d.met} of ${d.of} checks are met and ${d.left_open} ${plural(d.left_open, 'is', 'are')} left open with a reason.` : 'Every check is met.');
/** The page's first sentence. */
export function closeLine(d) {
  const open = d.checks.filter((c) => c.state === 'open').length;
  if (d.closed && !d.frozen) return `${d.month_name} is closed. No figures were kept when it closed, so what has moved since cannot be said.`;
  if (d.closed) return `${d.month_name} is closed. ${d.changes.length ? `${countOf(d.changes.length, 'line')} of it ${plural(d.changes.length, 'has', 'have')} moved since.` : 'Nothing in it has moved since.'}`;
  if (!d.finished) return `${d.month_name} is not over yet. ${d.met} of ${d.of} checks are met so far.`;
  if (open) return `${d.met} of ${d.of} checks are met. ${d.month_name} can close when the last ${open === 1 ? 'one is' : `${open} are`}.`;
  return d.ask ? `${d.month_name} is ready, and ${whoName(d.ask.asked_by)} asked for it to be closed. Another person closes it.` : `${readyLine(d)} ${d.month_name} can be closed.`;
}
const lineKind = { total: 'total', sub: 'sub', line: 'line' };

/* THE FILES THAT LEAVE THE COMPANY (docs/MASTER-PLAN.md Stage 10). One file for
   the accountant and the same one with a VAT list for the tax adviser. Before a
   person sends it he sees what is not complete in it, and that each sheet's
   total is its page's: both come from the function that makes the file
   (api/monthly_pack.js). It is read after the page, because it asks every page
   for its total. */
function packsPanel(root, d) {
  const p = panel(`Files for the accountant and the tax adviser, ${d.month_name}`, 'The app sends them to nobody: save the file and send it yourself.', 'close-packs'); root.append(p.panel);
  p.body.append(mustRead(`<a class="btn g-act" href="/api/export/accountant.xlsx?month=${esc(d.month)}" download>The accountant\u2019s file (Excel)</a> <a class="btn g-act" href="/api/export/accountant.xlsx?month=${esc(d.month)}&for=tax" download>The tax adviser\u2019s file (Excel)</a>`));
  p.body.append(mustRead('Both hold the same sheets, so they cannot give two figures. The tax adviser\u2019s has one more: the VAT on the month\u2019s bills and hotel invoices, as a list and not a VAT return. Drivers\u2019 names and what each one was paid are in neither.'));
  const host = el('div'); p.body.append(host); loading(host);
  read(`/api/costs/month/packs?month=${encodeURIComponent(d.month)}`).then((k) => drawPacks(host, k)).catch((e) => { host.innerHTML = ''; if (e?.name === 'WithheldError') return; host.append(note(`What is in the files could not be read: ${e.message}`, 'err')); });
}
const go = (s) => href(s.href, s.param ? s.param.slice(0, 7) : null, null, s.ask || null);
export function drawPacks(host, k) {
  host.innerHTML = '';
  /* Good news is a line of text and not a note: on a wide screen a calm note is
     folded behind "1 note", and then nothing said that the totals agree. */
  host.append(k.apart.length ? note(`The totals do not agree: ${k.apart.join(', ')}. Do not send the file before somebody has looked at it.`, 'err') : mustRead('Every total below that its page also gives is the same there, and the costs add up to the Income Statement.'));
  host.append(el('h4', 'c-h', 'What is not complete in them')); const ul = el('ul', 'c-checks');
  ul.innerHTML = k.open.map((o) => { const [v, q] = String(o.href || '').split('?'); const [view, ...rest] = v.split('/'); return `<li data-fx="keep"><b>${view && view !== 'month-close' ? `<a class="lnk" href="${esc(href(view, rest.join('/') || null, null, q ? Object.fromEntries(new URLSearchParams(q)) : null))}">${esc(o.what)}</a>` : esc(o.what)}</b>: ${esc(plainDays(o.says))}</li>`; }).join('');
  host.append(k.open.length ? ul : note('Nothing is known to be missing.', 'ok'));
  host.append(el('h4', 'c-h', 'Every sheet and its page'));
  const say = (s) => [s.total == null ? s.absent || '' : '', s.on_page != null && s.total != null && Math.abs(s.on_page - s.total) >= 0.005 ? `The page shows today: ${aed(s.on_page)}` : '', s.note].filter(Boolean).map((x) => x.replace(/\.$/, '')).join('. ');
  host.append(tableFrom(k.sheets, [
    { label: 'Sheet', key: 'name', render: (s) => `<b>${esc(s.name)}</b>${s.only === 'tax' ? '<br>only in the tax adviser\u2019s' : ''}` },
    { label: 'What its total is', key: 'what', render: (s) => esc(plainDays(s.what)) },
    { label: 'Total', key: 'total', num: true, render: (s) => (s.count != null && s.rows ? `<b>${esc(`${s.count} of ${s.of}`)}</b>` : s.total == null ? '\u2014' : `<b>${esc(aed(s.total))}</b>`) },
    { label: 'Its page', key: 'page', render: (s) => (s.page ? `<a class="lnk" href="${esc(go(s))}">${esc(s.page)}</a>` : 'on no page') },
    { label: 'The same as its page', key: 'apart', render: (s) => (s.apart == null ? '\u2014' : s.apart === 0 ? pill('the same', 'good') : pill(`${aed(Math.abs(s.apart))} apart`, 'warn')) },
    { label: 'To know', key: 'note', render: (s) => esc(plainDays(say(s))) || '\u2014' },
  ], { cards: true, cardLead: 'name' }));
}

export async function renderMonthClose(root, param = null) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); const m0 = asMonth(param) || asMonth(asked().get('month')); let d;
  try { d = await read(`/api/costs/month${m0 ? `?month=${m0}` : ''}`); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The month could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return; const redraw = redrawer(root, (r) => renderMonthClose(r, d.month)); const L = (k) => d.statement.find((l) => l.key === k); const op = L('operating_profit'); const open = d.checks.filter((c) => c.state === 'open');
  verdict(vHost, { claim: closeLine(d) }); tilesHost.innerHTML = '';
  glance(tilesHost, [
    { key: 'mc-met', label: 'Checks met', value: `${d.met} of ${d.of}`, sub: d.closed ? (d.frozen ? `when it closed${d.left_open ? `; ${d.left_open} left open with a reason` : ''}` : 'today: nothing was kept when it closed') : open.length ? `Not done yet: ${open[0].short || open[0].label}${open.length > 1 ? `, and ${open.length - 1} more` : ''}` : d.left_open ? `${d.left_open} left open with a reason` : 'nothing stands in the way' },
    { key: 'mc-op', label: T.OPERATING_PROFIT, value: op?.value == null ? null : `${op.estimate ? 'estimate ' : ''}${aed(op.value)}`, na: op?.value == null ? op?.why || 'a part of it is missing' : null, sub: op?.estimate ? op.why : d.frozen ? 'as it stood when the month closed' : null },
    { key: 'mc-ask', label: 'Two people', value: d.closed ? whoName(d.closed.by) : d.ask ? whoName(d.ask.asked_by) : null, na: d.closed || d.ask ? null : 'nobody has asked for it to be closed', sub: d.closed ? `closed it${d.closed.asked_by ? `; ${whoName(d.closed.asked_by)} asked` : ''}` : d.ask ? 'asked; somebody else closes it' : null },
    d.closed ? { key: 'mc-move', label: 'Moved since it closed', value: d.frozen ? d.changes.length : null, na: d.frozen ? null : 'no figures were kept when it closed', sub: !d.frozen ? null : d.changes.length ? 'lines, listed below' : 'every line is the same today' } : null,
  ]);

  const p1 = panel(`The checks for ${d.month_name}`, d.closed ? (d.frozen ? 'As they stood on the day it closed.' : 'As they are today: none were kept on the day it closed.') : 'Each one is read from the records. Nobody ticks a box.', 'close-checks'); root.append(p1.panel);
  monthPick(p1.body, d.months.map((m) => ({ code: m.month, label: `${m.name}${m.closed ? ', closed' : ''}` })), d.month, (m) => href('month-close', m.slice(0, 7)));
  const t = tableFrom(d.checks, [
    { label: 'Check', key: 'label', render: (c) => `<b>${esc(c.label)}</b>${small(esc(plainDays(c.says)))}${c.left ? small(`<b>Left for ${esc(c.left.who)}</b>: ${esc(c.left.why)} (${esc(whoName(c.left.set_by))}, ${esc(dayStr(c.left.set_on))})`) : ''}` },
    { label: 'State', key: 'state', render: (c) => pill(...STATE[c.state]) }, { label: 'Whose job', key: 'whose', render: (c) => esc(c.whose) },
    { label: 'Action', render: (c) => { if (d.closed) return '<span class="g-none">the month is closed</span>'; const [view, q] = String(c.href || '').split('?'); const [v, ...rest] = view.split('/'); const go = c.state === 'open' && v ? linkBtn(href(v, rest.join('/') || null, null, q ? Object.fromEntries(new URLSearchParams(q)) : null), 'Open it', true) : '';
      return acts(c.key, [c.state === 'open' && c.may_leave && mayApprove() ? ['leave', 'Leave it open'] : null, c.state === 'left' && mayApprove() ? ['unleave', 'Ask for it again'] : null], 'nothing to do', go); } },
  ], { cards: true, cardLead: 'label' });
  p1.body.append(onAct(t, d.checks, (c) => c.key, (what, c, host, cancel) => {
    let who; const R = reasonForm(host, what === 'leave' ? { title: `Close ${d.month_name} without: ${c.label}`, label: 'Why it can close without it', hint: 'The closed month prints the name and the reason, and the accountant\u2019s file too.', save: 'Leave it open', done: redraw, cancel, send: (x) => sendCost('/api/costs/month/leave', { ...x, month: d.month, check: c.key, who: who.value.trim() }) }
      : { title: `Ask for “${c.label}” again`, save: 'Ask for it again', done: redraw, cancel, send: (x) => sendCost('/api/costs/month/leave', { ...x, undo: c.left.id }) });
    if (what === 'leave') who = input(R.who, 'Who still does it', { key: 'left-who' }); whoField(R.who);
  }));
  for (const n of d.not_checked) p1.body.append(mustRead(`<b>${esc(n.label)}</b>, ${esc(n.whose)}: ${esc(n.says)}`));
  if (d.set_aside.length) p1.body.append(mustRead(`${esc(countOf(d.set_aside.length, 'cost'))} ${plural(d.set_aside.length, 'is', 'are')} set aside with a reason: <a class="lnk" href="${esc(href('missing', null, null, { month: d.month }))}">read the reasons</a>.`));

  if (!d.closed) { const due = el('div'); root.append(due); nothingDue(due, d.month, redraw); }

  const p2 = panel(d.closed ? `${d.month_name} is closed` : `Close ${d.month_name}`, null, 'close-do'); root.append(p2.panel);
  p2.body.append(note(plainDays(d.closed ? `${whoName(d.closed.by)} closed it on ${stamp(d.closed.at)}${d.closed.asked_by ? `, after ${whoName(d.closed.asked_by)} asked for it` : ''}.` : d.close_why), d.closed || d.can_ask || d.can_close ? 'ok' : 'warn'));
  const ul = el('ul', 'c-checks'); ul.innerHTML = ['No cost, hand-in, pay, supplier payment, hotel payment or garage line with a date in that month can be added or changed.', 'The Income Statement and every supplier\u2019s balance are kept as they stand that minute.', 'A bill that comes late goes into the next open month, marked as late. A garage invoice dated in the closed month is different: its lines need the month reopened.', 'Reopening needs a reason, and the reason stays on this page.'].map((x) => `<li data-fx="keep">${esc(x)}</li>`).join(''); p2.body.append(heading(d.closed ? 'What that means' : 'When it closes'), ul);
  const u = el('div', 'g-under'); const shut = () => { u.innerHTML = ''; }; const row = el('div', 'depactions'); const button = (label, first, draw) => { const b = el('button', `btn${first ? ' primary' : ''}`, esc(label)); b.type = 'button'; b.onclick = () => { shut(); draw(); u.querySelector('button,input')?.focus({ preventScroll: true }); }; row.append(b); };
  if (d.can_ask && mayRecordCost()) button(`${d.month_name} is ready to close`, true, () => nameForm(u, { title: `${readyLine(d)} Ask for ${d.month_name} to be closed?`, save: 'Yes, ask for it', done: redraw, cancel: shut, send: (x) => sendCost('/api/costs/month/ask', { ...x, month: d.month }) }));
  if (d.can_close && canDo('period.close')) button(`Close ${d.month_name}`, true, () => nameForm(u, { title: `Close ${d.month_name}? ${whoName(d.ask.asked_by)} asked for it, so it must be somebody else who closes it.`, save: 'Yes, close it', done: redraw, cancel: shut, send: (x) => sendCost('/api/costs/month/close', { ...x, month: d.month }) }));
  if (d.ask && !d.closed && (canDo('period.close') || mayRecordCost())) button('Not yet', false, () => { const R = reasonForm(u, { title: `${d.month_name} stays open`, save: 'Keep it open', done: redraw, cancel: shut, send: (x) => sendCost('/api/costs/month/ask', { ...x, month: d.month, end: true }) }); whoField(R.who); });
  if (d.closed && canDo('period.reopen')) button(`Reopen ${d.month_name}`, false, () => { const R = reasonForm(u, { title: `Reopen ${d.month_name}`, hint: 'The figures kept at the close stay. A new set is kept when it closes again.', save: 'Reopen it', done: redraw, cancel: shut, send: (x) => sendCost('/api/costs/month/reopen', { ...x, month: d.month }) }); whoField(R.who); });
  if (row.childElementCount) p2.body.append(row, u);

  const p3 = panel(d.frozen ? `${d.month_name} as it was closed` : `${d.month_name} as it stands now`, d.frozen ? 'The figures kept on the day it closed.' : d.closed ? 'As the figures are today: none were kept on the day it closed.' : 'It can still change. A line that is not all in has its reason.', 'close-statement'); root.append(p3.panel);
  p3.body.append(statement(d.statement.map((l) => ({ label: l.label, value: l.value == null ? null : `${l.estimate ? 'estimate ' : ''}${l.at_most ? 'at most ' : l.key === 'car_sales' && l.incomplete ? 'so far ' : l.incomplete || l.at_least ? 'at least ' : ''}${aed(l.value)}`, na: l.value == null ? l.why || 'not measured' : null, note: l.value == null ? '' : l.why || '', kind: lineKind[l.kind] || 'line' }))));
  packsPanel(root, d);

  if (d.closed) {
    const p4 = panel('What has moved since it closed', 'A platform can correct its own figures after a month is closed. Every other page shows today\u2019s figure.', 'close-changes'); root.append(p4.panel);
    if (!d.frozen) p4.body.append(note('No figures were kept when this month closed, so what has moved since cannot be said.', 'warn'));
    else if (!d.changes.length) p4.body.append(note('Nothing. Every line is the same today.', 'ok'));
    else p4.body.append(tableFrom(d.changes, [{ label: 'Line', key: 'label', render: (c) => `<b>${esc(c.label)}</b>` }, { label: 'When it closed', key: 'was', num: true, render: (c) => esc(aed(c.was)) }, { label: 'Today', key: 'now', num: true, render: (c) => esc(aed(c.now)) }, { label: 'Difference', key: 'by', num: true, render: (c) => (c.by == null ? '\u2014' : `<b>${esc(aed(c.by))}</b>`) }], { cards: true, cardLead: 'label' }));
    if (d.late.bills) p4.body.append(mustRead(esc(`${countOf(d.late.bills, 'late bill')} for ${d.month_name}, ${aed(d.late.amount)}, ${plural(d.late.bills, 'is', 'are')} counted in a later month.`)));
    if (d.bank_later) p4.body.append(mustRead(esc(`${countOf(d.bank_later, 'bank line')} ${plural(d.bank_later, 'was', 'were')} matched after it closed. That changes no figure.`)));
  }
  const p5 = panel('What was done, newest first', null, 'close-history'); root.append(p5.panel);
  if (!d.history.length) p5.body.append(note('Nobody has asked for this month to be closed yet.'));
  else { const h = el('ul', 'c-checks'); h.innerHTML = d.history.map((x) => `<li data-fx="keep"><b>${esc(EVENT[x.action] || x.action)}</b>: ${esc(whoName(x.by))}, ${esc(stamp(x.at))}${x.why ? `. ${esc(x.why)}` : ''}</li>`).join(''); p5.body.append(h); }
  pageFoot({ basis: 'The checks are worked out from the records each time the page is opened. A cost that is missing keeps the month open, and so does a payment that waits for a second person. Any other check can be left to a named person.', colophon: [d.month_name, `${d.met} of ${d.of} checks met`, 'Dubai time'] }, root);
}
