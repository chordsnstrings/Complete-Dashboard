/* ONE DRIVER'S CASH POSITION — where their Net Revenue is, what they hold,
   what they owe, and every entry that made it so.
   ─────────────────────────────────────────────────────────────────────────
   The operator's sixth requirement, in their words: "All advance repayment
   will be logged into the system in the drivers page preferrably in a new tab
   within the driver profile page - for repayment amount or any disbursement
   they HAVE to upload an image."

   So this is that tab. Everything else in the money section answers about the
   fleet and lets you filter to a person; this answers about the person and
   never about anybody else. That is a different page, not a filtered view of
   the same one: a supervisor opens it holding one question — can this driver
   take another advance, and what have they already had.

   ── ADDRESSED BY AN ACCOUNT, KEYED ON A PERSON ───────────────────────────
   Every driver page in this product is reached by a PROVIDER account id,
   because that is what a link from a trip, a payout or the roster carries.
   This ledger keys on a person. api/ledger_routes.js resolves the one to the
   other READ-ONLY — opening somebody's page must never create their ledger
   record, or a fleet browsed end to end would mint four hundred people who
   have never had a dirham recorded against them, and every figure on every
   money page would then be counted over a population that looking created.

   ── THE ABSENCE HERE IS A REAL ANSWER ────────────────────────────────────
   Most drivers have no ledger record at all, and will until somebody records
   something. That renders as a sentence saying so — not as an empty table,
   which reads as a failure, and not as AED 0.00, which is a claim. The house
   rule this dashboard exists to uphold, on the page where it is easiest to
   break: a balance of zero and no record are different facts and a driver can
   be refused an advance over the difference.

   ── AND THE PROOF COLUMN HAS THREE STATES ────────────────────────────────
   A receipt still held, one held until a date and since removed, and a type
   that never has one because it records a decision or a period figure.
   Retention is twelve months and the entry is permanent, so collapsing those
   makes an expired photograph read as an entry nobody ever documented. */
import { el, esc, panel, loading, tableFrom, statement, countOf, glance, glanceBand, verdict, pageFoot, dtStr, dateStr, dayStr, fmt, money, chanChip, entity } from './ui.js';
import { api, qAll, href, personAddr, windowLabel, windowNote } from './data.js';
import { cardMachineDriver } from './card_panel.js';
import { canCorrect, correctionMark, correctForm } from './correct_entry.js';
import { canOpenView, hides } from './access.js';
import { say, readDriverMoney, drawIncome, drawWhere, placesTable } from './drivermoney.js';
import { moneyTile } from './earnglance.js';
import { T, areaName } from './terms.js';

/* FOUR proof states, in one cell, said in words on hover rather than encoded
   in a colour — and the cell links only where the product will actually serve
   the file.
   ─────────────────────────────────────────────────────────────────────────
   `held` used to mean "a receipt row exists", which is true of one PAST ITS
   RETENTION, so this cell rendered a live "photograph" link that
   GET /api/ledger/receipt/:sha answers 410 (api/ledger_routes.js:1037). It now
   means "the photograph is there AND this system will serve it", so the four
   states fall out of it: served, held-until-a-date-and-now-refused, recorded
   by digest but never stored, and never attached at all. Each carries its own
   sentence from the route; this cell invents none of them. */
function proofCell(e) {
  if (e.receipt?.held) {
    return `<a class="lnk" href="/api/ledger/receipt/${esc(e.receipt.sha256)}" target="_blank" `
      + `rel="noopener">photograph</a>`;
  }
  return `<span class="dash" title="${esc(e.receipt?.absent_reason
    || 'no photograph is attached to this entry')}">—</span>`;
}

const dash = (why) => `<span class="dash" title="${esc(why || 'not measured')}">\u2014</span>`;
const n = (v, why) => (v == null ? dash(why) : esc(money(v)));

/* ── cash, day by day ─────────────────────────────────────────────────────
   What came in, what went out, and what the driver held at the end of each
   day, with a total under the flows and the last balance under the running
   column (a balance is not added up). */
