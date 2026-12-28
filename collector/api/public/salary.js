/* RECORD › MONTHLY PAYROLL — one salary per driver per month.
   ─────────────────────────────────────────────────────────────────────
   RECORDED, NEVER CALCULATED. This page stores what the payroll decided. It
   works out no wage: sql/schema_v77.sql stores a pay basis with no rate on
   purpose, and the salary share printed here is the server's own division of
   two recorded figures (api/driver_accounts.js), never an input to anything.

   What was wrong on 2026-12-25: a lifetime of revenue stood beside one month's
   salary; the month had no total anywhere; an empty box printed "0.00", which
   reads as a salary of nought; and 323 "on the payroll" counted every record
   ever made, company accounts and people who left included. The list is now
   whoever was paid or drove this month or last, with everybody else counted
   under it and one box to add a name; revenue is Net Revenue of the same
   month; an empty box says "not entered"; and the month has its total.

   What this page covers: one entry per driver. A month's pay entered as one
   total for a fleet is a cost, recorded under Costs, and is not in this list.

   EVERY ROW IS CHECKED BEFORE ANY ROW IS SAVED. Preview runs the real save for
   each filled row and rolls it back; only then does Save turn on. */
import { el, esc, panel, note, loading, tableFrom, absenceBand, pageFoot, verdict as headline, money, countOf, plural, dateStr } from './ui.js';
import { fmt } from './charts.js';
import { api, currentGen, alive } from './data.js';
import { submitEntry, parseAmount, pooled, loadPeople, personRef } from './deposit_core.js';
import { catText, catWhyNot, catKey, CAT_KEY_LABEL } from './category.js';
import { driverLink, formLine, formLink, whyNot } from './money_parts.js';
import { pageBand, pageTiles, field, inputOf, recorderField, twoButtons } from './record_parts.js';
import { dubaiDay } from './tz.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const lastDay = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

