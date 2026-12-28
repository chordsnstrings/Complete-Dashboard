/* RECORD › ADVANCE LIMIT — the most a driver may owe the fleet, as a share of
   his Net Revenue.
   ─────────────────────────────────────────────────────────────────────
   A saved setting with a start date, never a number in the code: the operator
   (2026-09-21) said the percentage will change and who may change it will be
   given to a group later. Each change is a new row (sql/schema_v80.sql), so a
   decision taken in March still reads against March's limit.

   What was wrong on 2026-12-25: the page never said what the percentage is of,
   or over which days; one 40-word reason stood on it three times; and three
   panels measured the page's own inputs. The formula and a worked example are
   under the box now, over the last 90 days, the same rows as Finance ›
   Advances (api/driver_accounts.js); and Preview names the drivers who would
   be over the new limit. The 35% management described is printed as proposed
   and not saved: the page does not fill it in. */
import { el, esc, panel, note, loading, tableFrom, pageFoot, verdict as headline, money, countOf, plural, dateStr } from './ui.js';
import { fmt } from './charts.js';
import { api, currentGen, alive, sendOnce, saidBy } from './data.js';
import { driverLink, formLine, formLink, whyNot } from './money_parts.js';
import { pageBand, pageTiles, field, inputOf, recorderField, twoButtons } from './record_parts.js';
import { PROPOSED } from './advances.js';
import { dubaiDay } from './tz.js';

const pctOf = (v) => `${Number(v)}%`;
const EXAMPLE = 10000;