function cashDays(host, S) {
  host.innerHTML = '';
  const days = (S?.days || []).slice().reverse();
  if (!days.length) { host.append(say('No cash trip, advance or hand-in in these dates.')); return; }
  const pl = S.places || {};
  const sum = (k) => { const v = days.filter((d) => d[k] != null); return v.length ? v.reduce((a, d) => a + Number(d[k]), 0) : null; };
  const adv = days.some((r) => Number(r.advanced)); const kept = days.some((r) => Number(r.kept));
  host.append(tableFrom(days, [
    { label: 'Day', key: 'day', render: (r) => esc(dayStr(r.day)) },
    { label: 'Cash trips', key: 'cash_trips', num: true },
    { label: T.CASH_FARES, key: 'collected', num: true, render: (r) => n(r.collected || 0) },
    ...(adv ? [{ label: 'Cash advanced', key: 'advanced', num: true, render: (r) => n(r.advanced || 0) }] : []),
    ...(kept ? [{ label: 'Kept as an advance', key: 'kept', num: true, render: (r) => n(r.kept || 0) }] : []),
    { label: 'Paid by card', key: 'paid_by_card', num: true, render: (r) => n(r.paid_by_card, 'the card payments of this day are not split yet') },
    { label: 'Handed in', key: 'handed_in', num: true, render: (r) => n(r.handed_in, 'no hand-in recorded this day') },
    { label: `${T.CASH_DRIVER}, end of day`, key: 'with_driver', num: true, render: (r) => (r.with_driver == null ? dash('before the day this driver was counted') : `<b>${n(r.with_driver)}</b>`) },
  ], { compact: true, foot: { day: `Total, all ${countOf(days.length, 'day')}`, cash_trips: fmt(sum('cash_trips')), collected: n(sum('collected')), advanced: n(sum('advanced')), kept: n(sum('kept')), paid_by_card: n(sum('paid_by_card'), 'not split yet'),
    handed_in: n(sum('handed_in'), 'no hand-in recorded'), with_driver: '' } }));
  host.append(el('p', 'cap', pl.driver?.start_basis === 'count'
    ? `Counted from ${esc(money(pl.driver.opening))} on ${esc(dateStr(pl.driver.start_on))}.`
    : `Counted from ${esc(dateStr(pl.driver?.start_on || S.from))}. Cash held before that day is not in it: this driver has no opening count.`));
}

/* ── advances and exposure ────────────────────────────────────────────────
   One statement from the advance book. Five absent tiles and two paragraphs
   stood here for a driver with nothing recorded, with the names of database
   tables in them (the UI audit, driver-money 1); that is one line now. */
