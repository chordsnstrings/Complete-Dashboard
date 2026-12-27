/* DRIVERS › LEAVE — a dated record of who is away, and why.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.6 step 1 and decision "leave"; Stage 5. One
   line a driver and span of days. It does two things to pay: the estimate of the
   month counts no work on these days (src/pay/project.js), and a day of paid
   leave on a share, or without pay on a salary, is priced by a rule on Pay
   rules. Until the owner answers that rule the driver waits in the pay run.

   TWO TABS (Stage 10): who is away, and the days each driver has earned, taken
   and left. The second is the same record counted, never a second one.
   Nothing is edited: a wrong line is undone with a reason and stays, crossed
   out in words. It names people, so it waits for the same switch as pay. */
import { el, esc, panel, note, tableFrom, statement, glance, tabBar, pageFoot, countOf, dayStr, entity, fmt } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { whoField, input, choice, today } from './garage_ui.js';
import { sendCost, checkLine, reasonForm, personField, whoName, checksList, spanWords, mustRead, plainDays } from './cost_ui.js';
import { openUnder } from './recordcost.js';
import { again, askedMonth, begin, closedPage, lead, monthPick, none } from './pay_ui.js';

const mayLeave = () => canDo('drivers.categorise');
/* The months to look at: six back and three ahead, because leave is planned. */
const around = (now) => { const [y, m] = now.split('-').map(Number); const N = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return Array.from({ length: 10 }, (_, i) => { const d = new Date(`${y}-${String(m).padStart(2, '0')}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 3 - i); return { month: d.toISOString().slice(0, 10), name: `${N[d.getUTCMonth()]} ${d.getUTCFullYear()}` }; }); };

const TABS = [['away', 'Who is away'], ['days', 'Days earned and left']];
const tabsOf = (tab) => tabBar(TABS.map(([id, label]) => ({ id, label })), tab, (id) => href('leave', id === 'away' ? null : id));
export async function renderLeave(root, param = null) {
  if (param === 'days') { await renderDays(root); return; }
  const m = askedMonth(); const at = await begin(root, `/api/pay/leave${m ? `?month=${m}` : ''}`, 'The leave list'); if (!at) return;
  const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Leave', shows: ['Who is away today, who goes next, and every day away of a month', 'The form to record leave or absence', 'What each line does to the month-end range of his pay'] }); return; }
  root.append(tabsOf('away'));
  const redraw = again(() => renderLeave(root), root); const live = d.rows.filter((r) => !r.undone_by);
  const now = live.filter((r) => r.from_day <= d.today && r.to_day >= d.today); const soon = live.filter((r) => r.from_day > d.today).sort((a, b) => a.from_day.localeCompare(b.from_day));
  lead(vHost, { claim: d.month === `${d.today.slice(0, 7)}-01` ? (d.away_today ? `${countOf(d.away_today, 'driver')} ${d.away_today === 1 ? 'is' : 'are'} away today.` : 'No driver is recorded as away today.') : live.length ? `${countOf(d.people, 'driver')} ${d.people === 1 ? 'has' : 'have'} days away in ${d.month_name}.` : `No leave is recorded for ${d.month_name}.`,
    sub: 'Only what somebody recorded here. A driver who simply did not drive is not on this list.' });
  glance(tilesHost, [
    { key: 'lv-now', label: 'Away today', value: d.away_today, sub: now.length ? now.slice(0, 2).map((r) => `${r.name}, until ${dayStr(r.to_day)}`).join('; ') : 'nobody on record' },
    { key: 'lv-next', label: 'Next to go', value: soon[0] ? dayStr(soon[0].from_day) : null, na: soon[0] ? null : 'nobody is recorded ahead', sub: soon[0]?.name || null },
    { key: 'lv-month', label: `Days away in ${d.month_name}`, value: live.reduce((a, r) => a + daysIn(r, d), 0), sub: countOf(d.people, 'driver') },
  ]);
  const p = panel('Record leave or absence', null, 'leave-form'); root.append(p.panel);
  if (!mayLeave()) p.body.append(note('You can read the list. Recording leave needs another permission.'));
  else {
    const f = el('div', 'depform g-form'); p.body.append(f); const who = personField(f, 'Driver', { key: 'person' }); who.fill(); const kind = choice(f, 'What it is', d.kinds, { key: 'kind' });
    const g = el('div', 'g-grid'); f.append(g); const a = input(g, 'First day away', { type: 'date', value: today(), key: 'from' }); const b = input(g, 'Last day away', { type: 'date', value: today(), key: 'to' }); const n = input(f, 'Note, if there is one', { key: 'note', hint: 'Not the illness itself. Where the paper is kept is enough.' }); whoField(f);
    checkLine(f, { check: 'See what it will do', save: 'Save it', missing: () => [who.value ? null : 'Choose the driver.', kind.value ? null : 'Say what it is.', a.value && b.value ? (b.value < a.value ? 'The last day is before the first.' : null) : 'Choose both days.'].filter(Boolean),
      ask: (x) => sendCost('/api/pay/leave', { ...x, person_id: Number(who.value), kind: kind.value, from_day: a.value, to_day: b.value, note: n.value.trim() || null }), show: (box, o) => box.append(note(plainDays(o.sentence)), checksList(o.checks)), done: redraw });
  }
  monthPick(root, { ...d, months: around(d.today) }, 'leave');
  const l = panel(`Leave and absence in ${d.month_name}`, null, 'leave-list'); root.append(l.panel);
  if (!d.rows.length) l.body.append(note('Nothing is recorded for this month.'));
  else {
    const t = tableFrom(d.rows, [
      { label: 'Driver', key: 'name', render: (r) => entity('driver', r.ext_id, r.name) }, { label: 'What', key: 'label', render: (r) => esc(r.label) }, { label: 'Days', key: 'from_day', render: (r) => `${esc(spanWords(r.from_day, r.to_day))}<div class="dim" data-fx="keep">${esc(countOf(r.days, 'day'))}</div>` },
      { label: 'Note', key: 'note', render: (r) => (r.note ? esc(r.note) : none('none')) }, { label: 'Recorded by', key: 'entered_by', render: (r) => `${esc(whoName(r.entered_by))}<div class="dim" data-fx="keep">${esc(r.undone_by ? `undone by ${whoName(r.undone_by)}: ${r.undone_why}` : dayStr(r.entered_on))}</div>` },
      { label: 'Action', render: (r) => (r.undone_by ? none('undone') : mayLeave() ? `<div class="g-acts"><button type="button" class="btn g-act" data-do="undo" data-id="${r.id}">Undo</button></div>` : none('\u2014')) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'leave' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = d.rows.find((x) => String(x.id) === b.dataset.id);
      openUnder(t, b, (host, cancel) => whoField(reasonForm(host, { title: `Undo ${r.label.toLowerCase()} of ${r.name}, ${spanWords(r.from_day, r.to_day)}`, hint: 'The line stays on the list as undone. The estimate counts these days as working days again.', save: 'Undo it', send: (x) => sendCost('/api/pay/leave', { ...x, undo: r.id }), done: redraw, cancel }).who)); });
    l.body.append(t);
  }
  root.append(mustRead(`His expected pay for the month counts no work on these days. Two rules on <a class="lnk" href="${href('pay-rules')}">Pay rules</a> decide the money: what a day of paid leave pays a driver on a share, and what a day without pay takes off a salary. Until they are decided, a driver with such a day cannot be paid in the pay run.`, 'depnote'));
  pageFoot({ basis: 'Typed by a person. The platforms do not tell us who is on leave.', colophon: [d.month_name, countOf(d.rows.length, 'line'), 'Dubai time'] }, root);
}
/* The days of a line that fall in the month shown. */
const daysIn = (r, d) => { const a = r.from_day > d.from ? r.from_day : d.from; const b = r.to_day < d.to ? r.to_day : d.to; return b < a ? 0 : Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1; };

/* ── the days each driver has earned, taken and left ────────────────────── */
const d1 = (v) => fmt(v, 1);
async function renderDays(root) {
  const at = await begin(root, '/api/pay/leave/days', 'The leave days'); if (!at) return; const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Days earned and left', shows: ['The days of leave each driver has earned since he joined, taken, booked and left', 'Who has too little on file to be counted, and what is missing', 'The rule of the law it is counted by, with where it was read'] }); return; }
  root.append(tabsOf('days')); const t = d.totals; const R = d.rules; const lack = d.rows.filter((r) => r.missing.length); const over = d.rows.filter((r) => r.over_carry).length;
  lead(vHost, { claim: !t.people ? 'No driver is on the company\u2019s plans yet.' : t.known ? `${countOf(t.known, 'driver')} ${t.known === 1 ? 'has' : 'have'} ${d1(t.left)} days of leave left between them.` : `Nobody\u2019s leave can be counted yet: something is missing for all ${countOf(t.people, 'driver')}.`,
    sub: lack.length ? `${countOf(lack.length, 'driver')} ${lack.length === 1 ? 'is' : 'are'} not in that number. Each is named below with what is missing.` : null });
  glance(tilesHost, [
    { key: 'ld-left', label: 'Days left', value: t.known ? d1(t.left) : null, na: t.known ? null : 'nobody can be counted yet', sub: countOf(t.known, 'driver') },
    { key: 'ld-took', label: 'Days taken', value: t.known ? t.taken : null, na: t.known ? null : 'nobody can be counted yet', sub: `since ${dayStr(d.record_from)}, or since he joined` },
    { key: 'ld-none', label: 'Days without pay', value: t.known ? t.unpaid : null, na: t.known ? null : 'nobody can be counted yet', sub: 'they earn no leave' },
    { key: 'ld-miss', label: 'Drivers not counted', value: lack.length, sub: lack.length ? 'something is not on file' : t.people ? 'everybody is counted' : 'there is nobody to count', href: href('contracts') },
  ]);
  const p = panel('Each driver', `Days earned from the day he joined to today, ${dayStr(d.today)}.`, 'leave-days'); root.append(p.panel);
  const miss = () => none('missing');
  if (!d.rows.length) p.body.append(note('A driver comes on this list when HR sets his category.'));
  else p.body.append(tableFrom(d.rows, [
    { label: 'Driver', key: 'name', render: (r) => `${entity('driver', r.ext_id, r.name)}<div class="dim" data-fx="keep">${esc(r.joined ? `joined ${dayStr(r.joined)}` : '')}</div>${r.missing_words ? `<div class="dim" data-fx="keep">missing: ${esc(r.missing_words)}</div>` : ''}` },
    { label: 'Left today', key: 'left', num: true, render: (r) => (r.left == null ? miss(r) : `<b>${d1(r.left)}</b>${r.first_on ? `<div class="dim" data-fx="keep">earns from ${esc(dayStr(r.first_on))}</div>` : r.over_carry ? '<div class="dim" data-fx="keep">more than may be carried over</div>' : ''}`) },
    { label: 'Had left before', key: 'opening', num: true, sortValue: (r) => r.opening?.days ?? -1, render: (r) => (r.opening ? `${d1(r.opening.days)}<div class="dim" data-fx="keep">${esc(dayStr(r.opening.day))}</div>` : none(r.missing.length ? 'missing' : 'none')) },
    { label: 'Earned', key: 'earned', num: true, render: (r) => (r.earned == null ? none('missing') : d1(r.earned)) }, { label: 'Taken', key: 'taken', num: true, render: (r) => (r.taken == null ? none('missing') : fmt(r.taken)) },
    { label: 'Booked ahead', key: 'booked', num: true, render: (r) => (r.booked == null ? none('missing') : fmt(r.booked)) }, { label: 'Without pay', key: 'unpaid', num: true, render: (r) => (r.unpaid == null ? none('missing') : fmt(r.unpaid)) }, { label: 'Sick', key: 'sick', num: true, render: (r) => (r.sick == null ? none('missing') : fmt(r.sick)) },
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'leave-days' }));
  if (over) p.body.append(note(`${countOf(over, 'driver')} ${over === 1 ? 'has' : 'have'} more than ${fmt(R.year_days + R.carry)} days left. The law lets at most ${fmt(R.carry)} go into the next year.`, 'warn'));
  const o = panel('How it is counted', null, 'leave-rule'); root.append(o.panel);
  o.body.append(statement([{ label: 'After a year', value: `${fmt(R.year_days)} days a year`, note: 'By the day. Days without pay do not count' }, { label: 'In his first year', value: `${fmt(R.month_days)} days a month`, note: `Only after ${fmt(R.first_months)} months` }, { label: 'Into the next year', value: `at most ${fmt(R.carry)} days`, note: 'The app says when a driver is over. It takes no day away by itself' },
    { label: 'A day of leave, on a share', value: d.pay.decided ? 'decided' : 'not decided', note: d.pay.decided ? `It ${d.pay.now}` : `Open question for the owner: ${d.pay.ask} The law pays leave at the full wage` }, { label: 'A day without pay, on a salary', value: d.unpaid.decided ? 'decided' : 'not decided', note: d.unpaid.decided ? `It ${d.unpaid.now}` : `Open question for the owner: ${d.unpaid.ask}` }]));
  o.body.append(mustRead(`${d.confirmed?.whole ? `Confirmed by ${esc(d.confirmed.adviser)} on ${esc(dayStr(d.confirmed.confirmed_on))}.` : '<b>To be confirmed by the company\u2019s adviser.</b>'} Where each number was read is on <a class="lnk" href="${href('end-of-service', 'rules')}">the rules of leave and end of service</a>.`, 'depnote'));
  pageFoot({ basis: 'Counted from the day he joined and the leave recorded here. A line undone on the other tab counts for nothing.', colophon: [dayStr(d.today), countOf(t.people, 'driver'), 'Dubai time'] }, root);
}
