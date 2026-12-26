/* RECORD › PAYROLL AND SALIK TOTALS — the two totals Gross Profit waits for.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3; mockup new-record-monthly, 2026-12-25. One
   figure a fleet and month for what the drivers were paid, and one for Salik,
   until pay runs and Salik statements replace them. No names.

   WHERE THIS LEAVES THE MOCKUP. The mockup has one payroll box for the company;
   there is one a fleet here, because every line of the statement splits by
   fleet. And it saves at once: here pay always waits for a second person
   (COMPANY-SYSTEM-PLAN 6.2), so Gross Profit appears when he approves. */
import { el, esc, panel, note, loading, countOf, verdict, glance, glanceBand, statement, pageFoot } from './ui.js';
import { href } from './data.js';
import { T } from './terms.js';
import { whoField, input, digits, today } from './garage_ui.js';
import { read, asked, aed, monthName, lastDay, sendCost, proofField, mustRead, cap1, whoName, plainDays, checkLine, checksList, heading, mayRecordCost } from './cost_ui.js';
import { costTable } from './recordcost.js';

const LINE = { charging: T.CHARGING_COST, driver_pay: T.DRIVER_PAY, salik_paid: T.SALIK_PAID };
/* Charging is an upper limit even when every day is in: a session does not say
   whose wallet paid it. "Complete" alone said more than the Income Statement does. */
const stateNote = (l) => (l.state !== 'complete' ? l.state_text : l.at_most ? 'all sessions are in; at most, because a driver may have paid some' : 'complete');

