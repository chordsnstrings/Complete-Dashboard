/* FINANCE › ADVANCES — what each driver owes the fleet, and how that stands
   against the advance limit.
   ─────────────────────────────────────────────────────────────────────
   On 2026-12-25 this page led with AED 4,073,079.44 of cash fares, which is
   not an advance; showed two cash columns, no repayments, no net owed and no
   total; set a lifetime of earnings beside a limit meant for a period; and
   carried a form among its reports. It is a report now, over one answer
   (api/driver_accounts.js): net owed first, Net Revenue over the last 90 days,
   exposure with its formula beside it, and each driver's status. The form is
   Record › Advance or deduction.

   Exposure is the server's figure. Nothing here divides by a driver's revenue
   (test/ledger_ui.test.mjs): two sums of one ratio is how two pages come to
   name different people. */
import { el, esc, panel, note, loading, tableFrom, verdict, absenceBand, pageFoot, money, countOf, plural, dateStr } from './ui.js';
import { fmt } from './charts.js';
import { api, href, currentGen, alive } from './data.js';
import { catText } from './category.js';
import { heldText, driverLink, formLine, formLink, sinceCell } from './money_parts.js';
import { pageBand, pageTiles, entriesTable } from './record_parts.js';
import { T } from './terms.js';

const sum = (xs, k) => xs.reduce((a, x) => a + (Number(x[k]) || 0), 0);
export const PROPOSED = 'Proposed: 35% (not saved)';
const dash = (why) => `<span class="dash" title="${esc(why || '')}">—</span>`;
const STATUS = {
  over: '<span class="tag bad">Over the limit</span>',
  within: 'Within the limit',
  no_limit: '<span class="dim">No limit set</span>',
};

/* Why a driver has no exposure is the server's answer for him, and there is
   more than one: no trip at all is not a Yango statement that sent no fee. This
   page and Advance limit gave the first reason for everybody (review of
   2026-12-25). */
