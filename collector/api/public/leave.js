/* DRIVERS › LEAVE — a dated record of who is away, and why.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.6 step 1 and decision "leave"; Stage 5. One
   line a driver and span of days. It does ONE thing to pay: the estimate of the
   month counts no work on these days (src/pay/project.js). It takes nothing off
   anybody's pay by itself; what unpaid leave costs a driver is not decided.
   Nothing is edited: a wrong line is undone with a reason and stays, crossed
   out in words. It names people, so it waits for the same switch as pay. */
import { el, esc, panel, note, tableFrom, glance, pageFoot, countOf, dayStr, entity } from './ui.js';
import { canDo } from './access.js';
import { whoField, input, choice, today } from './garage_ui.js';
import { sendCost, checkLine, reasonForm, personField, whoName, checksList, spanWords, mustRead, plainDays } from './cost_ui.js';
import { openUnder } from './recordcost.js';
import { again, askedMonth, begin, closedPage, lead, monthPick, none } from './pay_ui.js';

const mayLeave = () => canDo('drivers.categorise');
/* The months to look at: six back and three ahead, because leave is planned. */
const around = (now) => { const [y, m] = now.split('-').map(Number); const N = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return Array.from({ length: 10 }, (_, i) => { const d = new Date(`${y}-${String(m).padStart(2, '0')}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 3 - i); return { month: d.toISOString().slice(0, 10), name: `${N[d.getUTCMonth()]} ${d.getUTCFullYear()}` }; }); };

export async function renderLeave(root) {
  const m = askedMonth(); const at = await begin(root, `/api/pay/leave${m ? `?month=${m}` : ''}`, 'The leave list'); if (!at) return;
  const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Leave', shows: ['Who is away today, who goes next, and every day away of a month', 'The form to record leave or absence', 'What each line does to the month-end range of his pay'] }); return; }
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
  root.append(mustRead('The month-end range of his pay counts no work on these days. Nothing comes off anybody\u2019s pay by a line here: what unpaid leave costs a driver is not decided yet.', 'depnote'));
  pageFoot({ basis: 'Typed by a person. The platforms do not tell us who is on leave.', colophon: [d.month_name, countOf(d.rows.length, 'line'), 'Dubai time'] }, root);
}
/* The days of a line that fall in the month shown. */
const daysIn = (r, d) => { const a = r.from_day > d.from ? r.from_day : d.from; const b = r.to_day < d.to ? r.to_day : d.to; return b < a ? 0 : Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1; };