export async function renderSalary(root) {
  root.innerHTML = '';
  const gen = currentGen();
  const top = el('div');
  const form = panel('Enter monthly payroll', 'Gross pay: salary, commission and allowances, before deductions.', 'salary');
  const grid = panel('Payroll', null, 'salary-grid');
  const tail = el('div');
  root.append(top, form.panel, grid.panel, sheetPreviewPanel(), tail);
  loading(top); loading(grid.body);

  const bar = el('div', 'depform'); form.body.append(bar);
  const month = field(bar, 'Month', inputOf('month', dubaiDay().slice(0, 7)));
  const who = recorderField(bar);
  const ui = twoButtons(form.body, { save: 'Save payroll' });
  const ded = formLink('advance', 'Record a deduction');
  if (ded) form.body.append(formLine(ded));
  /* An approved pay run writes the same line on the same account, so a second
     salary for that month is asked about here, and a month typed here is left out
     of the run. */
  const run = formLink('pay-run', 'Let the app work the month out: Pay run');
  if (run) form.body.append(formLine(run));
  /* One total a fleet is enough for Gross Profit; this page is one entry a
     driver (docs/MASTER-PLAN.md Stage 3). */
  const totals = formLink('monthly-totals', 'No names to hand? Type one total a fleet');
  if (totals) form.body.append(formLine(totals));

  let d = null; let people = []; let cells = new Map();
  const typed = () => [...cells.entries()].map(([i, box]) => ({ p: people[i], v: parseAmount(box.value), raw: box.value.trim() })).filter((r) => r.raw && r.p);

  async function draw() {
    const ym = month.value || dubaiDay().slice(0, 7);
    ui.clear();
    ui.commit.textContent = `Save ${MONTHS[Number(ym.slice(5, 7)) - 1]} payroll`;
    loading(grid.body);
    d = await api(`/api/ledger/payroll?month=${ym}`).catch((e) => ({ failed: e.message }));
    if (!alive(gen)) return;
    top.innerHTML = ''; grid.body.innerHTML = ''; tail.innerHTML = '';
    if (d.failed) { grid.body.append(note(`The payroll could not be read: ${d.failed}`, 'bad')); return; }
    people = d.rows.map((r) => ({ ...r }));
    drawTop(ym); drawGrid(ym); drawTail(ym);
  }

  function drawTop(ym) {
    const s = d.summary;
    const b = pageBand(top, monthName(ym));
    const figure = s.total == null ? null : money(s.total);
    headline(b, { claim: figure ? `${monthName(ym)} payroll: ${figure}` : `No salary recorded for ${monthName(ym)}`,
      figure: figure || '—', unit: 'gross pay', meta: `${countOf(s.recorded, 'driver')} paid`,
      sub: 'One entry per driver. A total entered for a whole fleet is not here.' });
    pageTiles(b, [
      { label: 'Drivers paid', value: `${fmt(s.recorded)} of ${fmt(people.length)}`, hero: true, sub: monthName(ym) },
      { label: monthName(d.last_month), ...(s.last_total == null ? { na: 'no salary is recorded for that month' }
        : { value: money(s.last_total), sub: countOf(s.last_recorded, 'driver') }) },
      { label: 'Net Revenue, same month', ...(s.net_revenue == null ? { na: 'no driver here has Net Revenue in this month' }
        : { value: money(s.net_revenue), sub: d.month_over ? 'the whole month' : `to ${dateStr(d.to)}` }) },
      { label: 'Salary share of Net Revenue', ...(s.salary_pct == null ? { na: 'it needs a salary and Net Revenue for the same driver' }
        : { value: `${fmt(s.salary_pct, 1)}%`, sub: `over ${countOf(s.salary_pct_over, 'driver')} with both` }) },
      { label: 'Salaries on record', ...(s.ever ? { value: fmt(s.ever), sub: `since ${monthName(s.first_month)}` } : { na: 'no salary has ever been recorded' }) },
    ], figure);
  }

  function drawGrid(ym) {
    grid.panel.querySelector('h3').textContent = `Payroll: ${monthName(ym)}`;
    const s = d.summary;
    if (s.recorded) grid.body.append(el('p', 'cap', `${esc(countOf(s.recorded, 'driver'))} ${plural(s.recorded, 'is', 'are')} already paid for this month. Those rows are locked.`));
    const pick = el('div', 'depfield pay-filter'); grid.body.append(catWhyNot(people) ? el('p', 'cap', `Each driver\u2019s category is ${catWhyNot(people)} here.`) : pick);
    const keys = [...new Set(people.map(catKey))];
    const cat = el('select', 'depinput pay-cat');
    cat.setAttribute('aria-label', 'Category');
    cat.innerHTML = `<option value="">All categories</option>${keys.map((k) => `<option value="${esc(k)}">${esc(CAT_KEY_LABEL[k] || 'No category')}</option>`).join('')}`;
    pick.append(cat);
    const holder = el('div'); grid.body.append(holder);
    drawRows(holder, ym);
    const hid = el('p', 'cap pay-hidden'); grid.body.append(hid);
    cat.onchange = () => {
      let kept = 0;
      holder.querySelectorAll('tbody tr').forEach((tr, i) => {
        tr.hidden = !!cat.value && catKey(people[i]) !== cat.value;
        if (tr.hidden && cells.get(i)?.value.trim()) kept += 1;
      });
      hid.textContent = kept ? `${countOf(kept, 'typed amount')} ${plural(kept, 'is', 'are')} hidden by this filter and will still be saved.` : '';
    };
    grid.body.append(addSomeone(holder, ym, cat));
    const n = d.not_listed || {};
    const left = [n.no_trip && `${countOf(n.no_trip, 'driver')} with no trip since ${dateStr(n.no_trip_since)}`, n.cancelled && `${countOf(n.cancelled, 'cancelled driver')}`].filter(Boolean);
    if (left.length) grid.body.append(el('p', 'cap', esc(`Not listed: ${left.join(' and ')}. Add one by name above.`)));
  }

  function drawRows(holder, ym) {
    const kept = new Map([...cells.entries()].map(([i, b]) => [i, b.value]));
    holder.innerHTML = ''; cells = new Map();
    /* A month with nobody in it (before the first trip, or an empty database)
       has no table, so there was no total cell to write into and the page
       ended in "Could not load this view" (review of 2026-12-25). */
    if (!people.length) { holder.append(note(`No driver had a trip or a salary in ${monthName(ym)}. Add one by name below.`)); return; }
    holder.append(tableFrom(people, [
      { label: 'Driver', key: 'name', render: (p) => driverLink(p.person_id, p.name)
        + (p.same_name ? ` <span class="dim">same name as ${p.same_name} other ${plural(p.same_name, 'record', 'records')}</span>` : '') },
      ...(catWhyNot(people) ? [] : [{ label: 'Category', key: 'subcategory', render: (p) => (p.added ? '<span class="dim">—</span>' : esc(catText(p))) }]),
      { label: 'Last trip', key: 'last_trip', render: (p) => (p.last_trip ? esc(dateStr(p.last_trip)) : '<span class="dim">none</span>') },
      { label: 'Net Revenue, this month', key: 'net_revenue', num: true,
        render: (p) => (p.net_revenue == null ? `<span class="dash" title="${esc(p.net_revenue_absent_reason || '')}">—</span>` : esc(money(p.net_revenue))) },
      { label: 'Last month’s salary', key: 'last_salary', num: true, render: (p) => (p.last_salary == null ? '<span class="dim">none</span>' : `<span class="dim">${esc(money(p.last_salary))}</span>`) },
      { label: 'Salary, AED', key: 'salary', num: true, render: (p) => (p.salary != null
        ? `<b>${esc(money(p.salary))}</b> <span class="pill ok">saved</span>`
        : `<input class="depinput salcell" inputmode="decimal" data-row="${people.indexOf(p)}" aria-label="Salary for ${esc(p.name)}" placeholder="not entered">`) },
      { label: 'Share of Net Revenue', key: 'salary_pct', num: true, render: (p) => (p.salary_pct == null ? '<span class="dim">—</span>' : `${fmt(p.salary_pct, 1)}%`) },
    ], { cards: true, cardLead: 'name', foot: { name: 'Total', net_revenue: esc(money(d.summary.net_revenue)), last_salary: esc(money(d.summary.last_total)),
      salary: '<b class="pay-total"></b>', /* Over the drivers who have both, not the two totals beside it: say so. */
      salary_pct: d.summary.salary_pct == null ? '—' : `${fmt(d.summary.salary_pct, 1)}%${d.summary.salary_pct_over < people.length
        ? ` <span class="dim">over ${countOf(d.summary.salary_pct_over, 'driver')}</span>` : ''}` } }));
    const totalAt = holder.querySelector('.pay-total');
    const total = () => {
      const now = typed().filter((r) => r.v != null).reduce((a, r) => a + r.v, 0);
      totalAt.textContent = money((d.summary.total || 0) + now);
    };
    holder.querySelectorAll('.salcell').forEach((box) => {
      const i = Number(box.dataset.row); cells.set(i, box);
      if (kept.has(i)) box.value = kept.get(i);
      box.oninput = () => { ui.clear(); total(); };
    });
    total();
  }

  /* A new hire's first record is often his first salary, and he may have no
     trip and no account yet: anybody on the books can be added by name. */
  function addSomeone(holder, ym, cat) {
    const w = el('div', 'depfield pay-add');
    const box = inputOf('search', '', 'Type a driver’s name');
    box.setAttribute('list', 'pay-people'); box.setAttribute('aria-label', 'Add a driver who is not listed');
    const dl = el('datalist'); dl.id = 'pay-people';
    w.append(el('label', 'deplabel', 'Add a driver who is not listed'), box, dl);
    let all = null;
    box.onfocus = async () => {
      if (all) return;
      all = new Map();
      const f = await loadPeople();
      const seen = new Map(); f.people.forEach((p) => seen.set(p.name, (seen.get(p.name) || 0) + 1));
      f.people.filter((p) => p.name && !people.some((x) => String(x.person_id) === String(p.person_id)))
        .forEach((p) => all.set(seen.get(p.name) > 1 ? `${p.name} (${p.ext_id ? `${p.platform || 'account'} ${p.ext_id}` : `person ${p.person_id}`})` : p.name, p));
      dl.innerHTML = [...all.keys()].map((t) => `<option value="${esc(t)}"></option>`).join('');
    };
    box.oninput = () => {
      const p = all?.get(box.value);
      if (!p) return;
      people.push({ person_id: p.person_id, platform: p.platform, ext_id: p.ext_id, name: p.name, added: true, salary: null, last_salary: null, net_revenue: null,
        net_revenue_absent_reason: 'he is not on this month’s list', salary_pct: null, same_name: 0 });
      all.delete(box.value); box.value = ''; cat.value = '';
      drawRows(holder, ym); cells.get(people.length - 1)?.focus();
    };
    return w;
  }

  function drawTail(ym) {
    const none = people.filter((p) => p.net_revenue == null).length;
    const nought = people.filter((p) => p.net_revenue === 0).length;
    const left = people.length - d.summary.recorded;
    const abs = el('div'); tail.append(abs);
    absenceBand(abs, [
      { label: 'Drivers with no salary yet', hl: true, fig: fmt(left), why: left ? `Listed above with an empty box for ${monthName(ym)}.` : people.length ? 'Every driver listed is paid for this month.' : 'No driver is listed for this month.' },
      { label: 'Drivers with no Net Revenue', fig: fmt(none + nought), why: none + nought ? `${whyNot(people, 'net_revenue', 'net_revenue_absent_reason')}${nought ? ` ${countOf(nought, 'driver')} came to exactly AED 0.00.` : ''}` : people.length ? 'Every driver listed has Net Revenue in this month.' : 'No driver is listed for this month.' },
      { label: 'What a salary should be', fig: null, none: 'Not worked out', why: 'This page stores what the payroll decided. It calculates no pay.' },
    ]);
    pageFoot({ colophon: [monthName(ym), countOf(people.length, 'driver'), d.summary.total == null ? 'no salary recorded' : `${money(d.summary.total)} gross pay`] }, tail);
  }

  const entryFor = (r, ym) => ({ ...personRef(r.p), person_name: r.p.name, type_code: 'salary', amount: r.v, settles_via: 'bank',
    effective_on: lastDay(ym), period_start: `${ym}-01`, period_end: lastDay(ym), entered_by: who(), note: `${ym} salary, all in` });

  ui.check.onclick = async () => {
    ui.clear();
    const ym = month.value; const rows = typed();
    if (!who()) { ui.say('Say who is recording this.'); return; }
    if (!rows.length) { ui.say('No amounts have been entered.'); return; }
    const bad = rows.filter((r) => r.v == null);
    if (bad.length) { ui.say(`${countOf(bad.length, 'amount')} could not be read: ${bad.map((r) => r.p.name).join(', ')}. Use digits and at most two decimals.`, 'bad'); return; }
    loading(ui.verdict);
    const out = await pooled(rows, (r) => submitEntry(entryFor(r, ym)));
    ui.clear();
    const no = out.map((o, k) => (o.error ? { name: rows[k].p.name, why: o.error } : null)).filter(Boolean);
    const ok = rows.filter((_, k) => !out[k].error);
    ui.sentence(`${ok.length} of ${rows.length} salaries can be saved for ${monthName(ym)}: ${money(ok.reduce((a, r) => a + r.v, 0))}.`);
    no.forEach((r) => ui.say(`${r.name}: ${r.why}`, 'bad'));
    ui.say('Nothing is saved yet.', 'ok');
    ui.commit.disabled = !ok.length;
  };
  ui.commit.onclick = async () => {
    ui.commit.disabled = true;
    const ym = month.value; const rows = typed().filter((r) => r.v != null);
    loading(ui.verdict);
    const out = await pooled(rows, (r) => submitEntry(entryFor(r, ym), { commit: true }));
    const no = out.map((o, k) => (o.error ? { name: rows[k].p.name, why: o.error } : null)).filter(Boolean);
    cells = new Map();
    await draw();
    ui.say(`${countOf(rows.length - no.length, 'salary', 'salaries')} saved for ${monthName(ym)}.`, no.length ? 'warn' : 'ok');
    no.forEach((r) => ui.say(`${r.name}: ${r.why}`, 'bad'));
  };
  month.onchange = () => { cells = new Map(); draw(); };
  await draw();
}

