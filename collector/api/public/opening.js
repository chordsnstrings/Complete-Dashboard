/* RECORD › OPENING CASH BALANCES — the cash each driver holds, counted once.
   ─────────────────────────────────────────────────────────────────────
   Everything else in the driver books is an event recorded as it happens. This
   is a count on a day, and a driver's cash held runs from it: cash fares since,
   plus advances, less card and hand-ins. No platform report can give it: none
   says what a driver handed back (measured 2026-09-21, docs/COVERAGE.md).

   What was wrong on 2026-12-25: 323 boxes each printed "0.00", which reads as
   counted and nothing there; the page led with AED 4,073,079.44, every cash
   fare since December 2024; a database table was named to the reader; and the
   list was alphabetical, with people who never took cash in it. An empty box
   now says "not counted" and a typed 0 is stored as counted, AED 0.00; the
   count leads, the 30-day figure stands beside the all-dates upper limit; the
   largest limit is first; and drivers with no cash fare are one line that
   opens.

   EACH ROW HAS ITS OWN DATE, filled from the top. A driver counted a day later
   is ordinary, and a day out moves which trips are counted since. */
import { el, esc, panel, note, loading, tableFrom, absenceBand, pageFoot, verdict as headline, money, countOf, plural, dateStr, dayField, dayFields } from './ui.js';
import { fmt } from './charts.js';
import { api, currentGen, alive } from './data.js';
import { ceiling, daysSince } from './ledger_ak.js';
import { submitEntry, parseAmount, pooled, loadPeople, personRef } from './deposit_core.js';
import { driverLink, heldText, formLine, formLink } from './money_parts.js';
import { pageBand, pageTiles, field, inputOf, recorderField, twoButtons } from './record_parts.js';
import { T } from './terms.js';
import { dubaiDay } from './tz.js';

const counted = (p) => p.owes?.cash_basis?.opening_on || null;
const limitOf = (p) => (p.owes?.cash_taken == null ? null : Number(p.owes.cash_taken));
const nameKey = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();

