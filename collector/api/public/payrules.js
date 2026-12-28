/* DRIVERS › PAY RULES — how pay is worked out, and how the rules change.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.1, 5.9, 5.12; mockup new-pay-rules. The rules
   are data (src/pay/rules.js), so a change is a new version from a month:
   prepared by one person, approved by another, and a month already paid keeps
   the rules it was paid on. Before anybody approves, the check shows what the
   change would have cost on the last finished month.

   Three tabs, each with one question: the rules; the versions and a change; and
   what is agreed with one driver (a hotel driver's basic salary, and what comes
   off each month for an advance), which names people and so waits for the
   switch like every other pay page.

   WHERE THIS LEAVES THE MOCKUP. It has no "try a month" box of its own: the
   check of a change IS that trial, on the last month, with nothing saved. */
import { el, esc, panel, note, tableFrom, statement, glance, tabBar, pageFoot, countOf, dayStr, fmt } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { whoField, input, area, select, digits, today } from './garage_ui.js';
import { aed, whoName, sendCost, checkLine, heading, reasonForm, mayApprove, mayRecordCost, personField, mustRead, plainDays } from './cost_ui.js';
import { openUnder, nameForm } from './recordcost.js';
import { again, begin, closedPage, dayOf, lead, monthWords, near, none, stepsTable } from './pay_ui.js';

const TABS = [['rules', 'The rules'], ['change', 'Versions and changes'], ['people', 'Hotel salaries and advances']];
const mayPolicy = () => canDo('cost.policy');
const nextMonth = (m) => { const y = +m.slice(0, 4); const k = +m.slice(5, 7); return k === 12 ? `${y + 1}-01` : `${y}-${String(k + 1).padStart(2, '0')}`; };
const STATE = { 'in force': 'In force', waiting: 'Waits for a second person', 'starts later': 'Approved, starts later', earlier: 'Earlier rules', 'turned down': 'Turned down' };

export async function renderPayRules(root, param = null) {
  const tab = TABS.some(([k]) => k === param) ? param : 'rules';
  const at = await begin(root, tab === 'people' ? '/api/pay/terms' : '/api/pay/rules', 'The pay rules'); if (!at) return;
  const tabs = tabBar(TABS.map(([id, label]) => ({ id, label })), tab, (id) => href('pay-rules', id === 'rules' ? null : id));
  const redraw = again(() => renderPayRules(root, param), root);
  if (tab === 'people') { if (at.d.shown === false) { root.append(tabs); await closedPage(root, at, at.d, { title: 'What is agreed with each driver', shows: ['The basic salary of each hotel driver, with who typed and who approved it', 'What comes off each month for an advance, as the driver signed it', 'The form for both'] }); return; } drawPeople(root, at, tabs, redraw); return; }
  if (tab === 'change') drawChange(root, at, tabs, redraw); else drawRules(root, at, tabs, redraw);
}