export async function renderPolicy(root) {
  root.innerHTML = '';
  const gen = currentGen();
  const top = el('div');
  const form = panel('Change the limit', 'A change adds a new limit. The earlier ones stay on record.', 'policy-form');
  const hist = panel('Limit history', null, 'policy-history');
  const ready = panel('What the limit needs to work', null, 'policy-needs');
  root.append(top, form.panel, hist.panel, ready.panel);
  loading(top);
  let last = null;
  drawForm();
  await refresh();
  pageFoot({ colophon: ['Every limit on record'] }, root);

  async function refresh() {
    const [d, book] = await Promise.all([api('/api/ledger/policy').catch(() => null), api('/api/ledger/advance-book').catch(() => null)]);
    if (!alive(gen)) return;
    top.innerHTML = ''; hist.body.innerHTML = ''; ready.body.innerHTML = '';
    if (!d) { top.append(note('The advance limit could not be read.', 'bad')); return; }
    const cur = d.current; const s = book?.summary; const n = book?.rows?.length;
    const b = pageBand(top, 'As of today');
    headline(b, cur ? { claim: `A driver may owe up to ${pctOf(cur.pct)} of his Net Revenue`, figure: pctOf(cur.pct), unit: 'current limit',
      sub: `Since ${dateStr(cur.effective_from)}, recorded by ${cur.set_by}. Nothing is blocked: a person still decides.` }
      : { claim: 'No advance limit is set', figure: '—', unit: 'current limit', sub: `Nobody is judged against a limit yet. ${PROPOSED}.` });
    if (cur?.note) top.append(el('p', 'cap pol-why', esc(`Reason given: ${cur.note}`)));
    pageTiles(b, [
      book ? { label: 'Drivers covered', value: fmt(n), hero: true, sub: 'with a trip, cash or an entry' } : { label: 'Drivers covered', hero: true, na: 'the advance book did not load' },
      book ? { label: 'Drivers that can be checked', value: `${fmt(s.measured)} of ${fmt(n)}`, sub: 'they have Net Revenue in the 90 days' } : null,
      book && cur ? { label: 'Drivers over the limit', value: fmt(s.over), sub: `of ${fmt(s.measured)} that can be checked` } : { label: 'Drivers over the limit', na: cur ? 'the advance book did not load' : 'no limit is set, so nobody is over one' },
      { label: 'Limit changes recorded', value: fmt(d.history.length), sub: d.history.length ? 'listed below' : 'none yet' },
    ]);
    const to = formLink('advances', 'See each driver against the limit');
    if (to) top.append(formLine(to));

    if (!d.history.length) hist.body.append(note('No limit has ever been saved.'));
    else {
      hist.body.append(tableFrom(d.history, [
        { label: 'Limit', key: 'pct', num: true, render: (r) => `<b>${esc(pctOf(r.pct))}</b>` },
        { label: 'Effective from', key: 'effective_from', render: (r) => esc(dateStr(r.effective_from)) },
        /* Three states: the newest row is not the one in force once a change
           is saved ahead of its date. */
        { label: 'Standing', key: 'in_force', render: (r) => (r.in_force ? '<span class="pill ok">in force</span>'
          : r.starts_later ? '<span class="pill warn">starts later</span>' : '<span class="dim">replaced</span>') },
        { label: 'Recorded by', key: 'set_by', render: (r) => esc(r.set_by) },
        { label: 'Recorded on', key: 'set_at', render: (r) => `<span class="dim">${esc(r.set_at ? dateStr(String(r.set_at).slice(0, 10)) : '—')}</span>` },
        { label: 'Reason', key: 'note', render: (r) => esc(r.note || '—') },
      ], { cards: true, cardLead: 'pct' }));
    }

    if (!book) { ready.body.append(note('The advance book could not be read, so this cannot be counted.', 'bad')); return; }
    const count = book.rows.filter((r) => r.cash_start?.basis === 'count').length;
    ready.body.append(tableFrom([
      { what: 'A limit is saved', have: cur ? `yes, ${pctOf(cur.pct)}` : 'no', next: cur ? '' : 'Use the form above.' },
      { what: 'Net Revenue in the last 90 days', have: `${fmt(s.measured)} of ${countOf(n, 'driver')}`, next: s.measured < n ? `Not known for ${whyNot(book.rows)}` : '' },
      { what: 'An opening cash count. Without one, Cash held by drivers starts 30 days ago', have: `${fmt(count)} of ${countOf(n, 'driver')}`, next: count < n ? formLink('opening', 'Enter opening cash balances') : '' },
      { what: 'Advances and deductions recorded', have: `${fmt(s.recorded)} of ${countOf(n, 'driver')}`, next: s.recorded < n ? formLink('advance', 'Record an advance or deduction') : '' },
    ], [
      { label: 'Needed', key: 'what' }, { label: 'In place', key: 'have' },
      { label: 'What to do', key: 'next', render: (r) => (/^<a/.test(r.next) ? r.next : esc(r.next || 'Nothing')) },
    ], { cards: true, cardLead: 'what' }));
  }

  function drawForm() {
    const f = el('div', 'depform'); form.body.append(f);
    const pct = inputOf('text'); pct.classList.add('depamount'); pct.inputMode = 'decimal'; pct.setAttribute('aria-label', 'Limit, % of Net Revenue');
    const box = el('span', 'ak-pct'); box.append(pct, el('span', 'ak-pct-u', '%'));
    field(f, 'Limit, % of Net Revenue', box);
    const how = el('div', 'depnote pol-how', 'Exposure = (Net owed + cash fares held) ÷ Net Revenue, last 90 days. Cash advanced is counted once, in Net owed.');
    const eg = el('div', 'depnote pol-eg');
    f.append(how, eg);
    const example = () => {
      const v = Number(String(pct.value).trim());
      const ok = pct.value.trim() && Number.isFinite(v) && v > 0 && v <= 100;
      eg.textContent = ok ? `Example: ${v}% of ${money(EXAMPLE)} Net Revenue = at most ${money(EXAMPLE * v / 100)}.`
        : `Example: 20% of ${money(EXAMPLE)} Net Revenue = at most ${money(EXAMPLE * 0.2)}.`;
    };
    example();
    const from = field(f, 'Effective from', inputOf('date', dubaiDay()), 'It can be an earlier day. The day it was typed is kept too.');
    const ok = field(f, 'Approved by', inputOf('text', '', 'Name of the person who decided'));
    const why = field(f, 'Reason', inputOf('text', '', 'Why the limit is changing'));
    const who = recorderField(f, { onChange: () => { last = null; ui.clear(); } });
    const ui = twoButtons(f, { preview: 'Preview affected drivers', save: 'Save new limit' });
    [pct, from, ok, why].forEach((i) => i.addEventListener('input', () => { last = null; ui.clear(); example(); }));
    const send = async (body, commit) => {
      let r;
      try { r = await sendOnce('/api/ledger/policy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, dry_run: !commit }) }); } catch (e) { return { error: e.message }; }
      const j = await r.json().catch(() => ({}));
      return r.ok && j.ok !== false ? j : { error: (j.refused || [saidBy(j, r.status)]).join(' ') };
    };
    ui.check.onclick = async () => {
      ui.clear();
      const miss = [!who() && 'Say who is recording this.', !pct.value.trim() && 'Type the limit.', !ok.value.trim() && 'Say who approved it.', why.value.trim().length < 3 && 'Give the reason.'].filter(Boolean);
      if (miss.length) { ui.say(miss.join(' ')); return; }
      const body = { pct: Number(pct.value.trim()), effective_from: from.value, set_by: who(), note: `${why.value.trim()} (approved by ${ok.value.trim()})` };
      loading(ui.verdict);
      const out = await send(body, false);
      ui.clear();
      if (out.error) { ui.say(out.error, 'bad'); return; }
      ui.sentence(out.sentence);
      drawOver(ui.verdict, out);
      ui.say('Nothing is saved yet.', 'ok');
      last = body; ui.commit.disabled = false;
    };
    ui.commit.onclick = async () => {
      if (!last) return;
      ui.commit.disabled = true;
      const out = await send(last, true);
      ui.clear();
      if (out.error) { ui.say(out.error, 'bad'); return; }
      ui.say(out.sentence, 'ok');
      pct.value = ''; why.value = ''; ok.value = ''; last = null; example();
      await refresh();
    };
  }
}

/* Who would be over the new limit, from the server's own preview. */
function drawOver(host, out) {
  const o = out.over;
  if (!o) return;
  if (out.not_measurable) host.append(note(`${countOf(out.not_measurable, 'driver')} cannot be checked: ${plural(out.not_measurable, 'he has', 'they have')} no Net Revenue in the last 90 days.`, 'warn'));
  if (!o.drivers.length) return;
  host.append(tableFrom(o.drivers, [
    { label: 'Driver', key: 'name', render: (r) => driverLink(r.person_id, r.name, 'money') },
    { label: 'Exposure', key: 'exposure_pct', num: true, render: (r) => `<b>${fmt(r.exposure_pct, 1)}%</b>` },
    { label: 'Net owed', key: 'net_owed', num: true, render: (r) => (r.net_owed == null ? '<span class="dim">none</span>' : esc(money(r.net_owed))) },
    { label: 'Cash held by driver', key: 'cash_held', num: true, render: (r) => esc(money(r.cash_held)) },
    { label: 'Net Revenue (90 days)', key: 'net_revenue', num: true, render: (r) => esc(money(r.net_revenue)) },
  ], { compact: true, cards: true, cardLead: 'name' }));
  if (o.count > o.drivers.length) host.append(el('p', 'cap', `The first ${fmt(o.drivers.length)} of ${fmt(o.count)} are shown.`));
}
