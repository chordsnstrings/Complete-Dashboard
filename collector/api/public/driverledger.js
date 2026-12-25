/* ONE DRIVER'S MONEY — what they owe, what they hold, and every entry that
   made it so.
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
import { el, esc, panel, note, loading, tableFrom, countOf, glance, bandTiles, pageFoot, dtStr, dateStr, fmt, chanChip } from './ui.js';
import { api, qAll, windowLabel } from './data.js';
import { aed } from './deposit_core.js';
import { cardMachineDriver } from './card_panel.js';
import { entryForm } from './entry_form.js';
import { canCorrect, correctionMark, correctForm } from './correct_entry.js';
import { loadPeople } from './deposit_core.js';
import { canOpenView } from './access.js';
import { statementState } from './earnglance.js';
import { T } from './terms.js';

const BOOK_LABEL = { advance: 'Advances', cash: 'Cash', deduction: 'Deductions', pay: 'Pay', unbooked: 'Recovered trips' };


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

/* Under the page contract (plan §4 #driver/money, RESTYLE ONLY — the whole
   tab is the per-driver cash reconciliation and keeps its structure): each
   tile row is drawn as glance tiles inside the panel it already sits in, so
   a figure that cannot be measured prints its REASON in the value slot (the
   Arkiv absence cell) instead of a dash with the reason underneath, and no
   tile wears a tone. The old skin keeps its kpiRow. */
function moneyTiles(tiles, reasons = {}) {
  const g = el('div');
  glance(g, bandTiles(tiles, { reasons }).tiles);
  /* A row inside a panel, not the page's 00 band: no tile leads, and none
     carries the band's one highlight (a hero here drew "at least AED
     9,448.85" at display size across two lines in the middle of the tab). */
  g.querySelector('.is-hero')?.classList.remove('is-hero');
  g.querySelectorAll('.hl').forEach((h) => h.replaceWith(...h.childNodes));
  return g;
}

/* WHERE THEIR MONEY IS — the three panels at the top of the tab.
   ─────────────────────────────────────────────────────────────
   /api/driver/money-statement (api/where_money_routes.js): what this person
   earned over the window after every platform's fee, and where each dirham
   of it is now — the platform's transfer (their share of the fleet's Monday
   wire), the card machine, the office, still with them, still owed — with
   Unexplained itemised. A place nobody recorded is said to be, in the tile:
   before any hand-in is recorded "With the driver" is AT MOST and says why. */