/* ── read a wage sheet: the classifier, with nothing behind it ──────────────
   src/salary/sheet.js decides which of the five wage-sheet families a workbook
   tab is, where its table starts, what period and company it states and which
   fleet it belongs to — and refuses where those signals disagree. The import
   it was built for waits on the operator's answers about payslips, so this
   panel is the classifier alone: choose a workbook, see what every tab was
   recognised as, or why it was refused. POST /api/wage-sheet/preview keeps
   nothing (api/wage_sheet_routes.js) and answers with no person in it — no
   name, no id, no amount — so this table has nothing to mask.

   Its own fetch rather than api(): every refusal arrives as a non-2xx with a
   reason in the body (400 not a workbook, 413 too large, 422 could not finish,
   429 one at a time, 504 too slow, 403 not your role), and api() would turn
   each into a bare error message. */
const FAMILY_LABEL = {
  'ecosine-payslip': 'Ecosine payslip',
  'working-sheet': 'Driver salary working sheet',
  'hotel-working': 'Hotel driver salary working sheet',
  'portal-wages': 'Portal wages export',
  'hotel-supervisors': 'Hotel supervisors’ salary sheet',
  unknown: 'none of the five known families',
};
const PERIOD_KIND = { month: 'the whole month', 'first-half': 'first half', 'second-half': 'second half', range: 'a stated range' };
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function sheetPreviewPanel() {
  const p = panel('Check a payroll sheet', 'It says which kind of sheet a workbook is. It saves nothing.', 'salary-sheet');
  const link = formLink('import-sheet', 'To save salaries from a spreadsheet, use Import a sheet');
  if (link) p.body.append(formLine(link));
  const form = el('div', 'depform');
  const file = el('input', 'depinput');
  file.type = 'file';
  file.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const go = el('button', 'btn', 'Read the workbook');
  go.type = 'button'; go.disabled = true;
  form.append(file, go);
  const out = el('div', 'stack');
  p.body.append(form, out);
  file.onchange = () => { out.innerHTML = ''; go.disabled = !(file.files && file.files[0]); };
  go.onclick = async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    go.disabled = true;
    loading(out);
    let body = null, status = 0;
    try {
      const r = await fetch(`/api/wage-sheet/preview?filename=${encodeURIComponent(f.name)}`,
        { method: 'POST', headers: { 'content-type': XLSX_TYPE }, body: await f.arrayBuffer() });
      status = r.status;
      try { body = await r.json(); } catch { body = null; }
    } catch (e) {
      body = { refusals: [`the workbook could not be sent: ${e.message}`] };
    }
    go.disabled = false;
    drawSheetPreview(out, body, status);
  };
  return p.panel;
}

