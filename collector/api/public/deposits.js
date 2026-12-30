/* RECORD › CASH HAND-IN — the one form for cash a driver gives the office.
   ─────────────────────────────────────────────────────────────────────
   Until 2026-12-25 this page opened on the "ceiling on cash outstanding":
   every cash fare since December 2024, AED 4,073,079.44, with no hand-in ever
   taken off, while Where the money is said AED 168,782.23 for the same
   question. Its table was 323 rows whose Cash position and Exposure were all
   dashes, and Where the money is had a second copy of the form.

   Now: cash held is the one answer (api/cash_held.js, the last 30 days, with
   its start date); the list is who to collect from, longest first; Received
   fills the form; and the figure over all dates is the last tile, named as an
   upper limit. The form opens on a driver from any page:
   #deposits/p<person>/<amount>. The card-machine reconciliation is about the
   bank, not about a hand-in, so it is folded under its own dates. */
import { el, esc, panel, note, loading, tableFrom, verdict, absenceBand, pageFoot, money, countOf, plural, dateStr } from './ui.js';
import { fmt } from './charts.js';
import { api, state, personIdOf, currentGen, alive } from './data.js';
import { entryForm } from './entry_form.js';
import { ceiling } from './ledger_ak.js';
import { cardMachineFleet } from './card_panel.js';
import { cardReview } from './card_review.js';
import { loadPeople } from './deposit_core.js';
import { takenPanel } from './cashtaken.js';
import { lineFor, historyFailed } from './history.js';
import { heldText, heldFrom, takenWords, takenHtml, heldDays, sinceCell, lastHandIn, driverLink, formLine, formLink } from './money_parts.js';
import { pageBand, pageTiles, entriesTable, counted } from './record_parts.js';
import { T } from './terms.js';

/* Open stays open when the page draws itself again after a hand-in is saved. */
let CARD_OPEN = false;
const TYPES = [{ code: 'cash_deposit', label: 'Cash handed in', titled: true }];
const sum = (xs, k) => xs.reduce((a, x) => a + (Number(x[k]) || 0), 0);