const PL = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
const dmy = (iso) => {
  const [, m, d] = String(iso || '').split('-').map(Number);
  return d ? `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}` : '—';
};
async function drawWhereTheirMoney(whereP, stmtP, daysP, prof, handP = null, redraw = null) {
  if (prof?.person_id == null) {
    whereP.body.innerHTML = '';
    whereP.body.append(note('This account is not placed on a person yet, so there is no money statement for it: '
      + 'a statement is over every account a person holds.', 'warn'));
    stmtP.panel.remove(); daysP.panel.remove(); handP?.panel.remove();
    return;
  }
  const d = await qAll('/api/driver/money-statement', { person: prof.person_id });
  whereP.body.innerHTML = '';
  if (d.absent_reason) {
    whereP.body.append(note(d.absent_reason, 'warn'));
    stmtP.panel.remove(); daysP.panel.remove(); handP?.panel.remove();
    return;
  }
  /* Over a window with nothing in it assembleDriver answers earned 0 and
     places of 0, and this tab printed "Earned AED 0.00" where the Earnings
     tab says it is not measured (WTM1b's finding; COVERAGE trap). The same
     guard as that tab (./earnglance.js); an advance or a hand-in in the
     window is still money to place, so it keeps the statement. */
  const st = statementState(d, prof, { worked: (d.days || []).some((x) => x.cash_trips > 0) });
  if (!st.ok && !d.cash_advanced && !d.places?.office?.handed_in) {
    whereP.body.append(note(`Where their money is over ${windowLabel()} is not measured: ${st.why}.`, 'warn'));
    stmtP.panel.remove(); daysP.panel.remove();
    return;
  }
  const pl = d.places || {};
  const owedNext = (pl.owed_platforms?.lands || [])[0];
  const tiles = [
    { label: 'Settled', value: `${pl.bank?.at_least ? 'at least ' : ''}${aed(pl.bank?.value) || '—'}`, who: false,
      sub: pl.bank?.at_least ? `card machine not counted: ${pl.bank.at_least_reason}` : [pl.bank?.parts?.uber ? `Uber ${aed(pl.bank.parts.uber)}` : null, pl.bank?.parts?.bolt ? `Bolt ${aed(pl.bank.parts.bolt)}` : null,
        pl.bank?.parts?.card_on_cash != null ? `card machine ${aed((pl.bank.parts.card_on_cash || 0) + (pl.bank.parts.card_on_pos || 0))}` : null]
        .filter(Boolean).join(' · ') || 'nothing paid in yet' },
    pl.office?.value == null
      ? { label: 'With the office', value: '—', who: false, sub: pl.office?.absent_reason }
      : { label: 'With the office', value: `${pl.office.at_least ? 'at least ' : ''}${aed(pl.office.value)}`, who: false,
        sub: pl.office.at_least ? 'cash a supervisor took at the hotel; no hand-in is recorded yet' : 'handed in, as recorded' },
    { label: 'With the driver', value: `${pl.driver?.at_most ? 'at most ' : ''}${aed(pl.driver?.value) || '—'}`, who: false,
      sub: pl.driver?.oldest_open_day ? `oldest cash from ${dmy(pl.driver.oldest_open_day)}${pl.driver.at_most ? ` · ${pl.driver.at_most_reasons[0]}` : ''}`
        : (pl.driver?.at_most ? pl.driver.at_most_reasons[0] : 'nothing held') },
    { label: 'Owed by platforms', value: aed(pl.owed_platforms?.value) || '—', who: false,
      sub: pl.owed_platforms?.value == null ? (pl.owed_platforms?.absent_reason || 'not measured for these dates') : owedNext ? `${aed(owedNext.amount)} lands ${dmy(owedNext.on)}${owedNext.overdue ? ' · overdue' : ''}` : 'nothing waiting' },
    { label: 'Owed by hotels', value: aed(pl.owed_hotels?.value) || aed(0), who: false, sub: 'rides in these dates charged to a room or a salary, and not yet recorded as paid' },
    { label: 'Unexplained', value: aed(pl.unexplained?.value) || '—', who: false,
      sub: pl.unexplained?.value == null ? (pl.unexplained?.absent_reason || 'not measured for these dates') : (pl.unexplained?.reasons || []).length ? `${countOf(pl.unexplained.reasons.length, 'reason')} below` : 'everything is placed' },
  ];
  whereP.body.append(el('p', 'cap', d.earned == null
    ? `What this driver earned over ${windowLabel()} is not measured: ${esc(d.earned_absent_reason || '')}`
    : `${T.NET_REVENUE} <b class="num">${esc(aed(d.earned))}</b> over ${esc(windowLabel())}, after every platform’s ${T.PLATFORM_COMMISSION}`
      + (d.cash_advanced ? `, and <b class="num">${esc(aed(d.cash_advanced))}</b> of cash advanced to them` : '')
      + '. This is where all of it is now.'));
  whereP.body.append(moneyTiles(tiles, Object.fromEntries(tiles.filter((t) => t.value === '—').map((t) => [t.label, t.sub]))));
  if (d.check?.unexplained != null) {
    whereP.body.append(el('p', 'cap', `Check: settled <b class="num">${esc(aed(pl.bank.value))}</b> + office `
      + `<b class="num">${esc(aed(pl.office.value || 0))}</b> + with the driver <b class="num">${esc(aed(pl.driver.value))}</b> + owed `
      + `<b class="num">${esc(aed(pl.owed_platforms.value || 0))}</b> + hotels <b class="num">${esc(aed(pl.owed_hotels.value || 0))}</b>`
      + ` + unexplained <b class="num">${esc(aed(pl.unexplained.value))}</b> = <b class="num">${esc(aed(d.earned))}</b> ${T.NET_REVENUE}`
      + (d.cash_advanced ? ` + <b class="num">${esc(aed(d.cash_advanced))}</b> cash advanced` : '')
      + (pl.driver?.carried ? ` + <b class="num">${esc(aed(pl.driver.carried))}</b> of cash from before these dates.` : '.')));
  }
  if (pl.bank?.uber_share_note) whereP.body.append(el('p', 'cap', esc(pl.bank.uber_share_note) + '.'));

  for (const r of pl.unexplained?.reasons || []) whereP.body.append(el('p', 'cap', `Unexplained <b class="num">${esc(aed(r.amount))}</b>: ${esc(r.why)}.`));

  /* The statement: one column per platform the person worked, then total. */
  const rows = d.by_platform || [];
  const cols = [{ label: 'Line', key: 'line' }, ...rows.map((r) => ({ label: PL[r.platform] || r.platform, key: r.platform, num: true })),
    { label: 'Total, AED', key: 'total', num: true }];
  const line = (label, f, total) => {
    const o = { line: label };
    for (const r of rows) { const v = f(r); o[r.platform] = v === undefined ? '' : v == null ? '—' : aed(v); }
    o.total = total == null ? '—' : aed(total);
    return o;
  };
  const sumOf = (f) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
  const table = [
    line(T.GROSS_REVENUE, (r) => r.riders_paid, sumOf((r) => r.riders_paid)),
    line(`Less ${T.PLATFORM_COMMISSION}`, (r) => r.fee, rows.some((r) => r.fee == null) ? null : sumOf((r) => r.fee)),
    /* Tips and tolls, each its own line (the operator, 2026-12-24); a
       platform that files neither (the hotel) reads —, and "at least" marks
       a line read in part. The reasons are under the table. */
    line(`Plus ${T.TIPS}`, (r) => r.tips, rows.every((r) => r.tips == null) ? null : sumOf((r) => r.tips)),
    line(`Plus ${T.TOLLS}`, (r) => r.tolls, rows.every((r) => r.tolls == null) ? null : sumOf((r) => r.tolls)),
    line(T.NET_REVENUE, (r) => r.earned, d.earned),
    line('Settled by the platform', (r) => (r.platform === 'hotel' || r.platform === 'yango' ? undefined : r.bank), (pl.bank?.parts?.uber || 0) + (pl.bank?.parts?.bolt || 0)),
    line('Cash the driver collected', (r) => r.cash, pl.driver?.collected),
    line('… plus cash advanced to them', () => undefined, pl.driver?.advanced),
    line('… paid by card on the card machine', () => undefined, pl.bank?.parts?.card_on_cash),
    line('… handed in at the office', () => undefined, pl.office?.handed_in),
    ...(pl.driver?.carried ? [line('… from before these dates', () => undefined, pl.driver.carried)] : []),
    line('… still with the driver', () => undefined, pl.driver?.value),
    line('Card-at-the-car fares paid on the machine', () => undefined, pl.bank?.parts?.card_on_pos),
    line('Owed by the platform, not paid yet', (r) => (r.platform === 'hotel' ? undefined : r.owed), pl.owed_platforms?.value),
    line('Owed by hotels', () => undefined, pl.owed_hotels?.value),
    line('Unexplained', () => undefined, pl.unexplained?.value),
  ];
  stmtP.body.innerHTML = '';
  stmtP.body.append(tableFrom(table, cols.map((c) => ({ ...c, render: (r) => (c.key === 'line' ? esc(r.line) : esc(r[c.key] ?? '')) })), { compact: true }));
  for (const r of rows) {
    const why = r.tips_tolls_absent_reason || r.tips_tolls_at_least_reason;
    if (why) stmtP.body.append(el('p', 'cap dim', `${esc(PL[r.platform] || r.platform)} tips and tolls${r.tips_tolls_absent_reason ? ' are not shown' : ' are at least these'}: ${esc(why)}.`));
  }

  /* Cash, day by day. */
  daysP.body.innerHTML = '';
  const days = (d.days || []).slice().reverse();
  if (!days.length) daysP.body.append(note(`No cash was collected over ${windowLabel()}.`));
  else {
    daysP.body.append(tableFrom(days, [
      { label: 'Day', key: 'day', render: (r) => esc(dmy(r.day)) },
      { label: 'Cash trips', key: 'cash_trips', num: true },
      { label: 'Collected', key: 'collected', num: true, render: (r) => esc(aed(r.collected) || aed(0)) },
      ...(days.some((r) => r.advanced) ? [{ label: 'Advanced', key: 'advanced', num: true, render: (r) => esc(aed(r.advanced) || aed(0)) }] : []),
      { label: 'Paid by card', key: 'paid_by_card', num: true, render: (r) => (r.paid_by_card == null ? '<span class="dim">not split</span>' : esc(aed(r.paid_by_card) || aed(0))) },
      { label: 'Handed in', key: 'handed_in', num: true, render: (r) => (r.handed_in == null ? '<span class="dim">none recorded</span>' : esc(aed(r.handed_in) || aed(0))) },
      { label: 'With the driver', key: 'with_driver', num: true, render: (r) => (r.with_driver == null ? '<span class="dim">not known</span>' : `<b>${esc(aed(r.with_driver) || aed(0))}</b>`) },
    ], { compact: true }));
    daysP.body.append(el('p', 'cap', pl.driver?.start_basis === 'count'
      ? `With the driver starts at ${esc(aed(pl.driver.opening))}, counted on ${esc(dmy(pl.driver.start_on))}${pl.driver.start_on >= d.from ? '. Before that day it is not known' : ''}.`
      : `Counted from ${esc(dmy(pl.driver?.start_on || d.from))}: cash from before that day is not in it, because no starting count of what this driver held is recorded.`));
  }

  if (handP) {
    handP.body.innerHTML = '';
    loading(handP.body);
    const lp = await loadPeople();
    handP.body.innerHTML = '';
    if (!lp.ok) handP.body.append(note(lp.error || 'the list of drivers could not be read', 'bad'));
    else {
      /* The picker is the spine's list of people; this page's person is on it
         on production, but a list that does not hold them must not leave the
         form on nobody — the entry is keyed on the person id either way
         (personRef in ./deposit_core.js). */
      const list = (lp.people || []).filter((x) => x.name);
      if (!list.some((x) => String(x.person_id) === String(prof.person_id))) {
        list.push({ person_id: prof.person_id, name: prof.name || prof.display_name || `Person ${prof.person_id}`,
          accounts: (prof.accounts || []).length, on_the_ledger: false });
      }
      entryForm(handP.body, { types: [{ code: 'cash_deposit', label: 'Cash handed in' }], people: list,
        settlesVia: 'cash', preset: { person_id: prof.person_id, amount: pl.driver?.value > 0 ? pl.driver.value : null },
        onSaved: redraw || undefined });
    }
  }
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
    host.append(note('No charging wallet can be shown: this account has not been placed on a person, and a PowerDrive '
      + 'wallet is linked to a person, never to one platform account.', 'warn'));
    return;
  }
  let c;
  try { c = await api(`/api/charging/driver?person=${encodeURIComponent(prof.person_id)}`); }
  catch (e) { host.append(note(`The charging wallet could not be read: ${e.message}`, 'bad')); return; }
  if (c?.why) { host.append(note(c.why, 'warn')); return; }
  if (!Array.isArray(c?.wallets) || !c.wallets.length) { host.append(note('The charging wallet could not be read: the answer was not the shape this page reads.', 'bad')); return; }
  if (c.failed) {
    host.append(note(c.failed.status === 'partial'
      ? `The last PowerDrive read, at ${dtStr(c.failed.at)} Dubai, was incomplete — ${c.failed.error}.`
      : `The last PowerDrive read failed at ${dtStr(c.failed.at)} Dubai — ${c.failed.error}. `
        + `${c.synced_at ? `This is as of the last good read, ${dtStr(c.synced_at)}.` : 'Nothing has been read successfully yet.'}`, 'warn'));
  }
  const tiles = c.wallets.map((w) => (w.using_fleet_wallet
    ? { label: 'Fleet charging limit left', value: w.fleet_limit_available == null ? '—' : aed(w.fleet_limit_available),
      sub: w.fleet_limit_available == null ? 'on the fleet wallet; PowerDrive states no limit left'
        : `charges against ${w.fleet_group || 'the fleet'}\u2019s company limit; own wallet ${w.balance == null ? 'none' : aed(w.balance)}` }
    : { label: 'Charging wallet balance', value: w.balance == null ? '—' : aed(w.balance),
      sub: w.balance == null ? 'the PowerDrive account carries no personal wallet'
        : w.balance < 0 ? 'below zero: owing PowerDrive for charging already done'
          : `as PowerDrive holds it${w.hold_amount ? `, ${aed(w.hold_amount)} on hold` : ''}` }));
  const l = c.last_30_days || { charges: 0, kwh: 0, cost: null, cost_unknown: 0 };
  /* Until this driver's whole history has been read (150 customers a run),
     the count is what has been read so far, and says so. */
  tiles.push({ label: c.history_read === false ? 'Charges, last 30 days (so far)' : 'Charges, last 30 days', value: fmt(l.charges),
    sub: (!l.charges ? 'nothing charged in the last 30 days' : `${fmt(l.kwh)} kWh, ${l.cost == null ? 'no amount stated' : `${aed(l.cost)} paid`}`)
      + `${l.cost_unknown && l.cost != null ? ` (${fmt(l.cost_unknown)} without an amount)` : ''}`
      + `${c.history_read === false ? ' — the full history is still being read' : ''}` });
  host.append(moneyTiles(tiles));
  if (c.recent?.length) {
    host.append(tableFrom(c.recent, [
      { label: 'When', key: 'started_at', render: (r) => esc(dtStr(r.started_at)) },
      { label: 'kWh', key: 'kwh', num: true, render: (r) => esc(fmt(r.kwh)) },
      { label: 'Paid', key: 'cost', num: true, render: (r) => (r.cost == null ? '<span class="ent-off" title="PowerDrive states no amount for this charge">—</span>' : esc(aed(r.cost))) },
      { label: 'Minutes', key: 'minutes', num: true },
      { label: 'Site', key: 'site', render: (r) => esc(r.site || '—') },
      { label: 'Car', key: 'plate', render: (r) => (r.plate ? `${esc(r.plate)} <span class="dim">· ${esc(PD_BASIS[r.plate_basis] || '')}</span>`
        : `<span class="dim">${esc(PD_BASIS[r.plate_basis] || 'not yet worked out')}</span>`) },
    ], { cards: true, cardLead: 'started_at' }));
  }
  host.append(el('p', 'cap', esc(`From PowerDrive, last read ${c.synced_at ? dtStr(c.synced_at) : '—'}. `
    + (c.recent?.length && c.charges_total > c.recent.length ? `The ${fmt(c.recent.length)} most recent of ${fmt(c.charges_total)} charges on record. ` : '')
    + (c.wallets.some((w) => w.tier === 'confirmed') ? 'The link to this person was confirmed by a person. '
      : 'Linked automatically: the mobile on the PowerDrive account belongs to this person and to nobody else on either side, and the names share a word. ')
    + 'Only PowerDrive’s chargers are seen.')));
}