export async function renderOpening(root) {
  root.innerHTML = '';
  const gen = currentGen();
  const top = el('div');
  const form = panel('Enter the counts', 'Count the cash with each driver, then enter it in the list.', 'opening');
  const grid = panel('Drivers with cash fares', 'Not counted yet first, then by the upper limit.', 'opening-grid');
  const tail = el('div');
  root.append(top, form.panel, grid.panel, tail);
  loading(top); loading(grid.body);

  const bar = el('div', 'depform'); form.body.append(bar);
  const when = field(bar, 'Counted on', inputOf('date', dubaiDay()), 'It fills every row. A row can have its own date.');
  const who = recorderField(bar);
  const ui = twoButtons(form.body, { save: 'Save opening balances' });
  form.body.append(formLine(formLink('import-sheet', 'Bring the counts in from a spreadsheet')));

  const [d, held] = await Promise.all([loadPeople(), api('/api/money/cash-held').catch(() => null)]);
  if (!alive(gen)) return;
  top.innerHTML = ''; grid.body.innerHTML = '';
  if (!d.ok) { grid.body.append(note(d.error, 'bad')); return; }
  const now = new Map((held?.people || []).map((x) => [String(x.person_id), x]));
  const names = new Map();
  (d.people || []).forEach((p) => names.set(nameKey(p.name), (names.get(nameKey(p.name)) || 0) + 1));
  const people = (d.people || []).filter((p) => p.name)
    .map((p) => ({ ...p, held: now.get(String(p.person_id))?.with_driver ?? (held && !held.failed ? 0 : null), limit: limitOf(p), same: (names.get(nameKey(p.name)) || 1) - 1 }))
    .sort((a, b) => Number(!!counted(a)) - Number(!!counted(b)) || (b.limit ?? -1) - (a.limit ?? -1) || a.name.localeCompare(b.name));
  if (!d.exposure_ok) grid.body.append(note('The cash fares could not be read. The counts can still be entered.', 'warn'));

  drawTop(top, people, held);
  const amounts = new Map(); const dates = new Map();
  const withCash = people.filter((p) => p.limit != null || p.held > 0 || counted(p));
  const none = people.filter((p) => !withCash.includes(p));
  if (withCash.length) grid.body.append(rowsOf(withCash));
  else grid.body.append(note('No driver has a cash fare on record.'));
  if (none.length) {
    const f = el('details', 'fold opening-none');
    f.append(el('summary', '', `${countOf(none.length, 'driver')} with no cash fare on record`));
    let drawn = false;
    f.addEventListener('toggle', () => { if (f.open && !drawn) { drawn = true; f.append(rowsOf(none)); } });
    grid.body.append(f);
  }

  /* KEYED ON THE ROW, not on person_id: a driver with nothing recorded yet can
     have none, and every such row would share one cell. */
  function rowsOf(list) {
    const t = tableFrom(list, [
      { label: 'Driver', key: 'name', render: (p) => driverLink(p.person_id, p.name)
        + (p.same ? ` <span class="dim">same name as ${p.same} other ${plural(p.same, 'record', 'records')}</span>` : '') },
      { label: 'Last count', key: 'count', render: (p) => (counted(p)
        ? `${esc(money(p.owes.cash_basis.opening))} <span class="dim">${esc(dateStr(counted(p)))}</span>` : '<span class="dim">not counted</span>') },
      { label: 'Cash held by driver', key: 'held', num: true, render: (p) => (p.held == null ? '<span class="dim" title="the cash read did not load">\u2014</span>' : esc(money(p.held))) },
      { label: 'Upper limit (all dates)', key: 'limit', num: true, render: (p) => (p.limit == null ? '<span class="dim">no cash fare</span>'
        : `${esc(money(p.limit))}${p.owes.cash_taken_card == null && p.owes.cash_taken_card_absent_reason
          ? `<br><span class="dim" title="${esc(p.owes.cash_taken_card_absent_reason)}">card payments not known</span>` : ''}`) },
      { label: 'Cash fares since', key: 'from', render: (p) => (p.owes?.cash_taken_from ? esc(dateStr(p.owes.cash_taken_from)) : '<span class="dim">—</span>') },
      { label: 'Cash counted, AED', key: 'amt', num: true,
        render: (p) => `<input class="depinput opencell" inputmode="decimal" data-row="${people.indexOf(p)}" aria-label="Cash counted for ${esc(p.name)}" placeholder="not counted">` },
      { label: 'Count date', key: 'on', render: (p) => `<input class="depinput opendate" type="date" data-row="${people.indexOf(p)}" aria-label="Count date for ${esc(p.name)}">` },
    ], { cards: true, cardLead: 'name' });
    t.querySelectorAll('.opencell').forEach((i) => { amounts.set(Number(i.dataset.row), i); i.addEventListener('input', () => ui.clear()); });
    t.querySelectorAll('.opendate').forEach((i) => {
      i.value = when.value; dates.set(Number(i.dataset.row), i);
      i.addEventListener('input', () => { i.dataset.touched = '1'; ui.clear(); });
    });
    dayFields(t);
    return t;
  }
  /* Only the rows nobody has touched: a date typed for one driver stays. */
  when.onchange = () => { ui.clear(); dates.forEach((i) => { if (!i.dataset.touched) i.value = when.value; }); };

  const filled = () => [...amounts.entries()].map(([row, i]) => ({ p: people[row], v: parseAmount(i.value, { zero: true }), raw: i.value.trim(), on: dates.get(row)?.value })).filter((r) => r.raw && r.p);
  const entryFor = (r) => ({ ...personRef(r.p), person_name: r.p.name, type_code: 'cash_opening', amount: r.v, settles_via: 'none',
    effective_on: r.on, entered_by: who(), note: `counted on ${r.on}, stated by the accounts team` });

  async function run(commit) {
    ui.clear();
    const rows = filled();
    if (!who()) { ui.say('Say who is recording this.'); return; }
    if (!rows.length) { ui.say('No counts have been entered.'); return; }
    const bad = rows.filter((r) => r.v == null || !r.on);
    if (bad.length) { ui.say(`These need an amount and a date: ${bad.map((r) => r.p.name).join(', ')}.`, 'bad'); return; }
    loading(ui.verdict);
    const out = await pooled(rows, (r) => submitEntry(entryFor(r), { commit }));
    const no = out.map((o, k) => (o.error ? { name: rows[k].p.name, why: o.error } : null)).filter(Boolean);
    const ok = rows.filter((_, k) => !out[k].error);
    const nought = ok.filter((r) => r.v === 0).length;
    const total = `${money(ok.reduce((a, r) => a + r.v, 0))} in total${nought ? `, ${countOf(nought, 'driver')} counted at AED 0.00` : ''}`;
    if (commit) {
      await renderOpening(root);
      const line = root.querySelector('[data-panel="opening"] .depverdict');
      line?.append(note(`${countOf(ok.length, 'opening balance')} saved: ${total}.`, no.length ? 'warn' : 'ok'), ...no.map((x) => note(`${x.name}: ${x.why}`, 'bad')));
      return;
    }
    ui.clear();
    ui.sentence(`${ok.length} of ${rows.length} counts can be saved: ${total}.`);
    no.forEach((x) => ui.say(`${x.name}: ${x.why}`, 'bad'));
    ui.say('Nothing is saved yet. A new count takes the place of an older one.', 'ok');
    ui.commit.disabled = !ok.length;
  }
  ui.check.onclick = () => run(false);
  ui.commit.onclick = () => { ui.commit.disabled = true; run(true); };

  const left = people.filter((p) => !counted(p)).length;
  const abs = el('div'); tail.append(abs);
  absenceBand(abs, [
    { label: 'Drivers not counted', hl: true, fig: `${fmt(left)} of ${fmt(people.length)}`,
      why: left ? 'No platform reports cash handed back. Count it once and enter it here.' : people.length ? 'Every driver has an opening count.' : 'No driver is on record yet.' },
    ...(people.some((p) => p.same) ? [{ label: 'Records with the same name', fig: fmt(people.filter((p) => p.same).length),
      why: 'They may be one person. Settle them on Possible duplicates before counting.' }] : []),
  ]);
  pageFoot({ colophon: ['All dates', countOf(people.length, 'driver'), `${fmt(people.length - left)} counted`] }, tail);
}