/* ── 1 · the rules ──────────────────────────────────────────────────────── */
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a.at(-1)}`);
function drawRules(root, { vHost, tilesHost, d }, tabs, redraw) {
  const v = d.versions.find((x) => x.id === d.in_force); const wait = d.versions.filter((x) => x.state === 'waiting');
  if (!v) {
    const soon = d.versions.find((x) => x.state === 'starts later');
    lead(vHost, { claim: soon ? `No pay rules are in force. The first ones start in ${monthWords(soon.effective_month)}.` : 'No pay rules are approved, so no pay is worked out.' });
  } else lead(vHost, { claim: `Three plans. The company plan pays ${list(v.steps.map((s) => fmt(s.pct)))}% of the whole month\u2019s base.`, sub: `The base is what his trips brought in after platform commission, less charging. In force from ${monthWords(v.effective_month)}. First month paid by them: ${v.lines.find((l) => l.key === 'first_paid_month')?.value || 'not decided'}.` });
  const t = d.tested.filter((x) => x.on_day === 15)[0];
  glance(tilesHost, [
    { key: 'pr-from', label: 'Rules in force since', value: v ? monthWords(v.effective_month) : null, na: v ? null : 'none is approved', sub: v ? `approved by ${whoName(v.approved_by)}` : null },
    { key: 'pr-people', label: 'Drivers with a category', value: d.people_with_category, sub: 'the category decides the plan', href: href('driver-category') },
    { key: 'pr-wait', label: 'Changes waiting for approval', value: wait.length, sub: wait.length ? `from ${monthWords(wait[0].effective_month)}` : 'nothing waits', href: href('pay-rules', 'change') },
    { key: 'pr-test', label: 'Month end guessed right', value: t ? `${fmt(t.in_range)} of ${fmt(t.drivers)}` : null, na: t ? null : 'no finished month has been tried yet', sub: t ? `drivers inside the range shown on 15 ${monthWords(t.month)}` : null },
  ]);
  root.append(tabs); gatePanel(root, d.gate, redraw);
  if (v) {
    const s = panel('Company plan: the steps', 'The share is of the whole base, not only of the part above a step. So the last dirham that passes a step is worth the amount in the last column.', 'pay-steps'); root.append(s.panel); s.body.append(stepsTable(v.steps));
    const b = panel('What his base is', 'For the days of one month. A trip counts on the day it was requested, in Dubai time.', 'pay-base'); root.append(b.panel);
    const val = (k) => v.lines.find((l) => l.key === k)?.value || 'not decided';
    b.body.append(statement([
      { label: 'Net Revenue', value: 'his trips', note: 'The same figure as everywhere in this app, after platform commission' },
      { label: 'Less tips', value: 'as filed', note: `Tips: ${val('tips')}` },
      { label: 'Less toll refunds', value: 'as filed', note: 'What a passenger or a platform paid back for Salik. Salik is settled beside pay, not inside it' },
      { label: 'Plus recovered trips', value: 'paid', note: 'His unauthorized trips, once the money is received and approved' },
      { label: 'Less charging', value: val('charging_per_kwh'), note: 'Every kWh in his wallet that month. Credit he has not used: it ' + val('extra_charging').replace(/^comes off/, 'comes off') },
      { label: 'Base', value: 'his share is of this', kind: 'total' }]));
    b.body.append(mustRead(`Hotel jobs ${esc(val('hotel_jobs'))}. A month he did not work whole: ${esc(val('part_month'))}. Tolls on jobs whose platform states no refund: ${esc(val('tolls_no_refund'))}. Each of these is a rule that <a class="lnk" href="${href('pay-rules', 'change')}">can be changed</a>.`, 'depnote'));
    const o = panel('The other two plans', null, 'pay-plans'); root.append(o.panel);
    /* A table and not a statement: its answers are words, and a column kept on one line for amounts pushed a 390 px page 5 px wide. */
    o.body.append(tableFrom([
      { label: 'Hotel plan', value: v.rules.hotel?.basic_salary == null ? 'one salary a driver' : aed(v.rules.hotel.basic_salary), note: 'A basic salary each month. Typed a driver at a time under Hotel salaries and advances; missing until then, never a guess' },
      { label: 'Investor plan', value: 'no pay', note: 'He keeps his fares and owes the company a fixed amount a month' },
      { label: 'Paid leave, on a share', value: val('leave_pay'), note: 'Open question for the owner while it is not decided: what is the full wage of a driver paid by share? The law pays annual leave at the full wage' },
      { label: 'Leave without pay, on a salary', value: val('unpaid_day'), note: 'What a day without pay takes off. While it is not decided, a driver it touches waits in the pay run' },
      { label: 'Payday', value: val('payday') }, { label: 'Which plan a driver is on', value: 'his category', note: 'Set on Category by HR. When it changes inside a month, that month waits: the app does not split it between two plans' }],
    [{ label: 'What', key: 'label' }, { label: 'The rule', key: 'value', render: (x) => esc(x.value) }, { label: 'What it means', key: 'note', render: (x) => (x.note ? `<span data-fx="keep">${esc(x.note)}</span>` : none('\u2014')) }], { cards: true, cardLead: 'label' }));
    o.body.append(el('p', 'cap', `<a class="lnk" href="${href('driver-category')}">Category of every driver</a> · <a class="lnk" href="${href('driver-pay')}">Driver pay so far</a>`));
  }
  const l = panel('What may come off his pay', 'Above a limit the pay run stops at that driver until a named person decides. The rest is carried over, never lost.', 'pay-limits'); root.append(l.panel);
  l.body.append(tableFrom(d.limits, [{ label: 'Limit', key: 'code', render: (x) => esc({ all_deductions: 'Everything that comes off in a month', damage_days: 'Damage, in days of his wage' }[x.code] || x.code) },
    { label: 'At most', key: 'value', num: true, render: (x) => esc(x.code === 'damage_days' ? countOf(x.value, 'day') : `${fmt(x.value)}% of his pay`) }, { label: 'Where it comes from', key: 'source', render: (x) => esc(plainDays(x.source)) }], { cards: true, cardLead: 'code' }));
  testPanel(root, d);
  pageFoot({ basis: 'Every rule here is a dated setting. Changing one makes a new version from a month; months already paid keep the rules they were paid on.', colophon: [v ? `Rules from ${monthWords(v.effective_month)}` : 'No rules in force', d.last_estimate ? `pay last worked out ${dayOf(d.last_estimate.at)} at ${d.last_estimate.at.slice(11)}` : 'pay not worked out yet', 'Dubai time'] }, root);
}
/* How often the range was right, on months that are over. */
function testPanel(root, d) {
  const p = panel('How good the month-end range is', 'Finished months, with everything after the day in the first column hidden and guessed. Drivers with at least 15 working days.', 'pay-tested'); root.append(p.panel);
  if (!d.tested.length) { p.body.append(note('No finished month has been tried yet. The try-out is started by hand, at night, because it reads months of trips at once.')); return; }
  p.body.append(tableFrom(d.tested, [
    { label: 'Looking from', key: 'on_day', sortValue: (x) => `${x.month}${String(x.on_day).padStart(2, '0')}`, render: (x) => esc(`day ${x.on_day} of ${monthWords(x.month)}`) },
    { label: 'Drivers', key: 'drivers', num: true }, { label: 'Base ended inside the range', key: 'in_range', num: true, render: (x) => `${fmt(x.in_range)}<div class="dim" data-fx="keep">${fmt((x.in_range / x.drivers) * 100, 0)}%</div>` },
    { label: 'Share guessed right', key: 'right_pct', num: true, render: (x) => fmt(x.right_pct) }, { label: 'Usual miss on the base', key: 'typical_error_pct', num: true, render: (x) => `${fmt(x.typical_error_pct, 1)}%` },
    { label: 'Leans', key: 'bias_pct', render: (x) => esc(Math.abs(x.bias_pct) < 1 ? 'neither way' : x.bias_pct > 0 ? `${fmt(x.bias_pct, 1)}% too high` : `${fmt(-x.bias_pct, 1)}% too low`) }], { cards: true, cardLead: 'on_day' }));
  p.body.append(mustRead('The range is drawn from the driver\u2019s own last eight weeks, day of the week by day of the week, played forward 1,000 times. The range leaves out the lowest tenth and the highest tenth.', 'depnote'));
}
/* Who may see pay by driver. Off until signing in is required. */
function gatePanel(root, g, redraw) {
  if (g.shown && g.by === 'sign-in') return;
  const p = panel(g.shown ? 'Pay by driver is shown' : 'Pay by driver is not shown yet', null, 'pay-switch'); root.append(p.panel);
  p.body.append(mustRead(esc(g.by === 'practice' ? 'This server says it is for practice, with made-up people.' : g.by === 'owner' ? `${whoName(g.set_by)} turned it on on ${dayStr(g.on)}, before signing in is required. Everybody who can open this app can read every driver\u2019s pay.` : `${g.why} ${g.opens_when}`), 'depnote'));
  if (!g.may_switch) { if (!g.shown) p.body.append(mustRead('Only an Owner who is signed in can turn it on early.', 'depnote')); return; }
  const h = el('div'); p.body.append(h); const b = el('button', 'btn', g.shown ? 'Turn it off' : 'Turn it on now'); b.type = 'button'; h.append(b);
  b.onclick = () => { h.innerHTML = ''; reasonForm(h, { title: g.shown ? 'Stop showing pay by driver' : 'Show pay by driver before signing in is required', hint: g.shown ? null : 'Anybody with the address of this app will be able to read every driver\u2019s pay.', save: g.shown ? 'Turn it off' : 'Turn it on', send: (x) => sendCost('/api/pay/switch', { ...x, shown: !g.shown }), done: redraw, cancel: () => redraw() }); };
}

/* ── 2 · versions and a change ──────────────────────────────────────────── */
const wouldWords = (w) => (!w ? null : w.now == null ? `${near(w.then)} for ${countOf(w.drivers, 'driver')} of ${monthWords(w.month)}, if all were on the company plan` : `${near(w.then)} instead of ${near(w.now)}, for ${countOf(w.drivers, 'driver')} of ${monthWords(w.month)}, if all were on the company plan`);
function drawChange(root, { vHost, tilesHost, d }, tabs, redraw) {
  const wait = d.versions.filter((x) => x.state === 'waiting'); const cur = d.versions.find((x) => x.id === d.in_force) || d.versions.find((x) => x.state === 'starts later');
  lead(vHost, { claim: wait.length ? `A change from ${monthWords(wait[0].effective_month)} waits for a second person.` : 'A change is a new version from a month. One person prepares it and another approves it.' });
  tilesHost.remove(); root.append(tabs);
  const p = panel('Every version of the rules', null, 'pay-versions'); root.append(p.panel);
  const acts = (v) => (v.state !== 'waiting' || !mayPolicy() ? none(v.state === 'waiting' ? 'an Owner answers it' : 'nothing to do') : `<div class="g-acts"><button type="button" class="btn g-act primary" data-do="approve" data-id="${v.id}">Approve</button><button type="button" class="btn g-act" data-do="refuse" data-id="${v.id}">Turn down</button></div>`);
  const t = tableFrom(d.versions, [
    { label: 'From', key: 'effective_month', render: (v) => `<span class="g-nw">${esc(monthWords(v.effective_month))}</span>` },
    { label: 'What changed', key: 'what_changed', render: (v) => `${esc(plainDays(v.what_changed))}${v.would_have ? `<div class="dim" data-fx="keep">${esc(wouldWords(v.would_have))}</div>` : ''}` },
    { label: 'Prepared by', key: 'prepared_by', render: (v) => `${esc(whoName(v.prepared_by))}<div class="dim" data-fx="keep">${esc(dayStr(v.prepared_on))}</div>` },
    { label: 'Where it stands', key: 'state', render: (v) => `${v.state === 'waiting' ? '<b>Waits for a second person</b>' : esc(STATE[v.state])}<div class="dim" data-fx="keep">${esc(v.approved_by ? `approved by ${whoName(v.approved_by)}, ${dayStr(v.approved_on)}` : v.refused_by ? `by ${whoName(v.refused_by)}: ${v.refused_why}` : '')}</div>` },
    { label: 'Action', render: acts }], { cards: true, cardLead: 'effective_month' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const v = d.versions.find((x) => String(x.id) === b.dataset.id);
    openUnder(t, b, (host, cancel) => { if (b.dataset.do === 'approve') nameForm(host, { title: `Approve the rules from ${monthWords(v.effective_month)}, prepared by ${whoName(v.prepared_by)}`, save: 'Approve', send: (x) => sendCost('/api/pay/rules/answer', { ...x, id: v.id, answer: 'approve' }), done: redraw, cancel });
      else whoField(reasonForm(host, { title: `Turn down the change from ${monthWords(v.effective_month)}`, save: 'Turn it down', send: (x) => sendCost('/api/pay/rules/answer', { ...x, id: v.id, answer: 'refuse' }), done: redraw, cancel }).who); }); });
  p.body.append(t);
  if (cur) proposePanel(root, d, cur, redraw);
  if (d.versions.length > 1) comparePanel(root, d);
  pageFoot({ basis: 'A version is never edited or deleted. A month already paid keeps the version it was paid on.', colophon: [countOf(d.versions.length, 'version'), 'Dubai time'] }, root);
}
function proposePanel(root, d, cur, redraw) {
  const p = panel('Propose a change', `Starts from the rules of ${monthWords(cur.effective_month)}. Change only what changes.`, 'pay-propose'); root.append(p.panel);
  if (!mayRecordCost()) { p.body.append(note('You can read the rules. Preparing a change needs another permission.')); return; }
  const f = el('div', 'depform g-form'); p.body.append(f); const R = cur.rules; const now = today().slice(0, 7);
  const from = input(f, 'From which month', { type: 'month', value: nextMonth(`${now}-01`), min: now, key: 'effective_month', hint: 'The whole month follows the new rules. A month already paid is refused.' });
  f.append(heading('Company plan, the steps')); const g = el('div', 'g-grid pay-bands'); f.append(g);
  let bands = R.company.bands.map((b) => ({ to: b.to == null ? '' : String(b.to), pct: String(b.pct), inc: b.to_inclusive === true ? 'this' : 'next' })); let boxes = [];
  const keepTyped = () => { bands = boxes.map((b) => ({ to: b.to?.value ?? '', pct: b.pct.value, inc: b.inc?.value ?? 'next' })); };
  const draw = () => { g.innerHTML = ''; boxes = bands.map((b, i) => { const last = i === bands.length - 1;
    return { to: last ? null : input(g, `Step ${i + 1}: base up to (AED)`, { value: b.to, mode: 'decimal', key: `to-${i + 1}` }), pct: input(g, `Step ${i + 1}: his share (%)${last ? ', for anything above' : ''}`, { value: b.pct, mode: 'decimal', key: `pct-${i + 1}` }),
      inc: last ? null : select(g, `Exactly that amount pays`, [{ code: 'this', label: `step ${i + 1}` }, { code: 'next', label: `step ${i + 2}` }], { value: b.inc, key: `inc-${i + 1}` }) }; }); };
  draw(); const row = el('div', 'depactions'); const more = el('button', 'btn', 'Add a step'); more.type = 'button'; const less = el('button', 'btn', 'Take the last step out'); less.type = 'button'; row.append(more, less); f.append(row);
  const touch = () => f.dispatchEvent(new Event('input'));
  more.onclick = () => { keepTyped(); if (bands.length >= 8) return; const l = bands.at(-1); bands = [...bands.slice(0, -1), { ...l, to: '', inc: 'next' }, { to: '', pct: '', inc: 'next' }]; draw(); touch(); };
  less.onclick = () => { keepTyped(); if (bands.length < 2) return; bands = bands.slice(0, -1); draw(); touch(); };
  f.append(heading('The base and the other plans')); const h = el('div', 'g-grid'); f.append(h);
  const kwh = input(h, 'Charging taken off the base (AED a kWh)', { value: String(R.charging_per_kwh), mode: 'decimal', key: 'kwh' });
  const picks = Object.fromEntries(d.choices.map((c) => [c.key, select(h, c.label, c.of, { value: R[c.key] ?? c.unset ?? null, key: c.key })]));
  const first = input(h, 'Payday: what is final goes out on day', { value: String(R.payday.first), mode: 'numeric', key: 'pay-first' }); const rest = input(h, 'Payday: the rest goes out on day', { value: String(R.payday.rest), mode: 'numeric', key: 'pay-rest' });
  const why = area(f, 'What changes, and why', { key: 'what_changed' }); whoField(f);
  const num = (x) => (x == null || String(x).trim() === '' ? null : digits(x));
  const rules = () => ({ ...R, company: { ...R.company, bands: boxes.map((b) => ({ ...(b.to ? { to: num(b.to.value), to_inclusive: b.inc.value === 'this' } : {}), pct: num(b.pct.value) })) }, charging_per_kwh: num(kwh.value), ...Object.fromEntries(Object.entries(picks).map(([k, s]) => [k, s.value])), payday: { first: num(first.value), rest: num(rest.value) } });
  checkLine(f, { check: 'See what it will do', save: 'Send it for approval',
    missing: () => [from.value ? null : 'Choose the month it starts.', boxes.some((b) => num(b.pct.value) == null || (b.to && num(b.to.value) == null)) ? 'Type an amount and a share for every step.' : null, num(kwh.value) == null ? 'Type the charging price as a number.' : null, why.value.trim().length < 3 ? 'Say what changes and why, in a few words.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/pay/rules/propose', { ...m, effective_month: `${from.value}-01`, rules: rules(), what_changed: why.value.trim() }),
    show: (box, o) => { box.append(heading(`From ${monthWords(o.effective_month)}`), statement(o.changes.map((c) => ({ label: c.label, value: c.now, note: `now: ${c.was}` }))), heading('What it would have cost last month'));
      const w = o.would_have; box.append(statement([{ label: 'By the rules in force', value: w.now == null ? null : aed(w.now), na: w.now == null ? 'no rules covered that month' : null }, { label: 'By the change', value: aed(w.then), note: w.now == null ? null : w.then === w.now ? 'the same' : `${aed(Math.abs(w.then - w.now))} ${w.then > w.now ? 'more' : 'less'}` }]), mustRead(esc(`${countOf(w.drivers, 'driver')} of ${monthWords(w.month)}, each counted as if on the company plan. The change counts once a second person approves it.`), 'depnote')); }, done: redraw });
}
function comparePanel(root, d) {
  const p = panel('Compare two versions', null, 'pay-compare'); root.append(p.panel); const f = el('div', 'depform g-form'); const g = el('div', 'g-grid'); f.append(g); p.body.append(f); const out = el('div'); p.body.append(out);
  const opts = d.versions.map((v) => ({ code: v.id, label: `${monthWords(v.effective_month)}, ${STATE[v.state].toLowerCase()}` }));
  const a = select(g, 'This one', opts, { value: opts[1].code, key: 'compare-a' }); const b = select(g, 'With this one', opts, { value: opts[0].code, key: 'compare-b' });
  const draw = () => { const [x, y] = [a, b].map((s) => d.versions.find((v) => String(v.id) === s.value)); out.innerHTML = '';
    const keys = [...new Set([...x.lines, ...y.lines].map((l) => l.key))]; const of = (v, k) => v.lines.find((l) => l.key === k);
    const rows = keys.map((k) => ({ label: (of(x, k) || of(y, k)).label, was: of(x, k)?.value ?? 'no such rule', now: of(y, k)?.value ?? 'no such rule' })).filter((r) => r.was !== r.now);
    out.append(rows.length ? tableFrom(rows, [{ label: 'Rule', key: 'label' }, { label: monthWords(x.effective_month), key: 'was', render: (r) => esc(r.was) }, { label: monthWords(y.effective_month), key: 'now', render: (r) => esc(r.now) }], { cards: true, cardLead: 'label' }) : note('Nothing differs between the two.')); };
  a.onchange = draw; b.onchange = draw; draw();
}

/* ── 3 · what is agreed with one driver ─────────────────────────────────── */
function drawPeople(root, { vHost, tilesHost, d }, tabs, redraw) {
  const wait = d.terms.filter((t) => t.state === 'waiting'); const hotel = d.people.filter((p) => p.hotel); const has = new Set(d.terms.filter((t) => t.kind === 'basic_salary' && t.state === 'agreed').map((t) => t.person_id));
  const gap = d.hotel_salary != null ? [] : hotel.filter((p) => !has.has(p.person_id)); const owe = d.people.filter((p) => p.advance_left > 0); const pay = new Set(d.terms.filter((t) => t.kind === 'advance_a_month' && t.state === 'agreed' && t.amount > 0).map((t) => t.person_id));
  /* Who is on the hotel plan is HR's; the server hides it as null, and a hidden
     plan is not "no driver is on it" (2026-12-28). */
  const planHid = d.people.length > 0 && d.people.every((p) => p.hotel == null);
  lead(vHost, planHid ? { claim: 'Which drivers are on the hotel plan is not shown to your role.' } : { claim: gap.length ? `${countOf(gap.length, 'hotel driver')} ${gap.length === 1 ? 'has' : 'have'} no basic salary typed, so ${gap.length === 1 ? 'his' : 'their'} pay is missing.` : hotel.length ? 'Every hotel driver has a basic salary.' : 'No driver is on the hotel plan.' });
  glance(tilesHost, [planHid ? { key: 'pt-gap', label: 'Hotel drivers with no salary typed', na: 'not shown to your role' } : { key: 'pt-gap', label: 'Hotel drivers with no salary typed', value: gap.length, sub: `of ${countOf(hotel.length, 'driver')} on the hotel plan` }, { key: 'pt-wait', label: 'Waiting for a second person', value: wait.length, sub: wait.length ? 'in no total until then' : 'nothing waits' },
    { key: 'pt-owe', label: 'Drivers paying back an advance', value: owe.filter((p) => pay.has(p.person_id)).length, sub: `of ${countOf(owe.length, 'driver')} who still ${owe.length === 1 ? 'owes' : 'owe'} one` }]);
  root.append(tabs);
  const p = panel('Type what is agreed', 'It counts from a month, once a second person approves it.', 'pay-term'); root.append(p.panel);
  if (!mayRecordCost()) p.body.append(note('You can read what is agreed. Typing it needs another permission.'));
  else {
    const f = el('div', 'depform g-form'); p.body.append(f);
    const kind = select(f, 'What is agreed', d.kinds, { value: gap.length ? 'basic_salary' : d.kinds[0].code, key: 'kind' }); const who = personField(f, 'Driver', { key: 'person' }); who.fill(gap[0]?.person_id ?? null);
    const says = mustRead('', 'depnote'); f.append(says); const tell = () => { const x = d.people.find((y) => String(y.person_id) === who.value); says.textContent = !x ? '' : kind.value === 'advance_a_month' ? (x.advance_left > 0 ? `${x.name} still owes ${aed(x.advance_left)} of his advances.` : `${x.name} owes no advance.`) : x.hotel ? '' : `${x.name} is not on the hotel plan, so a basic salary would change nothing.`; }; who.onchange = tell; kind.onchange = tell;
    const g = el('div', 'g-grid'); f.append(g); const amount = input(g, 'Amount a month (AED)', { mode: 'decimal', key: 'amount', hint: '0 stops it from that month.' }); const from = input(g, 'From which month', { type: 'month', value: today().slice(0, 7), key: 'from' }); const n = input(f, 'What it rests on', { key: 'note', hint: 'His contract, or the paper he signed, and its date.' }); whoField(f);
    checkLine(f, { check: 'See what it will do', save: 'Send it for approval', missing: () => [who.value ? null : 'Choose the driver.', digits(amount.value) == null ? 'Type the amount.' : null, from.value ? null : 'Choose the month.', n.value.trim().length < 3 ? 'Say what it rests on.' : null].filter(Boolean),
      ask: (m) => sendCost('/api/pay/term', { ...m, person_id: Number(who.value), kind: kind.value, amount: amount.value.trim(), from_month: `${from.value}-01`, note: n.value.trim() }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw });
  }
  const l = panel('What is agreed so far', null, 'pay-terms'); root.append(l.panel);
  const t = d.terms.length ? tableFrom(d.terms, [
    { label: 'Driver', key: 'name', render: (x) => `<a class="lnk" href="${esc(href('driver-pay', x.person_id))}">${esc(x.name)}</a>` }, { label: 'What', key: 'kind_label', render: (x) => esc(x.kind_label) }, { label: 'A month', key: 'amount', num: true, render: (x) => esc(aed(x.amount)) }, { label: 'From', key: 'from_month', render: (x) => esc(monthWords(x.from_month)) },
    { label: 'Where it stands', key: 'state', render: (x) => `${x.state === 'waiting' ? '<b>Waits for a second person</b>' : esc(x.state === 'agreed' ? 'Agreed' : 'Turned down')}<div class="dim" data-fx="keep">${esc([`Typed by ${whoName(x.entered_by)}${x.approved_by ? `, approved by ${whoName(x.approved_by)}` : ''}`, x.refused_by ? `turned down by ${whoName(x.refused_by)}: ${x.refused_why}` : null, x.note].filter(Boolean).join('. '))}</div>` },
    { label: 'Action', render: (x) => (x.state !== 'waiting' || !mayApprove() ? none('nothing to do') : `<div class="g-acts"><button type="button" class="btn g-act primary" data-do="approve" data-id="${x.id}">Approve</button><button type="button" class="btn g-act" data-do="refuse" data-id="${x.id}">Turn down</button></div>`) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'pay-terms' }) : note('Nothing is typed yet.');
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const x = d.terms.find((y) => String(y.id) === b.dataset.id); const name = `${x.kind_label.toLowerCase()} of ${aed(x.amount)} for ${x.name}`;
    openUnder(t, b, (host, cancel) => { if (b.dataset.do === 'approve') nameForm(host, { title: `Approve the ${name}, typed by ${whoName(x.entered_by)}`, save: 'Approve', send: (y) => sendCost('/api/pay/term/answer', { ...y, id: x.id, answer: 'approve' }), done: redraw, cancel });
      else whoField(reasonForm(host, { title: `Turn down the ${name}`, save: 'Turn it down', send: (y) => sendCost('/api/pay/term/answer', { ...y, id: x.id, answer: 'refuse' }), done: redraw, cancel }).who); }); });
  l.body.append(t);
  pageFoot({ basis: 'A newer line for the same driver replaces the older one from its month. Nothing is edited or deleted.', colophon: [countOf(d.terms.length, 'line'), 'Dubai time'] }, root);
}