function advances(host, book, prof) {
  host.innerHTML = '';
  const a = book?.rows?.[0];
  const id = prof?.person_id != null ? personAddr(prof.person_id) : null;
  if (!book) { host.append(say('The advances could not be read just now. That says nothing about what this driver owes.', 'bad')); return; }
  const link = id && canOpenView('advance') ? ` <a class="lnk" href="#advance/${esc(id)}">Record an advance or a deduction</a>` : '';
  const line = (html) => { const p = el('p', 'cap'); p.dataset.fx = 'keep'; p.innerHTML = html; host.append(p); };
  if (!a || (a.net_owed == null && !a.net_revenue)) { line(`No advance, deduction or repayment is recorded for this driver. That is not a balance of zero: nobody has written one down.${link}`); return; }
  const lim = book.limit;
  const start = a.cash_start;
  host.append(statement([
    ...(a.net_owed == null ? [{ label: 'Net owed', na: 'no advance or deduction is recorded. That is not a balance of zero' }] : [
      { label: 'Advances', value: money(a.advances) }, { label: 'Deductions', value: money(a.deductions) },
      a.repayments ? { label: 'Less repaid', value: money(-a.repayments) } : null, a.written_off ? { label: 'Less written off', value: money(-a.written_off) } : null,
      { label: 'Net owed', value: money(a.net_owed), kind: 'sub' }]),
    { label: T.CASH_DRIVER, value: `${book.cash?.at_most ? 'at most ' : ''}${money(a.cash_held || 0)}`,
      note: start?.basis === 'count' ? `since the count on ${dateStr(start.on)}` : start?.on ? `cash since ${dateStr(start.on)}: no opening count` : 'over the last 30 days: no opening count' },
    /* The part the sum below divides. Cash held was the only line, and with an
       advance inside it the printed sum gave 11.5% under a figure of 9.8%. */
    a.fares_held == null ? null : { label: 'Of it, cash fares', value: money(a.fares_held), note: 'the rest is cash advanced' },
    a.net_revenue == null ? { label: `${T.NET_REVENUE}, last 90 days`, na: a.net_revenue_absent_reason } : { label: `${T.NET_REVENUE}, last 90 days`, value: money(a.net_revenue), note: 'the same Net Revenue as above, over 90 days' },
    a.exposure_pct == null ? { label: 'Exposure', na: a.exposure_absent_reason, kind: 'total' }
      : { label: 'Exposure', value: `${a.exposure_pct}%`, kind: 'total', note: !lim ? 'no advance limit is set' : a.status === 'over' ? `over the ${lim.pct}% limit` : `within the ${lim.pct}% limit` },
  ]));
  line(`Exposure = (Net owed + cash fares held) \u00f7 Net Revenue, last 90 days. Cash advanced is counted once, in Net owed.${lim ? ` The limit is ${esc(String(lim.pct))}%, since ${esc(dateStr(lim.effective_from))}.` : ''}${link}`);
}

/* THE CHARGING WALLET — PowerDrive, linked to this person.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-11-03: "show charging wallet balance for the drivers that
   we have … we need to be very precise". A POSITION like the tiles above it:
   what the wallet holds as of PowerDrive's last read, whatever the toolbar
   says, so it is read through a bare api() and its thirty days are its own.
   A wallet is linked to a PERSON (api/charging_routes.js), never to one
   platform account, so an account nobody has placed on a person cannot have
   one — and says so, instead of reading AED 0. A driver on the company's
   fleet wallet charges against what is left of its limit, not their own
   balance; both are shown and the first is named. */
const PD_BASIS = { session_plate: 'its own plate', only_car: 'the only car driven within 12 hours', nearest_trip: 'the nearest booking',
  no_trip: 'no car driven within 12 hours', no_link: 'not linked' };