function drawSheetPreview(out, b, status) {
  out.innerHTML = '';
  if (!b) { out.append(note(`The server answered ${status} with no reason.`, 'bad')); return; }
  /* A refusal of the request itself: not signed in, not this role, too large. */
  const top = [...(b.refusals || [])];
  if (!top.length && !b.sheets && (b.detail || b.error)) top.push(b.detail || b.error);
  if (b.note) out.append(note(b.note));
  if (!b.sheets || !b.sheets.length) {
    (top.length ? top : ['nothing in this workbook could be read']).forEach((t) => out.append(note(t, 'bad')));
    return;
  }
  top.forEach((t) => out.append(note(t, 'warn')));
  const ok = b.sheets.filter((s) => s.ok).length;
  out.append(el('p', 'cap', esc(`${b.filename || 'This workbook'}: ${fmt(b.sheets.length)} `
    + `tab${b.sheets.length === 1 ? '' : 's'} read, ${fmt(ok)} recognised cleanly, `
    + `${fmt(b.sheets.length - ok)} refused.`)));
  const dash = (why) => `<span class="ent-off" title="${esc(why)}">—</span>`;
  out.append(tableFrom(b.sheets, [
    { label: 'Tab', key: 'name', render: (s) => esc(s.name) + (s.state && s.state !== 'visible' ? ` <span class="dim">(${esc(s.state)})</span>` : '') },
    { label: 'Recognised as', key: 'family', render: (s) => esc(FAMILY_LABEL[s.family] || s.family || '—') },
    { label: 'Table starts', key: 'header_row', num: true,
      render: (s) => (s.header_row != null
        ? esc(`row ${s.header_row}${s.id_column ? `, “${s.id_header}” in ${s.id_column}` : ', no id column'}`)
        : dash('no header row was found on this tab')) },
    { label: 'Period', key: 'period',
      render: (s) => (s.period
        ? esc(`${s.period.from} to ${s.period.to} · ${PERIOD_KIND[s.period.kind] || s.period.kind}`)
        : dash(s.period_text ? `the period line reads “${s.period_text}”, which could not be understood` : 'the tab states no period')) },
    { label: 'Company line', key: 'company', render: (s) => (s.company ? esc(s.company) : dash('nothing in the first rows')) },
    { label: 'Fleet', key: 'fleet',
      render: (s) => (s.fleet
        ? esc(`${s.fleet} · from the ${String(s.fleet_basis || '').split('+').join(' and ')}`)
        : dash('no single fleet: see the refusal below')) },
    { label: 'Rows', key: 'rows', num: true,
      render: (s) => (s.rows != null ? fmt(s.rows) + (s.placeholder_rows ? ` <span class="dim">· ${fmt(s.placeholder_rows)} with no id</span>` : '') : '—') },
    { label: 'Verdict', key: 'ok', render: (s) => (s.ok ? '<span class="pill">readable</span>' : '<span class="pill">refused</span>') },
  ], { cards: true, cardLead: 'name' }));
  for (const s of b.sheets) {
    (s.refusals || []).forEach((t) => out.append(note(`${s.name}: ${t}`, 'bad')));
    (s.period?.anomalies || []).forEach((a) => out.append(note(`${s.name}: the period line says “${a.said}” — ${a.read}`, 'warn')));
  }
}
