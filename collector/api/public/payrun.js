/* FINANCE › PAY RUN — a finished month's pay: worked out by the app, checked,
   approved by a second person, and compared with what was paid.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.7; mockup new-pay-run. The rules of it are the
   server's (api/pay_run_routes.js): approving writes ONE salary line a driver
   on his account, and lines for the tolls and deductions that come off, and it
   works every figure out again first, refusing if anything moved. A driver a
   limit stopped is in nobody's total until a named person decides.

   WHERE THIS LEAVES THE MOCKUP. The last step reads "Compared with what was
   paid": the bank statement is not read yet (Stage 9), so what a person records
   as paid is what is compared. And a driver who waits does not hold the others:
   the ready ones are approved, and he comes in the next run of the month.

   PAID ON WHAT IS KNOWN (RUN, finding M16). A trip without a fare or a day not
   on Uber's statement kept a driver out for good, and nobody in the company can
   clear either. One form pays everybody who waits for Uber alone, with a reason,
   and the person who said so cannot approve the run. What Uber files later is a
   line of its own in the next run, and "Paid on what was known" says for each
   driver what is still open, what comes next and what is settled.

   A TRIAL MONTH (a month before the first one the rules pay) is worked out and
   checked here and never approved: the server refuses it, so no button offers
   it and the first line says so. */
import { el, esc, panel, note, tableFrom, statement, glance, pageFoot, countOf, dayStr, fmt } from './ui.js';
import { href } from './data.js';
import { T } from './terms.js';
import { whoField, input, digits, today } from './garage_ui.js';
import { aed, whoName, cap1, sendCost, checkLine, reasonForm, mayApprove, mayRecordCost, mayCharge, mustRead, asked, plainDays } from './cost_ui.js';
import { openUnder } from './recordcost.js';
import { bankPanel } from './bankfile.js';
import { isMonth } from './company_ui.js';
import { again, askedMonth, begin, closedPage, dayOf, lead, monthPick, near, none, payLink, pct } from './pay_ui.js';