async function chargingWallet(host, prof) {
  host.innerHTML = '';
  if (prof?.person_id == null) {
    host.append(say('No charging wallet can be shown: this account is not placed on a person, and a PowerDrive wallet is linked to a person.', 'warn'));
    return;
  }
  let c;
  try { c = await api(`/api/charging/driver?person=${encodeURIComponent(prof.person_id)}`); }
  catch (e) { host.append(say(`The charging wallet could not be read: ${e.message}`, 'bad')); return; }
  if (c?.why) { host.append(say(c.why, 'warn')); return; }
  if (!Array.isArray(c?.wallets) || !c.wallets.length) { host.append(say('The charging wallet could not be read: the answer was not the shape this page reads.', 'bad')); return; }
  if (c.failed) {
    host.append(say(`The last PowerDrive read, at ${dtStr(c.failed.at)} Dubai, ${c.failed.status === 'partial' ? 'was incomplete' : 'failed'}: ${c.failed.error}. `
      + `${c.synced_at ? `This is as of the last good read, ${dtStr(c.synced_at)}.` : 'Nothing has been read successfully yet.'}`, 'warn'));
  }
  const l = c.last_30_days || { charges: 0, kwh: 0, cost: null, cost_unknown: 0 };
  host.append(statement([
    ...c.wallets.flatMap((w) => (w.using_fleet_wallet ? [
      w.fleet_limit_available == null ? { label: 'Company charging limit left', na: 'on the company\u2019s wallet, and PowerDrive states no limit left' }
        : { label: 'Company charging limit left', value: money(w.fleet_limit_available), note: 'this driver charges on the company\u2019s limit' },
      { label: 'Own wallet', ...(w.balance == null ? { na: 'none' } : { value: money(w.balance) }), kind: 'of' }]
      : [w.balance == null ? { label: 'Charging wallet balance', na: 'the PowerDrive account carries no personal wallet' }
        : { label: 'Charging wallet balance', value: money(w.balance), note: w.balance < 0 ? 'below zero: owing PowerDrive for charging already done'
          : w.hold_amount ? `${money(w.hold_amount)} of it on hold` : 'as PowerDrive holds it' }])),
    /* While the full history has not been read once (the first sync, or its
       run dying), these thirty days are a floor: said beside them. */
    { label: `Charges, last 30 days${c.history_read === false ? ' (so far)' : ''}`, value: fmt(l.charges),
      note: (!l.charges ? 'nothing charged' : `${fmt(l.kwh)} kWh, ${l.cost == null ? 'no amount stated' : `${money(l.cost)} paid`}`)
        + `${l.cost_unknown && l.cost != null ? ` (${fmt(l.cost_unknown)} without an amount)` : ''}${c.history_read === false ? '. The full history is still being read' : ''}` },
  ]));
  if (c.recent?.length) {
    /* The dates in the heading: charges of eight months ago stood under
       "Charges, last 30 days 0" with nothing saying so (driver-money 6). */
    const ds = c.recent.map((r) => r.started_at).filter(Boolean).sort();
    host.append(el('h4', 'subhead', esc(`Last charges on record (${dayStr(ds[0])}${ds.length > 1 ? ` to ${dateStr(ds.at(-1))}` : ` ${String(ds[0]).slice(0, 4)}`})`)));
    host.append(tableFrom(c.recent, [
      { label: 'When', key: 'started_at', render: (r) => esc(dtStr(r.started_at)) },
      { label: 'kWh', key: 'kwh', num: true, render: (r) => esc(fmt(r.kwh)) },
      { label: 'Paid', key: 'cost', num: true, render: (r) => n(r.cost, 'PowerDrive states no amount for this charge') },
      { label: 'Minutes', key: 'minutes', num: true },
      { label: 'Site', key: 'site', render: (r) => esc(r.site || '\u2014') },
      { label: 'Car', key: 'plate', render: (r) => (r.plate ? `${entity('vehicle', r.plate, r.plate)} <span class="dim">${esc(PD_BASIS[r.plate_basis] || '')}</span>`
        : `<span class="dim">${esc(PD_BASIS[r.plate_basis] || 'not worked out yet')}</span>`) },
    ], { compact: true }));
  }
  host.append(el('p', 'cap', esc(`From PowerDrive, last read ${c.synced_at ? dtStr(c.synced_at) : '\u2014'}. `
    + (c.recent?.length && c.charges_total > c.recent.length ? `The ${fmt(c.recent.length)} most recent of ${fmt(c.charges_total)} charges on record. ` : '')
    + (c.wallets.some((w) => w.tier === 'confirmed') ? 'The link to this person was confirmed by a person. '
      : 'Linked automatically, by the mobile number on the PowerDrive account: it belongs to this person and to nobody else. ')
    + 'Only PowerDrive\u2019s chargers are seen.')));
}

/* ── every trip and entry ─────────────────────────────────────────────────
   Trips, the commission on them and the entries people recorded, oldest first,
   with running totals. A statement is mostly TRIPS: person 202 had no recorded
   entry and 241 lines on production (2026-09-22), and the page once said
   "Nothing was recorded" and showed none of them. A column nothing fills is
   left out and its reason said once under the table (driver-money 7). */