export async function renderDeposits(root) {
  root.innerHTML = '';
  const gen = currentGen();
  const top = el('div'); root.append(top); loading(top);
  const form = panel('Record a hand-in', 'One entry for each time a driver hands cash over.', 'deposits');
  const list = panel('Who to collect from', 'The driver who has held cash longest is first.', 'deposit-list');
  const done = panel('Hand-ins recorded', null, 'deposit-done');
  /* It was the last thing inside a closed fold: nobody was told that a card
     payment waits for a name (RUN, M3). */
  const cards = panel('Card payments with no driver', 'Until somebody says whose they are, a driver seems to hold cash that the card has paid.', 'cards-no-driver');
  const tail = el('div');
  /* What Operations took and Accounts has not answered: first, because until it
     is accepted the driver is still asked for that cash (cashtaken.js). */
  const taken = el('div'); takenPanel(taken, { done: () => draw(true) });
  const many = el('p', 'cap'); many.dataset.fx = 'keep'; many.innerHTML = `Many drivers at once? ${formLink('cash-day', 'Open the cash of one day') || ''}`;
  root.append(taken, form.panel, list.panel, done.panel, cards.panel, tail);
  if (formLink('cash-day', 'x')) form.body.before(many);
  loading(cards.body); cardReview(cards.body);
  loading(form.body); loading(list.body); loading(done.body);
  const preset = { person_id: personIdOf(state.param), amount: Number(state.sub) || null };
  let ui = null;

  /* AFTER A SAVE THE SERVER IS READ, NOT THIS BROWSER'S COPY (`saved`). The copy is
     painted first and the page is drawn again when the answer differs (swr.js),
     and after a save it always differs: a second later the whole page began again,
     and what was saved, with its receipt, was gone before it was read
     (2026-12-30). */
  async function draw(saved = false) {
    const live = saved ? [{ method: 'GET' }] : [];
    const [held, folk, reg, hist] = await Promise.all([
      api('/api/money/cash-held', ...live).catch((e) => ({ failed: e.message })),
      loadPeople({ live }),
      api('/api/ledger/entries?type_code=cash_deposit', ...live).catch(() => null),
      /* The line under the all-dates limit, cut at each week's end
         (api/history_routes.js). */
      api('/api/history?page=deposits', ...live).catch(historyFailed),
    ]);
    if (!alive(gen)) return;
    const people = (folk.people || []).filter((p) => p.name);
    const holds = new Map((held.people || []).map((x) => [String(x.person_id), x]));
    drawTop(top, { held, people, reg, hist });
    drawForm(folk, people, holds);
    drawList(held, people);
    drawDone(reg);
    drawTail(held, people);
  }

  function drawForm(folk, people, holds) {
    if (ui) return;             // a second draw must not empty a half-filled form
    form.body.innerHTML = '';
    if (!folk.ok) { form.body.append(note(folk.error, 'bad')); return; }
    if (!people.length) { form.body.append(note('No driver is on record yet, so there is nobody to record against.', 'warn')); return; }
    ui = entryForm(form.body, { types: TYPES, people, settlesVia: 'cash', onSaved: () => draw(true),
      preset: preset.person_id ? preset : null,
      about: (p) => {
        const x = holds.get(String(p.person_id));
        return x && x.with_driver > 0 ? `He holds at most ${money(x.with_driver)}, since ${dateStr(x.oldest_open_day)}.${x.taken ? ` ${takenWords(x.taken)}.` : ''}`
          : 'No cash fares from the last 30 days are in his hands.';
      } });
  }

  function drawList(held, people) {
    list.body.innerHTML = '';
    if (held.failed) { list.body.append(note(`Cash held by drivers could not be read: ${held.failed}`, 'bad')); return; }
    const owes = new Map(people.filter((p) => p.person_id != null).map((p) => [String(p.person_id), p.owes]));
    const rows = (held.people || []).filter((x) => x.with_driver > 0).map((x) => ({ ...x, limit: owes.get(String(x.person_id))?.cash_taken ?? null }));
    if (!rows.length) { list.body.append(note('No driver holds cash from the last 30 days.', 'ok')); return; }
    const stale = held.stale?.days ?? 3;
    /* Drawn only when the ledger read knows it for somebody: a column of dashes
       tells the reader nothing. */
    const limits = rows.some((r) => r.limit != null);
    list.body.append(tableFrom(rows, [
      { label: 'Driver', key: 'name', render: (r) => driverLink(r.person_id, r.name, 'money') },
      { label: 'Still held', key: 'with_driver', num: true, render: (r) => `<b>${esc(money(r.with_driver))}</b>${takenHtml(r.taken)}` },
      { label: 'Holding since', key: 'oldest_open_day', render: sinceCell },
      { label: 'Days held', key: 'days_held', num: true, render: (r) => heldDays(r, stale) },
      { label: 'Last hand-in', key: 'last_hand_in', sortValue: (r) => r.last_hand_in?.on || '', render: lastHandIn },
      { label: 'Fleet', key: 'fleet_id', render: (r) => esc(r.fleet_id ? r.fleet_id[0].toUpperCase() + r.fleet_id.slice(1) : '—') },
      limits ? { label: 'Upper limit (all dates)', key: 'limit', num: true, render: (r) => (r.limit == null ? '<span class="dim">—</span>' : `<span class="dim">${esc(money(r.limit))}</span>`) } : null,
      { label: 'Record', render: (r) => `<button class="btn btn-sm dep-recv" type="button" data-pid="${esc(r.person_id)}" data-amt="${esc(r.with_driver)}">Received</button>` },
    ].filter(Boolean), { sortable: true, sortId: 'deposits', defaultSort: { key: 'days_held', dir: 'desc' }, cards: true, cardLead: 'name',
      foot: { name: 'Total', with_driver: esc(money(sum(rows, 'with_driver'))), limit: limits ? `<span class="dim">${esc(money(sum(rows, 'limit')))}</span>` : '—' } }));
    if (limits) list.body.append(el('p', 'cap', `Upper limit is every cash fare since ${esc(dateStr(ceiling(people).from))}, less card. It is not a balance.`));
    list.body.querySelectorAll('.dep-recv').forEach((b) => {
      b.onclick = () => {
        ui?.set({ person_id: b.dataset.pid, amount: b.dataset.amt });
        form.panel.scrollIntoView({ block: 'start' });
      };
    });
  }

  function drawDone(reg) {
    done.body.innerHTML = '';
    if (!reg?.entries) { done.body.append(note('The hand-ins recorded could not be read.', 'bad')); return; }
    const rows = reg.entries.filter((e) => e.type_code === 'cash_deposit');
    if (!rows.length) { done.body.append(note('No hand-in has been recorded yet. The form above records the first.')); return; }
    if (reg.listed_why) done.body.append(note(reg.listed_why));
    const real = rows.filter(counted);
    done.body.append(entriesTable(rows, { kinds: false, day: 'Date received', signed: false, sortId: 'handins',
      foot: { effective_on: 'Total', amount: esc(money(real.reduce((a, e) => a + Math.abs(Number(e.amount) || 0), 0))) } }));
  }

  function drawTail(held, people) {
    tail.innerHTML = '';
    const fold = el('details', 'fold'); tail.append(fold);
    fold.open = CARD_OPEN;
    const head = el('summary', '', 'Card-machine reconciliation (Network International)');
    const body = el('div', 'stack');
    fold.append(head, body);
    api('/api/card/summary').then((s) => {
      if (s?.covers_from) head.textContent = `Card-machine reconciliation (Network International), ${dateStr(s.covers_from)} to ${dateStr(s.covers_to)}`;
    }).catch(() => {});
    let drawn = false;
    const show = () => {
      CARD_OPEN = fold.open;
      if (!fold.open || drawn) return;
      drawn = true; loading(body);
      cardMachineFleet(body).catch((e) => { body.innerHTML = ''; body.append(note(`The card payments could not be drawn: ${e.message}`, 'bad')); });
    };
    fold.addEventListener('toggle', show);
    if (fold.open) show();
    const counted = held.counted || 0;   // the same answer Cash held by drivers prints
    const abs = el('div'); tail.append(abs);
    absenceBand(abs, [
      { label: 'Cash held by drivers before the first day', hl: true, fig: null, none: 'Not known',
        why: `${counted ? `${countOf(counted, 'driver')} ${plural(counted, 'has', 'have')} an opening count. Enter the rest` : 'No driver has an opening count yet. Enter one'} on Opening cash balances.` },
      { label: 'Cash on no driver’s name', fig: held.failed ? null : money(held.unplaced_cash || 0), none: 'Not known',
        why: held.unplaced_cash ? 'Taken on platform accounts no driver is linked to. It is in the total.' : 'All of it is on a named driver.' },
    ]);
    const add = formLink('opening', 'Enter opening cash balances');
    if (add) tail.append(formLine(add));
    pageFoot({ colophon: [held.failed ? null : `${dateStr(held.from)} to ${dateStr(held.to)}`, held.failed ? null : countOf(held.holders, 'driver')].filter(Boolean) }, tail);
  }

  await draw();
}