const STATE = { ready: 'Ready', waiting: 'Waits', stopped: 'Stopped by a limit', 'left out': 'Left out of this run', approved: 'Approved, not paid yet', paid: 'Paid', undone: 'Undone' };
const RUN = { waiting: 'Waits for a second person', approved: 'Approved, not all paid', paid: 'Paid', 'put aside': 'Put aside' };
const btn = (d, id, label, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${d}" data-id="${id}">${label}</button>`;

export async function renderPayRun(root, param = null) {
  /* The month in the address itself, as on Month close: the To do page links so. */
  const m = isMonth(param) ? `${param.slice(0, 7)}-01` : askedMonth(); const at = await begin(root, `/api/pay/run${m ? `?month=${m}` : ''}`, 'The pay run'); if (!at) return;
  const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'The pay run', shows: ['Every driver\u2019s pay for a finished month, what comes off it, and what to transfer', 'Who waits for something and who is stopped by a limit, with the reason', 'The approval by a second person, and what was paid'], still: `Until then, record what the drivers were paid on <a class="lnk" href="${href('monthly-totals')}">Payroll and Salik totals</a>.` }); return; }
  const redraw = again(() => renderPayRun(root, param), root);
  /* The run with something left to do: a second run of a month, approved and not
     paid, stood behind the first one, which was paid long ago. */
  const live = d.runs.filter((r) => r.state !== 'put aside'); const want = asked().get('run');
  const run = d.runs.find((r) => String(r.id) === want) || live.find((r) => r.state === 'waiting') || live.find((r) => r.state === 'approved') || live[0] || null;
  if (!run) {
    lead(vHost, { claim: d.over && d.trial ? `${d.month_name} is a trial month, and its pay has not been worked out.` : d.over ? `The pay run for ${d.month_name} has not been worked out.` : `${d.month_name} is not over, so there is no pay run yet.`, sub: `A pay run is the list of what each driver is paid for one month. ${d.trial && d.over ? `In a trial month it is worked out and checked, and nothing is paid from it. ${d.trial.split('. ').pop()}` : 'One person works it out and a second approves it.'}${d.typed.drivers ? ` ${countOf(d.typed.drivers, 'driver')} already ${d.typed.drivers === 1 ? 'has' : 'have'} a salary typed on Monthly payroll: ${aed(d.typed.amount)}. The run leaves them out.` : ''}` });
    tilesHost.remove(); monthPick(root, d, 'pay-run'); prepare(root, d, redraw); runs(root, d, null); foot(root, d); return;
  }
  const t = run.totals; const P = run.people; const by = (s) => P.filter((x) => x.state === s); const wait = by('waiting'); const stop = by('stopped'); const out = run.state === 'waiting' ? [] : [...by('left out'), ...by('undone')]; const inRun = P.filter((x) => ['ready', 'approved', 'paid'].includes(x.state));
  lead(vHost, { sub: d.trial && run.state === 'waiting' ? d.trial : null, claim: run.state === 'waiting' ? `${countOf(P.length, 'driver')}, ${near(t.transfer)} to transfer${d.trial ? ' if it were paid' : ''}. ${fmt(by('ready').length)} ${by('ready').length === 1 ? 'is' : 'are'} ready${wait.length ? `, ${fmt(wait.length)} ${wait.length === 1 ? 'is' : 'are'} waiting` : ''}${stop.length ? `, ${fmt(stop.length)} stopped by a limit` : ''}.`
    : run.state === 'approved' ? `Approved: ${countOf(inRun.length, 'driver')}, ${near(t.transfer)} to transfer. ${run.paid.drivers ? `${fmt(run.paid.drivers)} recorded as paid.` : 'Nobody is recorded as paid yet.'}`
      : run.state === 'paid' ? (!run.paid.drivers) ? `Approved for ${d.month_name}: nobody in it has anything to be paid.` : `${countOf(run.paid.drivers, 'driver')} paid ${near(run.paid.amount)} for ${d.month_name}. ${run.paid.differ ? `${countOf(run.paid.differ, 'payment')} ${run.paid.differ === 1 ? 'differs' : 'differ'} from the run.` : 'Every payment is what the run said.'}` : `This run was put aside: ${run.dropped_why}` });
  glance(tilesHost, [
    { key: 'run-out', label: 'To transfer', value: near(t.transfer), sub: t.given_back ? `${countOf(t.drivers, 'driver')}. ${near(t.given_back)} of it is given back` : countOf(t.drivers, 'driver') },
    { key: 'run-pay', label: T.DRIVER_PAY, value: near(t.pay), sub: `tips of ${near(t.tips)} in it` },
    { key: 'run-off', label: 'Comes off it', value: near(t.tolls + t.deductions + t.advance), sub: 'tolls, advances, fines and damage' },
    { key: 'run-wait', label: 'Not in the total', value: wait.length + stop.length + out.length, sub: wait.length + stop.length + out.length ? 'each with its reason below' : 'everybody is in' },
  ]);
  monthPick(root, d, 'pay-run');
  const s = panel('Where the run is', null, 'run-steps'); root.append(s.panel); s.body.append(steps(d, run, stop.length));
  /* One stopped by a limit holds the approval of everybody: the server refuses
     it. The panel said "They hold nobody else up" and the button was offered. */
  if (run.state === 'waiting') approve(s.body, d, run, d.trial || stop.length ? 0 : by('ready').length, redraw);
  if (run.state === 'waiting' && !d.trial && stop.length) { const n = note(`Decide the ${countOf(stop.length, 'driver')} stopped by a limit first: say how much comes off, or leave ${stop.length === 1 ? 'him' : 'them'} out. Then the ready ones can be approved.`); n.dataset.fx = 'keep'; s.body.append(n); }

  if (d.nothing_due) s.body.append(mustRead(`Nothing is due to ${esc(countOf(d.nothing_due, 'more driver'))} for ${esc(d.month_name)}, as somebody said on <a class="lnk" href="${esc(href('month-close', d.month.slice(0, 7)))}">Month close</a>. No run takes them.`));
  if (run.state === 'approved') payAll(s.body, run, redraw);
  /* Read on its own: it is closed longer than the run is (api/pay_gate.js). */
  const bank = el('div'); root.append(bank); if (run.approved_by && run.state !== 'put aside') bankPanel(bank, run, redraw);

  if (wait.length || stop.length) {
    const p = panel('Waiting or stopped', [stop.length ? 'Nobody can be approved until the stopped ones are decided.' : null, wait.length ? 'The ones who wait hold nobody up: they come in the next run of the month.' : null].filter(Boolean).join(' '), 'run-waiting'); root.append(p.panel);
    /* Everybody who waits for Uber alone, in one go. */
    const may = d.trial || run.state !== 'waiting' || !mayCharge() ? [] : wait.filter((x) => x.may_be_known);
    if (may.length > 1) opener(p.body, `Pay ${countOf(may.length, 'driver')} on what is known`, (f, back) => { f.className = ''; onKnown(f, d, may, redraw, back); }, false);
    const rows = [...stop, ...wait]; const tb = tableFrom(rows, [
      { label: 'Driver', key: 'name', render: (x) => payLink(x, d.month) },
      { label: 'Why', key: 'why', render: (x) => `<span data-fx="keep">${(x.state === 'stopped' ? x.breaches : x.waits).map((w) => esc(cap1(w.text))).join('<br>')}</span>` },
      { label: 'Whose job', key: 'whose', render: (x) => esc(x.state === 'stopped' ? 'A named person decides here' : x.waits.map((w) => w.whose).filter(Boolean).join('; ')) },
      { label: 'Pay', key: 'pay', num: true, render: (x) => (x.pay == null ? none('missing') : near(x.pay)) },
      { label: 'Action', render: (x) => (run.state !== 'waiting' || !mayCharge() ? none(run.state === 'waiting' ? 'needs another permission' : 'next run') : x.state === 'stopped' ? `<div class="g-acts">${btn('decide', x.id, 'Decide', true)}${btn('leave', x.id, 'Leave him out')}</div>` : x.may_be_known && !d.trial ? `<div class="g-acts">${btn('known', x.id, 'Pay on what is known', true)}</div>` : none('fix it, then work the run out again')) }], { cards: true, cardLead: 'name' });
    tb.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const x = P.find((y) => String(y.id) === b.dataset.id); openUnder(tb, b, (host, cancel) => (b.dataset.do === 'known' ? onKnown(host, d, [x], redraw, cancel) : b.dataset.do === 'decide' ? decide(host, x, redraw, cancel) : leave(host, x, redraw, cancel))); });
    p.body.append(tb);
    if (wait.some((x) => x.waits.some((w) => w.code === 'no_plan'))) p.body.append(mustRead(`Is nothing due to one of them this month? Say so on <a class="lnk" href="${esc(href('month-close', d.month.slice(0, 7)))}">Month close</a>: the run then leaves that driver out, and the month does not wait for them.`));
  }
  knownPanel(root, d);
  /* After the approval the ones left out stood among the drivers in the run with a
     pay the total did not hold, and the tile said "everybody is in". */
  if (out.length) {
    const p = panel('Not in this run', 'Each can be in the next run of the month, once his reason is gone.', 'run-out'); root.append(p.panel);
    p.body.append(tableFrom(out, [{ label: 'Driver', key: 'name', render: (x) => payLink(x, d.month) },
      { label: 'Why', key: 'why', render: (x) => `<span data-fx="keep">${x.state === 'undone' ? esc(x.undone) : [x.decided_why ? `Left out by ${whoName(x.decided_by)}: ${x.decided_why}` : null, ...x.breaches.map((w) => cap1(w.text)), ...x.waits.map((w) => cap1(w.text))].filter(Boolean).map(esc).join('<br>') || 'Left out of this run'}</span>` },
      { label: 'Pay worked out then', key: 'pay', num: true, render: (x) => (x.pay == null ? none('missing') : near(x.pay)) }], { cards: true, cardLead: 'name' }));
  }
  const f = panel('From pay to the bank', `${countOf(t.drivers, 'driver')} in the total.`, 'run-total'); root.append(f.panel);
  f.body.append(statement([{ label: 'Company plan, their shares', value: aed(t.company), note: countOf(t.company_drivers, 'driver') }, { label: 'Hotel plan, basic salaries', value: aed(t.hotel), note: countOf(t.hotel_drivers, 'driver') }, { label: 'Tips, paid out whole', value: aed(t.tips), note: 'The drivers\u2019 own' }, t.from_before ? { label: 'Left from an earlier month', value: aed(t.from_before), note: 'Paid then on what was known. Uber has filed the rest since' } : null, t.leave ? { label: 'Leave, by the rules', value: aed(t.leave), note: 'Paid days added for drivers on a share, days without pay taken off a salary' } : null, { label: T.DRIVER_PAY, value: aed(t.pay), kind: 'total', note: `The ${T.DRIVER_PAY} line of the Income Statement, once approved` },
    { label: 'Less tolls not refunded', value: aed(-t.tolls), note: 'Cost less refund, a driver at a time. It lowers the Salik the company bears' }, { label: 'Less advances paid back', value: aed(-t.advance), note: 'As each driver agreed' }, { label: 'Less fines, damage and other deductions', value: aed(-t.deductions), note: 'Only what a named person decided he pays' }, t.given_back ? { label: 'Plus taken before and undone since', value: aed(t.given_back), note: 'An earlier run took it for a deduction that was corrected or waived after' } : null, { label: 'To transfer', value: aed(t.transfer), kind: 'total' }]));
  const shares = [...new Set(inRun.filter((x) => x.pct != null).map((x) => x.pct))].sort((a, b) => a - b).map((k) => { const g = inRun.filter((x) => x.pct === k); return { k, n: g.length, base: g.reduce((a, x) => a + x.base, 0), share: g.reduce((a, x) => a + x.share, 0) }; });
  if (shares.length) { const p = panel('Company plan, by share', null, 'run-shares'); root.append(p.panel);
    p.body.append(tableFrom(shares, [{ label: 'Share', key: 'k', render: (x) => pct(x.k) }, { label: 'Drivers', key: 'n', num: true, render: (x) => fmt(x.n) }, { label: 'Their bases', key: 'base', num: true, render: (x) => near(x.base) }, { label: 'Their shares', key: 'share', num: true, render: (x) => near(x.share) }], { cards: true, cardLead: 'k', foot: { n: fmt(shares.reduce((a, x) => a + x.n, 0)), base: near(shares.reduce((a, x) => a + x.base, 0)), share: near(shares.reduce((a, x) => a + x.share, 0)) } }));
    const edge = inRun.filter((x) => x.near_step != null); if (edge.length) p.body.append(mustRead(`${esc(countOf(edge.length, 'driver'))} ${edge.length === 1 ? 'ends' : 'end'} close to a step, where one late charge or correction would change the share: ${edge.slice(0, 6).map((x) => payLink(x, d.month)).join(', ')}${edge.length > 6 ? ` and ${fmt(edge.length - 6)} more` : ''}. Check their trips and charging first.`, 'depnote')); }
  everybody(root, d, run, inRun, redraw);
  if (run.state !== 'waiting' && out.length && !live.some((r) => r.state === 'waiting')) prepare(root, d, redraw);
  runs(root, d, run); foot(root, d, run);
}
const foot = (root, d, run) => pageFoot({ basis: 'A run is worked out by the same rules and the same sum as Driver pay. Approving it writes one salary line a driver; nothing it wrote is ever edited, only undone by a second line.', colophon: [d.month_name, run ? `worked out by ${whoName(run.prepared_by)}, ${dayOf(run.prepared_at)}` : 'no run', 'Dubai time'] }, root);