function drawTop(host, people, held) {
  const c = ceiling(people.filter((p) => !counted(p)));
  const all = ceiling(people);
  const done = people.filter(counted).length;
  const cash = people.filter((p) => !counted(p) && p.limit != null).length;
  const b = pageBand(host, all.from ? `All dates (since ${dateStr(all.from)})` : 'All dates');
  headline(b, { claim: done ? `${fmt(done)} of ${countOf(people.length, 'driver')} counted` : 'No driver has been counted yet',
    figure: `${fmt(done)} of ${fmt(people.length)}`, unit: 'drivers counted',
    sub: done === people.length ? 'Each driver’s cash held runs from his count.' : 'Count the cash with each driver and enter it here.' });
  pageTiles(b, [
    { label: 'Drivers to count', value: fmt(people.length - done), hero: true, sub: `${fmt(cash)} of them ${plural(cash, 'has', 'have')} cash fares on record` },
    held ? { label: T.CASH_DRIVERS, value: heldText(held), sub: `${countOf(held.holders, 'driver')}, last 30 days or since a count` } : { label: T.CASH_DRIVERS, na: 'the cash read did not load' },
    c.n ? { label: 'Upper limit of cash held (all dates)', value: money(c.sum), sub: `${countOf(c.n, 'uncounted driver')}, hand-ins not taken off` }
      : { label: 'Upper limit of cash held (all dates)', na: 'no uncounted driver has a cash fare on record' },
    all.from ? { label: 'Cash fares on record since', value: dateStr(all.from), sub: countOf(daysSince(all.from), 'day') } : { label: 'Cash fares on record since', na: 'no cash fare is on record' },
  ]);
}