export const whyNot = (rows) => {
  const by = new Map();
  for (const r of rows) if (r.exposure_pct == null) by.set(r.exposure_absent_reason, (by.get(r.exposure_absent_reason) || 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${countOf(n, 'driver')}: ${w || 'the reason was not sent'}.`).join(' ');
};

export async function renderAdvances(root) {
  root.innerHTML = '';
  const gen = currentGen();
  loading(root);
  const [d, reg] = await Promise.all([
    api('/api/ledger/advance-book').catch((e) => ({ failed: e.message })),
    api('/api/ledger/entries').catch(() => null),
  ]);
  if (!alive(gen)) return;
  root.innerHTML = '';
  if (d.failed) { root.append(note(`The advance book could not be read: ${d.failed}`, 'bad')); return; }
  const s = d.summary; const rows = d.rows || [];
  const some = s.recorded > 0;

  const b = pageBand(root, `As of ${dateStr(d.as_of)}`);
  const figure = some ? money(s.net_owed) : null;
  verdict(b, some
    ? { claim: `Drivers owe the fleet ${figure}`, figure, unit: 'net owed', meta: countOf(s.recorded, 'driver'),
      tone: s.over ? 'warn' : null,
      sub: s.over ? `${countOf(s.over, 'driver')} ${plural(s.over, 'is', 'are')} over the advance limit.` : 'Advances and deductions, less what was repaid or written off.' }
    : { claim: 'No advance recorded for any driver', figure: '—', unit: 'net owed',
      sub: 'What drivers owe is not known until the first one is recorded.' });
  pageTiles(b, [
    { label: 'Drivers with an advance', value: fmt(s.recorded), hero: true, sub: some ? countOf(s.entries, 'entry', 'entries') : 'nothing recorded yet' },
    { label: T.CASH_DRIVERS, value: heldText(d.cash), to: href('settlement', 'cash'), who: false, sub: `${countOf(d.cash.holders, 'driver')}, last 30 days` },
    d.limit ? { label: 'Advance limit', value: `${d.limit.pct}%`, to: href('policy'), who: false, sub: `since ${dateStr(d.limit.effective_from)}, set by ${d.limit.set_by}` }
      : { label: 'Advance limit', value: 'Not set', to: href('policy'), who: false, sub: PROPOSED },
    d.limit ? { label: 'Drivers over the limit', value: fmt(s.over), sub: `of ${fmt(s.measured)} that can be checked` }
      : { label: 'Drivers over the limit', na: 'no limit is set, so nobody is over one' },
    { label: 'Drivers that can be checked', value: `${fmt(s.measured)} of ${fmt(rows.length)}`, sub: 'they have Net Revenue in the 90 days' },
  ], figure);

  const main = panel('What each driver owes', `Net Revenue is from ${dateStr(d.period.from)} to ${dateStr(d.period.to)}, before tips, tolls and refunds.`, 'advances');
  root.append(main.panel);
  main.body.append(el('p', 'cap exposure-how', 'Exposure = (Net owed + Cash held) ÷ Net Revenue. A cash advance is counted once.'));
  /* Four columns of dashes say nothing before the first entry: they appear
     with the first one, and the sentence above the table stands in for them. */
  const owed = (label, key, get = (r) => r[key]) => ({ label, key, num: true, sortValue: (r) => get(r) ?? -1,
    render: (r) => (get(r) == null ? '<span class="dim">none</span>' : esc(money(get(r)))) });
  if (!some) main.body.append(el('p', 'cap', 'No advance, deduction or repayment is recorded, so those columns are left out.'));
  main.body.append(tableFrom(rows, [
    { label: 'Driver', key: 'name', render: (r) => driverLink(r.person_id, r.name, 'money')
      + (r.same_name ? ` <span class="dim">same name as ${r.same_name} other ${plural(r.same_name, 'record', 'records')}</span>` : '') },
    { label: 'Category', key: 'subcategory', render: (r) => esc(catText(r)) },
    ...(some ? [owed('Advances', 'advances'), owed('Deductions', 'deductions'), owed('Repayments', 'repayments'),
      ...(s.written_off ? [owed('Written off', 'written_off')] : []),
      { label: 'Net owed', key: 'net_owed', num: true, sortValue: (r) => r.net_owed ?? -1,
        render: (r) => (r.net_owed == null ? '<span class="dim">none</span>' : `<b>${esc(money(r.net_owed))}</b>`) }] : []),
    { label: 'Cash held', key: 'cash_held', num: true, render: (r) => esc(money(r.cash_held)) },
    { label: 'Holding since', key: 'holding_since', render: (r) => sinceCell({ oldest_open_day: r.holding_since }) },
    { label: 'Net Revenue (90 days)', key: 'net_revenue', num: true, sortValue: (r) => r.net_revenue ?? -1,
      render: (r) => (r.net_revenue == null ? dash(r.net_revenue_absent_reason) : esc(money(r.net_revenue))) },
    { label: 'Exposure', key: 'exposure_pct', num: true, sortValue: (r) => r.exposure_pct ?? -1,
      render: (r) => (r.exposure_pct == null ? dash(r.exposure_absent_reason) : `${fmt(r.exposure_pct, 1)}%`) },
    { label: 'Status', key: 'status', render: (r) => STATUS[r.status] || `<span class="dim">${esc(`Not known: ${r.exposure_absent_reason}`)}</span>` },
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'advances', defaultSort: { key: some ? 'net_owed' : 'exposure_pct', dir: 'desc' },
    foot: { name: 'Total', advances: esc(money(s.advances)), deductions: esc(money(s.deductions)), repayments: esc(money(s.repayments)),
      written_off: esc(money(s.written_off)), net_owed: esc(money(s.net_owed)), cash_held: esc(money(d.cash.listed)),
      net_revenue: esc(money(sum(rows, 'net_revenue'))) } }));
  const out = rows.filter((r) => r.exposure_pct == null).length;
  main.body.append(el('p', 'cap', `${esc(d.not_listed ? `${countOf(d.not_listed, 'driver')} with no entry, no cash and no trip in 90 days ${plural(d.not_listed, 'is', 'are')} left out.` : 'Every driver on record is listed.')}`));
  const add = formLink('advance', 'Record an advance, deduction or repayment');
  if (add) main.body.append(formLine(add));

  const list = panel('Everything recorded', 'Newest first, with who recorded it and the receipt.', 'advance-register');
  root.append(list.panel);
  if (!reg?.entries) list.body.append(note('The entries could not be read.', 'bad'));
  else if (!reg.entries.length) list.body.append(note('Nothing has been recorded yet.'));
  else {
    if (reg.listed_why) list.body.append(note(reg.listed_why));
    list.body.append(entriesTable(reg.entries, { sortId: 'register' }));
    list.body.append(el('p', 'cap', 'Plus adds to what the driver owes. Minus reduces it.'));
  }

  const abs = el('div'); root.append(abs);
  absenceBand(abs, [
    some ? { label: 'Drivers with nothing recorded', hl: true, fig: fmt(rows.length - s.recorded), why: 'Nobody has recorded an advance for them. That is not the same as owing nothing.' }
      : { label: 'What drivers owe', hl: true, fig: null, none: 'Not recorded', why: `${s.net_owed_absent_reason}.` },
    { label: 'Exposure not known', fig: fmt(out), why: out ? whyNot(rows) : 'Every driver listed can be checked.' },
    d.limit ? null : { label: 'Advance limit', fig: null, none: 'Not set', why: 'Management described 35%. Save it on Advance limit to use it.' },
  ].filter(Boolean));
  pageFoot({ colophon: [`As of ${dateStr(d.as_of)}`, countOf(rows.length, 'driver'), some ? `${figure} net owed` : 'nothing recorded'] }, root);
}