function drawTop(host, { held, people, reg, hist }) {
  host.innerHTML = '';
  const b = pageBand(host, held.failed ? null : `${dateStr(held.from)} to ${dateStr(held.to)}`);
  const c = ceiling(people);
  const n = reg?.totals ? reg.totals.standing ?? reg.totals.rows : null;
  const handed = (reg?.entries || []).filter((e) => e.type_code === 'cash_deposit' && counted(e))
    .reduce((a, e) => a + Math.abs(Number(e.amount) || 0), 0);
  const figure = held.failed ? null : money(held.value);
  if (held.failed) verdict(b, { claim: 'Cash held by drivers could not be read' });
  else {
    verdict(b, { claim: held.value > 0 ? `Drivers hold ${heldText(held)} in cash` : 'No driver holds cash from the last 30 days',
      figure, unit: held.at_most ? 'at most' : 'held by drivers', meta: countOf(held.holders, 'driver'),
      tone: held.stale?.drivers ? 'warn' : null, sub: heldFrom(held) });
  }
  pageTiles(b, [
    held.failed ? { label: T.CASH_DRIVERS, na: 'the cash read did not load' }
      : { label: `Held over ${held.stale?.days ?? 3} days`, value: money(held.stale?.amount || 0), hero: true, sub: countOf(held.stale?.drivers || 0, 'driver') },
    held.oldest ? { label: 'Oldest cash not handed in', value: dateStr(held.oldest.on), sub: `${countOf(held.oldest.days, 'day')} ago` } : null,
    n == null ? { label: 'Hand-ins recorded', na: 'the list of hand-ins did not load' }
      : { label: 'Hand-ins recorded', value: fmt(n), sub: n ? money(handed) : 'none yet' },
    c.n ? { label: 'Drivers with a cash fare (all dates)', value: fmt(c.n), sub: `${fmt(c.none)} have none on record`, ...lineFor(hist, 'cash_carriers') }
      : { label: 'Drivers with a cash fare (all dates)', na: 'no cash fare is on record for anyone here' },
    c.n ? { label: 'Upper limit of cash held (all dates)', value: money(c.sum), sub: `since ${dateStr(c.from)}, not a balance`, ...lineFor(hist, 'cash_ceiling') }
      : { label: 'Upper limit of cash held (all dates)', na: 'no cash fare is on record for anyone here' },
  ], figure);
}