function register(host, st, reg, redraw) {
  host.innerHTML = '';
  if (!st || st.absent_reason) { host.append(say(st?.absent_reason || 'The trips and entries could not be read just now.', 'warn')); return; }
  const o = st.opening || {}, t = st.totals || {}, L = st.lines || [];
  if (!L.length) { host.append(say('No trip and no entry in these dates.')); return; }
  if (st.truncated) host.append(say(`Showing ${fmt(st.shown)} of ${fmt(st.of)} lines. The totals are over all of them.`, 'warn'));
  const some = (f) => L.some(f);
  const mayCorrect = canOpenView('deposits') && some(canCorrect);
  const place = (l) => {
    const a = l.area || (/[,]| - /.test(String(l.detail || '')) ? null : l.detail);
    return a ? `<span title="${esc(l.detail || '')}">${esc(areaName(a))}</span>` : `<span class="dim" title="${esc(l.detail || 'the platform sent no address')}">Unnamed area</span>`;
  };
  const table = tableFrom(L, [
    { label: 'Date', key: 'on', render: (l) => esc(dateStr(l.on)) },
    { label: 'What', key: 'detail', render: (l) => (l.kind === 'trip' ? `${chanChip(l.platform, { label: l.platform || '' })} Trip, ${place(l)}`
      : l.kind === 'fee' ? `${T.PLATFORM_COMMISSION} on the trip above` : esc(l.detail || ''))
      + (l.verification ? ' <span class="pill warn">verification</span>' : '') + correctionMark(l) },
    ...(some((l) => l.plate) ? [{ label: 'Car', key: 'plate', render: (l) => (l.plate && l.kind === 'trip' ? entity('vehicle', l.plate, l.plate) : '') }] : []),
    { label: T.GROSS_REVENUE, key: 'fare', num: true, render: (l) => (l.kind !== 'trip' ? '' : n(l.fare, l.outcome && l.outcome !== 'completed' ? 'not completed, so no fare' : 'the platform has sent no fare')) },
    ...(some((l) => l.kind === 'fee' && l.amount != null) ? [{ label: T.PLATFORM_COMMISSION, key: '_fee', num: true, sortValue: (l) => (l.kind === 'fee' ? -l.amount : null), render: (l) => (l.kind === 'fee' ? n(-l.amount) : '') }] : []),
    { label: T.CASH_FARES, key: 'cash_in', num: true, render: (l) => (l.kind !== 'trip' ? '' : l.cash_in != null ? `<b>${n(l.cash_in)}</b>` : dash(l.no_movement_reason)) },
    ...(some((l) => l.ledger) ? [{ label: 'Entry', key: 'amount', num: true, render: (l) => (l.ledger ? `<b class="${l.amount < 0 ? 'good' : ''}">${n(l.amount)}</b>` : '') }] : []),
    { label: 'Cash fares since first record (all time)', key: 'running_taken', num: true, render: (l) => n(l.running_taken) },
    ...(some((l) => l.running_cash != null) ? [{ label: `${T.CASH_DRIVER}, end of day`, key: 'running_cash', num: true, render: (l) => n(l.running_cash, o.cash_absent_reason) }] : []),
    ...(some((l) => l.running_owed != null) ? [{ label: 'Net owed', key: 'running_owed', num: true, render: (l) => n(l.running_owed, o.owed_absent_reason) }] : []),
    ...(some((l) => l.ledger) ? [{ label: 'Proof', key: 'proof', render: (l) => (l.ledger ? proofCell(l) : '') }] : []),
    ...(mayCorrect ? [{ label: 'Wrong?', key: 'correct',
      render: (l) => (canCorrect(l) ? `<button type="button" class="btn sm" data-correct="${esc(String(l.entry_id))}">Correct</button>` : '') }] : []),
  ], { cards: true, cardLead: 'detail', foot: { on: 'Total', detail: countOf(L.filter((l) => l.kind === 'trip').length, 'trip'), fare: n(t.fares, 'no trip here carries a fare'),
    _fee: n(t.fees == null ? null : -t.fees), cash_in: n(t.cash_in), amount: '', running_taken: '', running_cash: '', running_owed: '', plate: '', proof: '', correct: '' } });
  host.append(table);
  if (mayCorrect) {
    const slot = el('div');
    host.append(slot);
    table.addEventListener('click', (e) => {
      const b = e.target.closest?.('[data-correct]');
      const line = b && L.find((l) => String(l.entry_id) === b.dataset.correct);
      if (line) { correctForm(slot, line, { onSaved: redraw }); slot.scrollIntoView?.({ block: 'nearest' }); }
    });
  }
  const books = [['advances', t.ledger_advance], ['deductions', t.ledger_deduction], ['cash handed in', t.ledger_cash], ['paid to them', t.ledger_pay]].filter(([, v]) => Number(v));
  const said = [
    books.length ? `Recorded in these dates: ${books.map(([w, v]) => `${w} ${money(v)}`).join(', ')}.` : some((l) => l.ledger) ? '' : 'Nobody recorded an entry for this driver in these dates.',
    o.cash != null ? `Opening cash ${money(o.cash)}, counted on ${dateStr(o.cash_on)}.` : some((l) => l.running_cash != null) ? '' : 'No opening count, so there is no cash balance by day here.',
    o.owed != null ? `Opening balance owed ${money(o.owed)} on ${dateStr(o.owed_on)}.` : '',
  ].filter(Boolean).join(' ');
  if (said) host.append(el('p', 'cap', esc(said)));
  if (reg?.totals?.rows) {
    host.append(el('p', 'cap', esc(`${countOf(reg.totals.rows, 'recorded entry', 'recorded entries')}${reg.totals.verification_rows ? `, ${fmt(reg.totals.verification_rows)} of them a verification row that is in no total` : ''}. `
      + 'An entry is never edited. A wrong one is corrected by a second entry that names it, on the same date, and both stay here. Photographs are held for twelve months.')));
  }
}