export async function renderMonthlyTotals(root) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  const now = today(); const thisMonth = `${now.slice(0, 7)}-01`;
  const prev = new Date(Date.parse(`${thisMonth}T12:00:00Z`) - 864e5).toISOString().slice(0, 7);
  const A = asked(); const month = /^\d{4}-\d{2}-01$/.test(A.get('month') || '') ? A.get('month') : `${prev}-01`;
  let form; let miss; let book;
  try { [form, miss, book] = await Promise.all([read('/api/costs/form'), read(`/api/costs/missing?month=${month}`), read(`/api/costs/entries?month=${month}`)]); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The totals could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const redraw = async (out) => { await renderMonthlyTotals(root); if (out?.sentence) { const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); n.scrollIntoView({ block: 'center' }); } };
  const gaps = miss.gross;
  verdict(vHost, { claim: gaps.length ? `Two totals are enough for the first ${T.GROSS_PROFIT}: what you paid the drivers, and what Salik cost.`
    : `Everything ${T.GROSS_PROFIT} needs for ${monthName(month)} is in.` });
  tilesHost.innerHTML = '';
  const line = (k) => miss.lines.find((l) => l.key === k) || {};
  glance(tilesHost, ['charging', 'driver_pay', 'salik_paid'].map((k) => { const l = line(k);
    return { key: `m-${k}`, label: `${LINE[k]}, ${monthName(month)}`, value: l.value == null ? null : aed(-l.value), na: l.value == null ? cap1(l.state_text) : null, sub: l.value == null ? null : stateNote(l) }; }));

  const totals = book.entries.filter((e) => ['payroll_total', 'salik_total'].includes(e.category));
  const live = (c, f) => totals.find((e) => e.category === c && e.fleet_id === f && ['counts', 'waiting'].includes(e.state));
  const st = (f) => book.statements.find((s) => s.fleet_id === f && ['ok', 'waiting'].includes(s.status));

  const p = panel('The two totals', 'One figure a fleet, for one whole month. Names are not needed.', 'monthly-totals'); root.append(p.panel);
  const f = el('div', 'depform g-form'); p.body.append(f);
  const mi = input(f, 'Month', { type: 'month', value: month.slice(0, 7), max: prev, key: 'month', hint: 'A month can be typed once it is over.' });
  mi.onchange = () => { if (mi.value) location.hash = href('monthly-totals', null, null, { month: `${mi.value}-01` }); };
  const closed = Boolean(miss.closed);
  if (closed) f.append(note(`${monthName(month)} is closed. Nothing can be added to it.`, 'warn'));
  if (!mayRecordCost()) f.append(note('You can read the totals. Recording one needs another permission.'));
  else if (!closed) {
    const boxes = [];
    f.append(heading('Paid to drivers, all pay'));
    const g1 = el('div', 'g-grid'); f.append(g1);
    for (const x of form.fleets) {
      const held = live('payroll_total', x.id);
      if (held) { g1.append(kept(x.name, held)); continue; }
      const a = input(g1, `${x.name}: paid to its drivers (AED)`, { mode: 'decimal', key: `pay-${x.id}` }); const n = input(g1, `${x.name}: how many people`, { mode: 'numeric', key: `people-${x.id}` });
      boxes.push({ category: 'payroll_total', fleet_id: x.id, name: x.name, amount: a, people: n });
    }
    f.append(heading('Salik statement totals'));
    const g2 = el('div', 'g-grid'); f.append(g2);
    for (const x of form.fleets) {
      const held = live('salik_total', x.id); const s = st(x.id);
      if (held) { g2.append(kept(x.name, held)); continue; }
      if (s) { g2.append(mustRead(`${esc(x.name)}: the statement “${esc(s.file_name)}” is loaded, so no total is typed.`, 'depnote')); continue; }
      boxes.push({ category: 'salik_total', fleet_id: x.id, name: x.name, amount: input(g2, `${x.name}: Salik, as printed (AED)`, { mode: 'decimal', key: `salik-${x.id}` }) });
    }
    if (boxes.some((b) => b.category === 'salik_total')) g2.append(mustRead(`Have the statement as a file? <a class="lnk" href="${href('salik-statement')}">Load it instead</a>, and every crossing is kept.`, 'depnote g-wide'));
    if (boxes.length) {
      const paid = boxes.some((b) => b.category === 'payroll_total') ? input(f, 'Date the pay went out', { type: 'date', value: lastDay(month), max: now, key: 'paid_on' }) : null;
      const pic = proofField(f, { need: boxes.some((b) => b.category === 'salik_total'), hint: 'The pay sheet total or the Salik statement’s first page. A photo or a screenshot.' }); whoField(f);
      const typed = () => boxes.filter((b) => b.amount.value.trim());
      checkLine(f, { check: 'See what it will do', save: (o) => (o.saved.some((s) => s.needs_second) ? 'Save and send for approval' : 'Save the totals'),
        missing: () => { const t = typed(); return [t.length ? null : 'Type at least one total.', ...t.map((b) => (digits(b.amount.value) ? (b.people && !/^[1-9]\d*$/.test(b.people.value.trim()) ? `${b.name}: type how many people the pay covers.` : null) : `${b.name}: that is not an amount.`)),
          t.some((b) => b.category === 'salik_total') && !pic.has() ? 'Add a picture of the Salik statement, or say why there is none.' : null].filter(Boolean); },
        ask: async (m) => { const pr = await pic.send(); if (pr.error) return { ok: false, error: pr.error };
          return sendCost('/api/costs/monthly', { ...m, month, items: typed().map((b) => ({ category: b.category, fleet_id: b.fleet_id, amount: b.amount.value.trim(), people: b.people?.value.trim(), paid_on: b.category === 'payroll_total' ? paid?.value : null, ...pr })) }); },
        show: (box, o) => { box.append(heading('What saving this will do'), statement(o.saved.map((s) => ({ label: `${s.category === 'payroll_total' ? T.DRIVER_PAY : T.SALIK_PAID}, ${s.for}`, value: aed(s.amount), note: s.needs_second ? 'Counts once a second person approves it.' : 'Counts at once.' }))),
          heading(`${T.COST_OF_REVENUE}, ${monthName(month)}, after`), statement(o.cost_of_revenue.map((l) => ({ label: LINE[l.key], value: aed(l.value == null ? null : -l.value), na: l.value == null ? l.state_text : null, note: stateNote(l) }))),
          heading('Checked for you'), checksList(o.saved.flatMap((s) => s.checks.map((c) => ({ ...c, text: `${s.for}: ${c.text}` }))))); },
        done: redraw });
    } else f.append(note('Every total for this month is in.', 'ok'));
  }

  const need = panel(`What ${T.GROSS_PROFIT} for ${monthName(month)} still needs`, null, 'monthly-needs'); root.append(need.panel);
  if (!gaps.length) need.body.append(note('Nothing.', 'ok'));
  else { const ul = el('ul', 'c-checks'); ul.innerHTML = gaps.map((g) => `<li class="look" data-fx="keep">${esc(cap1(g.text))}</li>`).join(''); need.body.append(ul); }
  need.body.append(el('p', 'cap', `<a class="lnk" href="${href('missing', null, null, { month })}">What is missing</a> · <a class="lnk" href="${href('salary')}">Monthly payroll, one entry a driver</a>`));

  const l = panel(`Typed for ${monthName(month)}`, null, 'monthly-list'); root.append(l.panel);
  if (totals.length) l.body.append(costTable(totals, redraw)); else l.body.append(note('No total is typed for this month.'));
  pageFoot({ basis: 'A total is used for whole months only. When every driver has an entry on Monthly payroll, or a Salik statement covers the month, that is used instead and the two are never added.',
    colophon: [monthName(month), countOf(totals.length, 'total'), 'Dubai time'] }, root);
}
const kept = (name, e) => mustRead(`${esc(name)}: ${esc(aed(e.gross))} is in${e.people ? ` for ${esc(countOf(e.people, 'person', 'people'))}` : ''}, by ${esc(whoName(e.entered_by))}${e.state === 'waiting' ? '. It waits for a second person. Turn it down below' : '. Undo it below'} if it is wrong.`, 'depnote');