function steps(d, run, stopped) {
  const done = { waiting: 1, approved: 3, paid: 5, 'put aside': 1 }[run.state] + (run.state === 'approved' && run.paid.drivers ? 0.5 : 0);
  const L = [['Worked out', `by ${whoName(run.prepared_by)}, ${dayOf(run.prepared_at)}`], ['Checked', run.state === 'waiting' ? (stopped ? `${countOf(stopped, 'driver')} to decide` : 'look through the list below') : 'before it was approved'], ...(d.trial && run.state === 'waiting' ? [['Not approved and not paid', 'this is a trial month']] : [['Approved', run.approved_by ? `by ${whoName(run.approved_by)}, ${dayOf(run.approved_at)}` : 'by a second person'],
    ['Paid', run.paid.drivers ? `${countOf(run.paid.drivers, 'driver')}, ${near(run.paid.amount)}` : 'recorded here, with the bank\u2019s reference'], ['Compared with what was paid', run.paid.drivers ? (run.paid.differ ? `${countOf(run.paid.differ, 'payment')} apart, ${aed(Math.abs(run.paid.difference))} in all` : 'the same to the fils') : 'after it is paid']])];
  const ol = el('ol', 'g-steps'); ol.innerHTML = L.map(([a, b], i) => `<li class="${i < Math.floor(done) ? 'done' : i === Math.floor(done) ? 'now' : 'todo'}"><b>${esc(a)}</b><span class="dim" data-fx="keep">${esc(b)}</span></li>`).join(''); return ol;
}
/* ── the buttons, each with its check ───────────────────────────────────── */
function opener(host, words, draw, prime = true) { const w = el('div'); const b = el('button', `btn${prime ? ' primary' : ''}`, esc(words)); b.type = 'button'; w.append(b); host.append(w); const back = () => { w.innerHTML = ''; w.append(b); }; b.onclick = () => { w.innerHTML = ''; const f = el('div', 'depform g-form'); w.append(f); draw(f, back); f.querySelector('input,button')?.focus({ preventScroll: true }); }; }
const say = (box, o) => box.append(note(plainDays(o.sentence)));
function prepare(root, d, redraw) {
  const p = panel(d.runs.some((r) => r.state !== 'put aside') ? 'Another run for the drivers who were not in it' : `Work out the run for ${d.month_name}`, d.trial ? 'The app works out every driver. It is a trial: nothing is paid and nothing is written on any account.' : 'The app works out every driver. Nothing is paid and nothing is written on any account until a second person approves.', 'run-prepare'); root.append(p.panel);
  if (!d.can_prepare) { p.body.append(note(plainDays(d.why_not || 'It cannot be worked out now.'))); return; }
  if (!mayRecordCost()) { p.body.append(note('You can read pay runs. Working one out needs another permission.')); return; }
  const f = el('div', 'depform g-form'); p.body.append(f); whoField(f);
  checkLine(f, { check: 'See what it will hold', save: 'Work it out', ask: (m) => sendCost('/api/pay/run/prepare', { ...m, month: d.month }), show: (box, o) => { say(box, o); if (o.why?.length) { const ul = el('ul', 'c-checks'); ul.innerHTML = o.why.map((w) => `<li class="look" data-fx="keep">${esc(countOf(w.people, 'driver'))}: ${esc(cap1(w.text))}</li>`).join(''); box.append(ul); } }, done: redraw });
}
function approve(host, d, run, n, redraw) {
  const row = el('div', 'g-next'); host.append(row);
  if (mayApprove() && n) opener(row, 'Approve the ready ones', (f, back) => { f.append(el('p', 'g-formhead', `Approve ${esc(countOf(n, 'driver'))}, ${esc(near(run.totals.transfer))} to transfer. ${esc(whoName(run.prepared_by))} worked it out, so somebody else approves.`)); whoField(f);
    checkLine(f, { check: 'See what approving writes', save: 'Approve', cancel: back, ask: (m) => sendCost('/api/pay/run/approve', { ...m, id: run.id }), show: say, done: redraw }); });
  if (mayRecordCost()) opener(row, 'Put it aside', (f, back) => { f.className = ''; whoField(reasonForm(f, { title: 'Put this run aside', hint: 'Nothing was written, so nothing is undone. Work it out again when what is missing is in.', save: 'Put it aside', send: (x) => sendCost('/api/pay/run/drop', { ...x, id: run.id }), done: redraw, cancel: back }).who); }, false);
}
function payAll(host, run, redraw) {
  /* Whoever the bank rejected was not paid: the save leaves him out too. */
  const left = run.people.filter((x) => x.state === 'approved' && x.bank?.answer !== 'rejected'); if (!mayRecordCost() || !left.length) return; const row = el('div', 'g-next'); host.append(row);
  opener(row, 'Record the payment', (f, back) => { const sum = left.reduce((a, x) => a + x.transfer, 0);
    f.append(el('p', 'g-formhead', `${esc(countOf(left.length, 'driver'))} still to pay, ${esc(aed(sum))}. One payment for one driver is recorded on his line below.`)); const g = el('div', 'g-grid'); f.append(g);
    const on = input(g, 'Day it was paid', { type: 'date', value: today(), max: today(), key: 'paid_on' }); const ref = input(g, 'The bank\u2019s reference', { key: 'ref' }); whoField(f);
    checkLine(f, { check: 'See what it records', save: 'Record it', cancel: back, missing: () => [on.value ? null : 'Choose the day.', ref.value.trim() ? null : 'Type the bank\u2019s reference.'].filter(Boolean), ask: (m) => sendCost('/api/pay/run/paid', { ...m, run_id: run.id, all: true, paid_on: on.value, ref: ref.value.trim() }), show: say, done: redraw }); });
}
function decide(host, x, redraw, cancel) {
  const f = el('div', 'depform g-form'); host.append(f); const most = Math.min(...x.breaches.map((b) => b.most).filter((v) => v != null)); const off = x.tolls + x.deductions + x.advance;
  f.append(el('p', 'g-formhead', `${esc(aed(off))} would come off ${esc(x.name)}\u2019s pay of ${esc(aed(x.pay))}.`)); const g = el('div', 'g-grid'); f.append(g);
  const take = input(g, 'How much comes off this month (AED)', { mode: 'decimal', key: 'take', value: Number.isFinite(most) ? String(Math.min(most, off)) : '', hint: 'What stays is carried to a later month. Nothing is lost.' }); const why = input(g, 'Why', { key: 'why' }); whoField(f);
  checkLine(f, { check: 'See what he would get', save: 'Save the decision', cancel, answers: { over_limit: 'Take more than the limit all the same' }, missing: () => [digits(take.value) == null ? 'Type how much comes off. 0 is an answer.' : null, why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/pay/run/decide', { ...m, id: x.id, take: take.value.trim(), why: why.value.trim() }), show: say, done: redraw });
}
/* One driver or everybody who waits for Uber alone. */
function onKnown(host, d, list, redraw, cancel) {
  const f = el('div', 'depform g-form'); host.append(f);
  f.append(el('p', 'g-formhead', esc(`Pay ${list.length === 1 ? list[0].name : countOf(list.length, 'driver')} on what is known for ${d.month_name}`)), el('p', 'cap', esc(`A day that is not on Uber\u2019s statement is counted from its trips less Uber\u2019s own fee, and a trip without a fare counts nothing.`)));
  const g = el('div', 'g-grid'); f.append(g); const why = input(g, 'Why they are paid now', { key: 'known-why' }); whoField(f);
  checkLine(f, { check: 'See what it does', save: 'Pay on what is known', cancel, missing: () => [why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/pay/run/decide', { ...m, ids: list.map((x) => x.id), on_known: true, why: why.value.trim() }), show: say, done: redraw });
}
const KNOWN = { waits: (x) => `Waits for Uber: ${x.waits_for || 'the rest is not filed yet'}`, next: (x) => `Uber has filed it. ${aed(Math.abs(x.amount))} ${x.amount < 0 ? 'comes off' : 'is added to'} the next pay run`, same: () => 'Uber has filed it, and the pay was right', settled: (x) => (x.settled?.month_name ? `Settled in the run for ${x.settled.month_name}` : 'Settled') };
function knownPanel(root, d) {
  const L = d.on_known || []; if (!L.length) return; const next = L.filter((x) => x.state === 'next'); const w = L.filter((x) => x.state === 'waits').length;
  const p = panel('Paid on what was known', [w ? `${countOf(w, 'driver')} ${w === 1 ? 'waits' : 'wait'} for Uber.` : null, next.length ? `${countOf(next.length, 'difference')} ${next.length === 1 ? 'goes' : 'go'} into the next run.` : null, !w && !next.length ? 'All of them are settled.' : null].filter(Boolean).join(' '), 'run-known'); root.append(p.panel);
  p.body.append(tableFrom(L, [{ label: 'Driver', key: 'name', render: (x) => payLink(x, x.month) }, { label: 'Month', key: 'month', render: (x) => esc(x.month_name) },
    { label: 'Paid then', key: 'was', num: true, render: (x) => aed(x.was) }, { label: 'Worked out today', key: 'now', num: true, render: (x) => (x.now == null ? none('not measured') : aed(x.now)) },
    { label: 'Where it stands', key: 'state', render: (x) => `<span data-fx="keep">${esc(plainDays(KNOWN[x.state](x)))}</span><div class="dim" data-fx="keep">${esc(whoName(x.by))}, ${esc(dayStr(x.on))}: ${esc(x.why)}</div>` }], { cards: true, cardLead: 'name' }));
}
const leave = (host, x, redraw, cancel) => whoField(reasonForm(host, { title: `Leave ${x.name} out of this run`, hint: 'He can be in the next one.', save: 'Leave him out', send: (y) => sendCost('/api/pay/run/decide', { ...y, id: x.id, leave_out: true }), done: redraw, cancel }).who);

/* ── every driver in it ─────────────────────────────────────────────────── */
function everybody(root, d, run, rows, redraw) {
  const p = panel('Every driver in the run', null, 'run-people'); root.append(p.panel); if (!rows.length) { p.body.append(note('Nobody is in the total yet.')); return; }
  const paidCols = run.paid.drivers ? [{ label: 'Paid', key: 'paid_amount', num: true, render: (x) => (x.paid_amount == null ? none(x.transfer ? 'not yet' : 'nothing to pay') : `${aed(x.paid_amount)}${x.difference ? `<div class="dim" data-fx="keep">${esc(aed(Math.abs(x.difference)))} ${x.difference > 0 ? 'over' : 'under'}: ${esc(x.difference_why || '')}</div>` : ''}`) }] : [];
  const sum = (k) => rows.filter((x) => ['ready', 'approved', 'paid'].includes(x.state)).reduce((a, x) => a + (x[k] || 0), 0);
  const acts = (x) => (x.state === 'approved' ? `<div class="g-acts">${mayRecordCost() ? btn('pay', x.id, 'Record his payment') : ''}${mayApprove() ? btn('undo', x.id, 'Undo') : ''}</div>` : mayApprove() ? `<div class="g-acts">${btn('undo', x.id, 'Undo')}</div>` : none('needs another permission'));
  const t = tableFrom(rows, [
    { label: 'Driver', key: 'name', render: (x) => `${payLink(x, d.month)}<div class="dim" data-fx="keep">${esc([x.plan_label, x.fleet_name].filter(Boolean).join(', '))}</div>` },
    { label: 'Share', key: 'pct', num: true, render: (x) => (x.pct == null ? none('salary') : pct(x.pct)) }, { label: 'Pay', key: 'pay', num: true, render: (x) => aed(x.pay) },
    { label: 'Tolls not refunded', key: 'tolls', num: true, render: (x) => (x.tolls ? aed(-x.tolls) : none('none')) }, { label: 'Fines, damage, advance', key: 'off', num: true, sortValue: (x) => x.deductions + x.advance, render: (x) => (x.deductions + x.advance ? aed(-(x.deductions + x.advance)) : none('none')) },
    ...(rows.some((x) => x.given_back) ? [{ label: 'Given back', key: 'given_back', num: true, render: (x) => (x.given_back ? aed(x.given_back) : none('none')) }] : []),
    { label: 'To transfer', key: 'transfer', num: true, render: (x) => aed(x.transfer) }, ...paidCols,
    { label: 'Where it stands', key: 'state', render: (x) => `${esc(x.state === 'paid' && !x.paid_on ? 'Approved, nothing to transfer' : STATE[x.state])}${x.decided_by ? `<div class="dim" data-fx="keep">${esc(whoName(x.decided_by))}: ${esc(x.decided_why)}</div>` : ''}${x.known ? '<div class="dim" data-fx="keep">Paid on what is known. The rest follows in a later run</div>' : ''}${x.paid_on ? `<div class="dim" data-fx="keep">${esc(dayStr(x.paid_on))}, ${esc(x.paid_ref)}</div>` : ''}${x.bank && (!x.paid_on || x.bank.answer === 'rejected') ? `<div class="dim" data-fx="keep">${esc(x.bank.answer === 'rejected' ? `the bank rejected it: ${x.bank.why}${x.paid_on ? '. If the money came back, undo his line and he comes in the next run' : ''}` : x.bank.answer ? 'the bank accepted it' : `in bank file ${x.bank.file_no}, no answer yet`)}</div>` : ''}` },
    ...(run.state === 'waiting' ? [] : [{ label: 'Action', render: acts }]),
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'pay-run', foot: { pay: aed(sum('pay')), tolls: aed(-sum('tolls')), off: aed(-(sum('deductions') + sum('advance'))), given_back: aed(sum('given_back')), transfer: aed(sum('transfer')) } });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const x = rows.find((y) => String(y.id) === b.dataset.id);
    openUnder(t, b, (host, cancel) => {
      if (b.dataset.do === 'undo') { whoField(reasonForm(host, { title: `Undo ${x.name}\u2019s pay for ${d.month_name}`, hint: 'Every line the run wrote on his account gets a second line that cancels it. Both stay. He can be in the next run.', save: 'Undo it', send: (y) => sendCost('/api/pay/run/undo', { ...y, id: x.id }), done: redraw, cancel }).who); return; }
      const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', `The run says ${esc(aed(x.transfer))} for ${esc(x.name)}.`)); const g = el('div', 'g-grid'); f.append(g);
      const a = input(g, 'What was paid (AED)', { mode: 'decimal', value: String(x.transfer), key: 'amount' }); const on = input(g, 'Day it was paid', { type: 'date', value: today(), max: today(), key: 'paid_on' }); const ref = input(g, 'The bank\u2019s reference', { key: 'ref' }); const why = input(g, 'Why it is not the same, if it is not', { key: 'why' }); whoField(f);
      checkLine(f, { check: 'See what it records', save: 'Record it', cancel, missing: () => [digits(a.value) == null ? 'Type what was paid.' : null, ref.value.trim() ? null : 'Type the bank\u2019s reference.'].filter(Boolean), ask: (m) => sendCost('/api/pay/run/paid', { ...m, run_id: run.id, id: x.id, amount: a.value.trim(), paid_on: on.value, ref: ref.value.trim(), why: why.value.trim() || null }), show: say, done: redraw });
    }); });
  p.body.append(t);
}
function runs(root, d, run) {
  if (d.runs.length < (run ? 2 : 1)) return; const p = panel(`Runs for ${d.month_name}`, null, 'run-list'); root.append(p.panel);
  p.body.append(tableFrom(d.runs, [{ label: 'Run', key: 'id', render: (r) => `<a class="lnk" href="${esc(href('pay-run', null, null, { month: d.month, run: r.id }))}">${esc(`Worked out ${dayOf(r.prepared_at)} by ${whoName(r.prepared_by)}`)}</a>${r === run ? '<div class="dim" data-fx="keep">shown above</div>' : ''}` },
    { label: 'Drivers in the total', key: 'n', num: true, render: (r) => fmt(r.totals.drivers) }, { label: 'To transfer', key: 't', num: true, render: (r) => near(r.totals.transfer) }, { label: 'Where it stands', key: 'state', render: (r) => `${esc(RUN[r.state])}${r.dropped_why ? `<div class="dim" data-fx="keep">${esc(whoName(r.dropped_by))}: ${esc(r.dropped_why)}</div>` : ''}` }], { cards: true, cardLead: 'id' }));
}