export async function renderDriverLedger(root, id, prof) {
  root.innerHTML = '';
  const w = prof?.window || {};
  const when = windowNote(w.from, w.to);
  const pid = prof?.person_id;
  const redraw = () => renderDriverLedger(root, id, prof);
  const AKB = glanceBand(root, when);
  const mk = (title, cap, key) => { const p = panel(title, cap, key); root.append(p.panel); loading(p.body); return p; };
  loading(AKB.vHost);
  const whereP = mk('Cash position', 'Where the Net Revenue of these dates is today. The lines add up to it', 'driver-money-where');
  const heldP = mk('Cash held by driver', 'How the figure is made up', 'driver-money-held');
  const stmtP = mk('Income Statement', 'From what riders paid to what the fleet keeps', 'driver-money-statement');
  const daysP = mk('Cash, day by day', null, 'driver-money-days');
  const head = mk('Advances and exposure', 'As of today, whatever dates are chosen', 'driver-money');
  const pdP = mk('Charging: PowerDrive', null, 'driver-charging');
  const cardP = mk('Card machine: Network International', null, 'driver-card');
  const regP = mk('Every trip and entry', 'In these dates, oldest first', 'driver-money-register');

  chargingWallet(pdP.body, prof).catch((e) => { pdP.body.innerHTML = ''; pdP.body.append(say(`The charging wallet could not be drawn: ${e.message}`, 'bad')); });
  cardMachineDriver(cardP.body, prof).catch((e) => { cardP.body.innerHTML = ''; cardP.body.append(say(`The card payments could not be drawn: ${e.message}`, 'bad')); });

  /* The account this page is addressed by, and its platform where the profile
     names one, so an id two platforms both use resolves to the right one. A
     PERSON's page asks about the person (resolved_by), an account's page about
     that account: api/register_routes.js answers over every account of either. */
  const platform = (prof?.accounts || []).find((a) => a.driver_ext_id === id)?.platform || (prof?.accounts || [])[0]?.platform || '';
  const q = { ext_id: id, ...(platform ? { platform } : {}) };
  const bookOf = (p) => (p == null ? null : api(`/api/ledger/advance-book?person_id=${encodeURIComponent(p)}`).catch(() => null));
  const [D, reg, st, book0] = await Promise.all([
    readDriverMoney(id, prof), qAll('/api/ledger/entries', q).catch(() => null), qAll('/api/driver/register', q).catch(() => null), bookOf(pid)]);
  /* The profile may not know the person an account's entries stand under: the
     money ledger resolves the account itself and says who. */
  const book = book0 || await bookOf(reg?.person_id);
  const { M, S } = D, F = M.figs;

  AKB.vHost.innerHTML = '';
  const held = F.cash;
  const holds = !held.na && held.v > 0;
  verdict(AKB.vHost, held.na ? { claim: `${T.CASH_DRIVER} is not measured`, sub: `${held.na.charAt(0).toUpperCase()}${held.na.slice(1)}.` }
    : { claim: holds ? 'Cash this driver still has to hand in' : 'This driver holds no cash', figure: held.text, unit: T.CASH_DRIVER, sub: held.note ? `${held.note.charAt(0).toUpperCase()}${held.note.slice(1)}.` : null });
  /* A link, never a form filled in with the whole balance: one quick press
     recorded the maximum as handed in (driver-money 5). */
  if (holds && pid != null && canOpenView('deposits')) {
    const p = el('p', 'cap');
    p.dataset.fx = 'keep';
    p.innerHTML = `<a class="lnk" href="#deposits/${esc(personAddr(pid))}">Record a hand-in</a> \u00b7 up to ${esc(money(held.v))}`;
    AKB.vHost.append(p);
  }
  const P = S && !S._err ? S.places || {} : {};
  glance(AKB.tilesHost, [moneyTile(F.net, { sub: F.net.na ? undefined : 'in these dates' }),
    !F.net.na && P.owed_platforms?.value != null ? { label: T.AR_PLATFORMS, value: money(P.owed_platforms.value), who: false, sub: 'not paid to the fleet yet' } : null,
    !F.net.na && Number(P.owed_hotels?.value) ? { label: T.AR_HOTELS, value: money(P.owed_hotels.value), who: false, sub: 'not recorded as paid' } : null,
    book?.rows?.[0]?.net_owed != null ? { label: 'Net owed', value: money(book.rows[0].net_owed), who: false, sub: 'advances and deductions, less repaid' } : null].filter((t) => t && !t.na));

  /* What the driver earned, and where it is, is not for the role that counts the
     cash: the two panels go, and the page says at its foot what is not shown. */
  const cashOnly = Boolean(hides('EARN')) && S?.earned == null;
  if (cashOnly) { whereP.panel.remove(); stmtP.panel.remove(); } else drawWhere(whereP.body, M);
  const byP = M.where ? placesTable(M.rows) : null;
  if (byP) { whereP.body.append(el('h4', 'subhead', 'By platform')); whereP.body.append(byP); }
  if (M.cashLines) { heldP.body.innerHTML = ''; heldP.body.append(statement(M.cashLines)); } else heldP.panel.remove();
  if (cashOnly) { /* gone above */ } else if (!M.income) stmtP.panel.remove(); /* the reason is said once, in the panel above */
  else drawIncome(stmtP.body, M, { platforms: false });
  const more = el('p', 'cap'); more.innerHTML = `<a class="lnk" href="${href('driver', pid != null ? personAddr(pid) : id, 'earnings')}">By platform, by day and by payment</a>`; stmtP.body.append(more);
  if (!S || S._err || S.absent_reason) daysP.panel.remove(); else cashDays(daysP.body, S);
  if (pid == null && !book) {
    head.body.innerHTML = '';
    head.body.append(say('No advance or deduction can be recorded here yet: this account is not placed on a person. That is not a balance of zero.'));
  } else advances(head.body, book, prof);
  register(regP.body, st, reg, redraw);
  pageFoot({ basis: [`Balances are as of today. Income is for ${w.from && w.to ? `${dayStr(`${w.from}T12:00:00`)} to ${dateStr(`${w.to}T12:00:00`)}` : windowLabel()}.`], colophon: [when, 'cash position'] }, root);
}