export async function renderDriverLedger(root, id, prof) {
  root.innerHTML = '';
  const head = panel('Where they stand', null, 'driver-money');
  /* THREE PANELS, AND THE HEADING IS WHAT SAYS WHICH ONE THE TOOLBAR MOVES.
     ─────────────────────────────────────────────────────────────────────
     This tab mixes two kinds of figure and the operator hit the seam:
     "Cash taken doesn't show the range selected rather complete cash trip
     amount". It did not, and it was not supposed to — every tile in "Where
     they stand" is a POSITION as of today, read from an unwindowed
     /api/ledger/exposure, while the statement below is a FLOW over the dates
     on the toolbar. Measured on production 2026-09-22 for person 114: the
     cash figure for 1–22 September is AED 1,082.10 and the tile read AED
     47,526.31, the lifetime total — 44 times larger, under a heading that
     named no window at all.

     The answer is not to window the positions. What a driver owes today does
     not change because somebody moved the dates, and the ratio against the
     policy line would silently move with them if it did. The answer is that
     a flow belongs in a panel that NAMES its window, so the two can never be
     read as one number disagreeing with itself. */
  /* The heading says the window, because this list is the one thing on the tab
     the toolbar governs and the tiles above it are not. A reader who cannot
     tell which half moved when they changed the window has two figures that
     appear to contradict each other. */
  const regPanel = panel(`Entries for ${windowLabel()}`, null, 'driver-money-register');
  const pdP = panel('Charging wallet — PowerDrive', null, 'driver-charging');
  /* Card-machine payments (FIX-STATUS CARD-1): every one on record, each
     with its terminal, so a figure traces back to the device. Beside the
     position, not inside it, until phase 3 (./card_panel.js). */
  const cardP = panel('Card machine — Network International', null, 'driver-card');
  /* WHERE THEIR MONEY IS, first (docs/WHERE-THE-MONEY-PLAN.md, Phase 1):
     the same statement as Money › Where the money is, over this person's
     accounts — earned, and where every dirham of it sits now. A read of its
     own, so a slow ledger never holds it up and its failure is its own.
     The "Over <window>" panel that stood below was retired on 2026-12-24
     (Phase 2): its income figure is Earned here, and its cash-taken
     composition — cash fares + cash advanced − cash handed back, the
     operator's rule of 2026-09-22 — is "With the driver" in the statement. */
  const whereP = panel('Where their money is', null, 'driver-money-where');
  const stmtP = panel(`The statement for ${windowLabel()}`, null, 'driver-money-statement');
  const daysP = panel('Cash, day by day', null, 'driver-money-days');
  /* RECORD A HAND-IN, here (Phase 2): the one hand-in form the product has
     (./entry_form.js), opened on this driver and on what they hold. Its dry
     run, its receipt photograph (the type requires one, D3) and its save are
     the form's own. Only for a reader who may record cash. */
  const handP = canOpenView('deposits') && prof?.person_id != null ? panel('Record a hand-in', null, 'driver-money-handin') : null;
  root.append(whereP.panel, stmtP.panel, daysP.panel, ...(handP ? [handP.panel] : []), head.panel, pdP.panel, cardP.panel, regPanel.panel);
  loading(whereP.body);
  drawWhereTheirMoney(whereP, stmtP, daysP, prof, handP, () => renderDriverLedger(root, id, prof)).catch((e) => {
    whereP.body.innerHTML = '';
    whereP.body.append(note(`Where their money is could not be drawn: ${String(e.message || e)}`, 'bad'));
  });
  loading(head.body);
  loading(pdP.body);
  loading(cardP.body);
  loading(regPanel.body);
  chargingWallet(pdP.body, prof).catch((e) => { pdP.body.innerHTML = ''; pdP.body.append(note(`The charging wallet could not be drawn: ${e.message}`, 'bad')); });
  cardMachineDriver(cardP.body, prof).catch((e) => { cardP.body.innerHTML = ''; cardP.body.append(note(`The card payments could not be drawn: ${e.message}`, 'bad')); });

  /* The account this page is addressed by, and the platform if the profile
     names one — sent together so an id that two providers both use resolves to
     the right one rather than to whichever row sorted first. */
  const platform = (prof?.accounts || []).find((a) => a.driver_ext_id === id)?.platform
    || (prof?.accounts || [])[0]?.platform || '';
  const qs = `ext_id=${encodeURIComponent(id)}${platform ? `&platform=${encodeURIComponent(platform)}` : ''}`;

  /* TWO READS, AND THE WINDOW APPLIES TO EXACTLY ONE OF THEM.
     ───────────────────────────────────────────────────────────────────────
     A BALANCE IS A POSITION. What this driver owes today is what they owe
     today, whether or not they drove in the window on the toolbar — so the
     exposure read is deliberately UNWINDOWED, through a bare api() rather than
     qAll(), and the tiles say as of when they are true.

     A REGISTER IS A LIST, and "what was advanced to this driver in September"
     is a real question the toolbar is the right control for. So the entries
     read goes through qAll(), which carries the window the rest of the product
     is using.

     The alternative considered and rejected: ignoring the window on both, so
     the selector above this tab would be a control that changes nothing — the
     defect api/public/data.js spends four paragraphs on NO_RANGE avoiding, and
     which also rides that dead parameter into every link leaving the page. */
  /* THREE READS NOW. The statement is the third, and it is the one the
     operator asked for: "everything that a person earns and spends in a ledger
     that looks similar to a bank statement which has specific transaction
     history". It is windowed like the entries read, because "what moved in
     September" is exactly the question the toolbar above asks. */
  const bookOf = (pid) => (pid == null ? null : api(`/api/ledger/advance-book?person_id=${encodeURIComponent(pid)}`).catch(() => null));
  const [ex, reg, st, book0] = await Promise.all([
    api(`/api/ledger/exposure?${qs}`).catch(() => null),
    qAll('/api/ledger/entries', Object.fromEntries(new URLSearchParams(qs))).catch(() => null),
    qAll('/api/driver/register', Object.fromEntries(new URLSearchParams(qs))).catch(() => null),
    bookOf(prof?.person_id),
  ]);

  head.body.innerHTML = '';
  regPanel.body.innerHTML = '';

  if (!ex || !reg) {
    head.body.append(note('The money ledger could not be read just now. This says nothing '
      + 'about what this driver owes — the request for it failed.', 'bad'));
    /* The exposure read is not the windowed read. One failing says nothing
       about the other, and leaving the window panel spinning would claim it
       did. */
    renderWindow();
    return;
  }

  /* ── where they stand ─────────────────────────────────────────────────── */
  /* THE SAME ROW Advances & deductions PRINTS FOR HIM (api/driver_accounts.js).
     These tiles were worked out from /api/ledger/exposure, which divides by
     everything he ever earned and has no figure before an opening count, so one
     driver read 25% on that page and "not measurable" here, and his cash held
     left out an advance the other page counts (review of 2026-12-25). */
  function stand(book) {
    const a = book?.rows?.[0];
    if (!a) head.body.append(note('What this driver owes and holds could not be read just now. This says nothing about what he owes.', 'bad'));
    else {
      const lim = book.limit; const c = book.cash; const why = {};
      const sub = a.net_owed == null ? 'No advance or deduction is recorded for him. That is not the same as owing nothing.'
        : [`advances ${aed(a.advances)}`, `deductions ${aed(a.deductions)}`, a.repayments ? `less ${aed(a.repayments)} repaid` : null, a.written_off ? `less ${aed(a.written_off)} written off` : null].filter(Boolean).join(', ');
      if (a.net_owed == null) why['Net owed'] = sub;
      if (a.net_revenue == null) why['Net Revenue, 90 days'] = a.net_revenue_absent_reason;
      if (a.exposure_pct == null) why.Exposure = a.exposure_absent_reason;
      const counted = a.cash_start?.basis === 'count';
      head.body.append(moneyTiles([
        { label: 'Net owed', value: aed(a.net_owed) || '—', who: false, sub },
        { label: 'Cash held', value: `${c?.at_most ? 'at most ' : ''}${aed(a.cash_held) || aed(0)}`, who: false,
          sub: counted ? `since he was counted on ${dateStr(a.cash_start.on)}` : 'from the last 30 days: he has no opening count' },
        { label: 'Net Revenue, 90 days', value: aed(a.net_revenue) || '—', who: false, sub: a.net_revenue == null ? a.net_revenue_absent_reason : 'before tips, tolls and refunds' },
        { label: 'Exposure', value: a.exposure_pct == null ? '—' : `${a.exposure_pct}%`, who: false,
          sub: a.exposure_pct == null ? a.exposure_absent_reason : !lim ? 'no advance limit is set'
            : a.status === 'over' ? `over the ${lim.pct}% limit` : `within the ${lim.pct}% limit` },
      ], why));
      const b = a.cash_build;
      if (b && (a.cash_held || b.collected || b.opening)) {
        head.body.append(el('p', 'cap', `Cash held is ${b.opening != null ? `<b class="num">${esc(aed(b.opening))}</b> counted on ${esc(dateStr(a.cash_start.on))}, plus ` : ''}`
          + `<b class="num">${esc(aed(b.collected))}</b> of cash fares${b.advanced ? `, plus <b class="num">${esc(aed(b.advanced))}</b> advanced in cash` : ''}`
          + `${b.paid_by_card ? `, less <b class="num">${esc(aed(b.paid_by_card))}</b> paid by card` : ''}${b.handed_in ? `, less <b class="num">${esc(aed(b.handed_in))}</b> handed in` : ''}`
          + `${b.from_before ? `. <b class="num">${esc(aed(b.from_before))}</b> of that is above the cash on record, so it was cash he already had` : ''}.`));
      }
      for (const r of c?.at_most_reasons || []) head.body.append(el('p', 'cap dim', `At most, because ${esc(r)}.`));
      const how = el('p', 'cap', 'Exposure = (Net owed + Cash held) ÷ Net Revenue. A cash advance is counted once. '
        + `${lim ? `The limit is ${esc(String(lim.pct))}%, since ${esc(dateStr(lim.effective_from))}.` : 'No advance limit is set, so nobody is over one.'}`);
      how.dataset.fx = 'keep'; /* the way a figure is worked out stands beside it, not behind a note */
      head.body.append(how);
    }
  }

  /* NOTHING RECORDED IS NOT A BALANCE OF ZERO. */
  if (ex.absent_reason || reg.absent_reason) {
    /* He still holds cash and has Net Revenue, and the advance book says both:
       this panel said only "nothing recorded" under a tile reading AED 3,265
       with the driver (review of 2026-12-25). */
    if (book0?.rows?.[0]) stand(book0);
    else head.body.append(note(ex.absent_reason || reg.absent_reason, 'warn'));
    head.body.append(el('p', 'cap', 'Nothing recorded is not a balance of zero, and the difference matters: '
      + 'a driver with nothing recorded has had no advance this system knows of, which is not '
      + 'the same as one whose advances have all been repaid. Recording anything against them '
      + '— on Advance or deduction, Cash hand-in, Monthly payroll or Opening cash balances — opens their record.'));
    /* AND THE STATEMENT STILL RENDERS BELOW. This used to `return` here, which
       was right when the panel held only ledger entries and wrong the moment it
       became a statement: the statement is mostly TRIPS, and a driver with no
       ledger record still drove. Measured on production 2026-09-22 — person 202
       has zero ledger rows and 241 statement lines (134 trips, 107 commission),
       and this early return showed them none of it. */
    regPanel.body.append(note('No entry has ever been made against this driver, so the register '
      + 'below carries their work and no recorded money.'));
    renderWindow();
    renderStatement();
    return;
  }

  const p = (ex.people || [])[0];
  if (!p) {
    head.body.append(note('This driver resolves to a person on the money ledger, but no figures '
      + 'came back for them. That is a fault in this page rather than an answer about them.', 'bad'));
    renderWindow();
    renderStatement();
    return;
  }

  stand(book0 || await bookOf(ex.person_id ?? p.person_id));
  /* Two things about his cash fares that change what the figure means. */
  const cb = p.owes?.cash_basis;
  if (cb?.is_a_floor) head.body.append(note(cb.floor_reason, 'warn'));
  if (cb?.is_at_most) head.body.append(note(cb.at_most_reason, 'warn'));

  renderWindow();

  /* ── what moved over the selected window ──────────────────────────────── */
  /* The operator asked for two things here: "this should show the amount that
     has come in for the date range selected as well, income", and "cash taken
     should be cash trip amount + cash advance - cash deposited for the
     duration". Both are FLOWS, both come from /api/driver/register, which is
     the read on this page the toolbar already governs — it resolves the window
     through winDays(), so `period=month` (this product's default) works here
     where /api/ledger/exposure would silently ignore it and answer all-time.

     A DECLARATION, for the same reason renderStatement below is one: three of
     the four call sites are the early returns ABOVE, where a const arrow would
     still be in its temporal dead zone. A driver whose exposure read failed
     still drove, and this panel still has an answer for them. */
  function renderWindow() {
  /* Every path through this tab reaches here, the early returns included.
     It drew the "Over <window>" panel until 2026-12-24; the statement at the
     top of the tab now says what moved over these dates. What is left is the
     colophon, which says which half of the tab the toolbar moves. */
  pageFoot({ colophon: [windowLabel(), 'positions as of today, flows over the window'] }, root);
  }

  /* ── the register ─────────────────────────────────────────────────────── */
  if (!reg.entries.length) {
    /* AND THIS IS WHY THE HALVES MUST BE DISTINGUISHABLE. A driver with a real
       outstanding balance and no entry in the chosen window lands here, and an
       empty list under a tile reading AED 3,500 is a contradiction unless the
       page says which of the two the window moved. */
    regPanel.body.append(note(`Nothing was RECORDED against this driver in ${windowLabel()}. `
      + 'The figures above are unaffected — they are a position as it stands now, not a total '
      + 'over these dates, so a balance with no movement in this window is a balance that did '
      + 'not move, not one that is not there. Their work over these dates is below.', 'warn'));
    renderStatement();
    return;
  }

  /* THE STATEMENT IS A FUNCTION, because three paths reach it.
     ─────────────────────────────────────────────────────────────────
     It used to be inline at the bottom, after two early returns that fire
     when the LEDGER is empty — no record at all, or no entry in this
     window. That was right while this panel held only ledger entries and
     wrong the moment it became a statement, because a statement is mostly
     TRIPS and a driver with no ledger record still drove.

     MEASURED ON PRODUCTION 2026-09-22, which is the only reason this was
     found: person 202 has ZERO ledger rows and 241 statement lines — 134
     trips and 107 per-trip commissions, over AED 11,461.61 of fares. The
     page rendered none of it and said "Nothing was recorded against this
     driver", which is true of the ledger and false of the page. Every
     browser test passed, because the mock fixture has ledger entries and
     never took either early path. */
  /* A DECLARATION, NOT A const ARROW, and deliberately. Two of the three call
     sites are ABOVE this point — the early returns for an empty ledger — and a
     const arrow is in its temporal dead zone there: the page would have thrown
     "Cannot access 'renderStatement' before initialization" on exactly the
     drivers this refactor exists to serve. A function declaration hoists to the
     top of renderDriverLedger, so all three sites reach it. */
  function renderStatement() {
    /* THE STATEMENT, and the two things about it that are not a table.
       ─────────────────────────────────────────────────────────────────────
       TWO RUNNING BALANCES, NOT ONE. A bank statement has a single balance
       because a bank account is a single relationship. This one is two: what
       the driver is HOLDING (cash fares up, hand-ins down — the operator's rule
       of 2026-09-22, "cash trips are cash to the driver unless they give it to
       the company") and what they OWE (advances and deductions up, repayments
       down). Netting them would read an honest driver carrying AED 400 of fares
       as someone in debt for it, and the four books exist precisely so that
       cannot happen.

       AND A COLUMN THAT IS NOT A BALANCE AT ALL. The fare is what the RIDER was
       charged. It is shown because it happened, never summed into either
       balance, and the caption says so — three different figures on this product
       answer to the word "earned" and none of them is a column of fares. */
    if (!st || st.absent_reason) {
      regPanel.body.append(note(st?.absent_reason
        || 'the statement could not be read for this driver.', 'warn'));
    } else {
      const o = st.opening || {};
      /* THE OPENING IS WHAT MAKES A BALANCE A BALANCE, and it is stated before
         the lines rather than discovered at the bottom of them. Without one the
         running column is a running CHANGE wearing a balance's name, so it is
         rendered absent with the reason rather than started from an assumed
         nought. */
      const openBits = [];
      if (o.cash != null) openBits.push(`Cash in hand ${aed(o.cash)} as of ${esc(dateStr(o.cash_on))}`);
      else openBits.push('Cash in hand — never counted, so only what they TOOK is shown');
      if (o.owed != null) openBits.push(`Owed ${aed(o.owed)} as of ${esc(dateStr(o.owed_on))}`);
      else openBits.push('Owed — nothing carried in');
      regPanel.body.append(el('p', 'cap', `Opening: ${openBits.join(' · ')}.`));
      if (o.cash_absent_reason) {
        regPanel.body.append(note(`${o.cash_absent_reason} What IS measured is the Cash taken `
          + 'column: every cash fare on record went into this driver\'s hand, so that running '
          + 'figure is a ceiling on what they could still be holding. It comes down only when a '
          + 'hand-in is recorded against them.'));
      }
      if (o.owed_absent_reason) regPanel.body.append(note(o.owed_absent_reason));

      if (st.truncated) {
        regPanel.body.append(note(`Showing ${st.shown} of ${st.of} lines. The totals below are `
          + 'over all of them, not over this page.', 'warn'));
      }

      const mayCorrect = canOpenView('deposits') && st.lines.some(canCorrect);
      const table = tableFrom(st.lines, [
        { label: 'When', key: 'on', render: (l) => esc(dateStr(l.on)) },
        { label: 'What', key: 'detail',
          render: (l) => (l.kind === 'trip'
            ? `${chanChip(l.platform, { label: l.platform || '' })} ${esc(l.plate || '')}`
              + ` <span class="dim">${esc(l.detail || '')}</span>`
            : esc(l.detail || ''))
            + (l.verification ? ' <span class="pill warn">verification</span>' : '')
            + correctionMark(l) },
        { label: 'Fare', key: 'fare', num: true,
          render: (l) => (l.fare == null ? '<span class="dim">—</span>' : esc(aed(l.fare))) },
        { label: 'Cash in', key: 'cash_in', num: true,
          render: (l) => (l.cash_in != null
            ? `<b>${esc(aed(l.cash_in))}</b>`
            : `<span class="dash" title="${esc(l.no_movement_reason || '')}">—</span>`) },
        { label: 'Entry', key: 'amount', num: true,
          render: (l) => (l.amount == null ? '<span class="dim">—</span>'
            : `<b class="${l.amount < 0 ? 'good' : ''}">${esc(aed(l.amount))}</b>`) },
        /* CASH TAKEN IS ALWAYS A NUMBER, and it was hidden behind a column
           that needed an opening balance nobody had typed. The trips
           themselves say what went into the driver's hand — measured, not
           estimated. Measured on production 2026-09-22: person 202 has 120
           cash trips totalling AED 7,427.40 and this column rendered an em
           dash for every one of them. What needs the opening is what they
           STILL hold, which is this figure less hand-ins. Two quantities, two
           columns, and only the second can be absent. */
        { label: 'Cash taken', key: 'running_taken', num: true,
          render: (l) => (l.running_taken == null ? '<span class="dim">—</span>'
            : esc(aed(l.running_taken))) },
        { label: 'Held, end of day', key: 'running_cash', num: true,
          render: (l) => (l.running_cash == null
            ? `<span class="dash" title="${esc(o.cash_absent_reason || '')}">—</span>`
            : esc(aed(l.running_cash))) },
        { label: 'Owed', key: 'running_owed', num: true,
          render: (l) => (l.running_owed == null
            ? `<span class="dash" title="${esc(o.owed_absent_reason || '')}">—</span>`
            : esc(aed(l.running_owed))) },
        { label: 'Proof', key: 'proof',
          render: (l) => (l.ledger ? proofCell(l) : '<span class="dim"></span>') },
        ...(mayCorrect ? [{ label: 'Wrong?', key: 'correct', sort: false,
          render: (l) => (canCorrect(l)
            ? `<button type="button" class="btn sm" data-correct="${esc(String(l.entry_id))}">Correct</button>` : '') }] : []),
      ], { cards: true, cardLead: 'detail' });
      regPanel.body.append(table);
      if (mayCorrect) {
        const slot = el('div');
        regPanel.body.append(slot);
        table.addEventListener('click', (e) => {
          const b = e.target.closest?.('[data-correct]');
          const line = b && st.lines.find((l) => String(l.entry_id) === b.dataset.correct);
          if (line) { correctForm(slot, line, { onSaved: () => renderDriverLedger(root, id, prof) }); slot.scrollIntoView?.({ block: 'nearest' }); }
        });
      }

      /* A BOOK THAT HAS NO LINES IS NOT A BOOK THAT SUMS TO NOUGHT.
         ─────────────────────────────────────────────────────────────────
         This printed every total unconditionally, so a driver with no ledger
         record read "advances AED 0.00" — which says they have taken none,
         where the truth is that nobody has recorded any. A supervisor can
         refuse an advance over that difference, and it is the same defect this
         session already fixed in /api/ledger/exposure (which reported
         owes.advance: 0 for a person with literally zero rows). A sum over an
         empty set is arithmetic; printing it beside measured figures is a
         claim. So a book with no lines in this window is simply not listed,
         and the sentence below says which ones those were. */
      const bookBits = [
        ['advances', st.totals.ledger_advance], ['deductions', st.totals.ledger_deduction],
        ['cash handed in', st.totals.ledger_cash], ['paid to them', st.totals.ledger_pay],
      ].filter(([, v]) => Number(v) !== 0).map(([n, v]) => `${n} ${aed(v)}`);
      const silent = st.lines.some((l) => l.ledger)
        ? '' : ' Nothing was recorded against them on any book over these dates, which is not a '
          + 'balance of nought — it is a balance nobody has written down.';
      regPanel.body.append(el('p', 'cap',
        `Over ${windowLabel()}: fares ${aed(st.totals.fares)} · cash taken `
        + `${aed(st.totals.cash_in)} · commission ${aed(st.totals.fees)}`
        + (bookBits.length ? ` · ${bookBits.join(' · ')}` : '')
        + `.${silent} ${st.totals.fares_are_not_earnings}`));
    }

  }

  /* THE NORMAL PATH — a driver who has both. The two early returns above cover
     an empty ledger; this is the call for everybody else. */
  renderStatement();

  /* The hand-recorded half, kept as a caption rather than a second table: the
     lines are already in the statement above, and two tables of the same money
     on one tab is how a reader ends up with two figures that appear to
     contradict each other. */
  const t = reg.totals;
  regPanel.body.append(el('p', 'cap', ['advance', 'cash', 'deduction', 'pay']
    .filter((b) => t[b] != null)
    .map((b) => `${BOOK_LABEL[b]} ${aed(t[b])}`).join(' · ')
    + `. ${t.rows} recorded ${t.rows === 1 ? 'entry' : 'entries'}`
    + (t.verification_rows
      ? `, of which ${t.verification_rows} ${t.verification_rows === 1 ? 'is' : 'are'} a `
        + 'verification row — listed and flagged, and in none of these totals.'
      : '.')
    + ' An entry is never edited. A wrong one is corrected by a second entry that names it, on '
    + 'the same date, and both stay here. Photographs are held for '
    + 'twelve months; one past that says it was held until a date rather than reading as an '
    + 'entry nobody documented.'));
}
