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
import { el, esc, panel, note, loading, tableFrom, kpiRow, empty, countOf,
  contract, glance, bandTiles, pageFoot, dtStr, fmt, chanChip } from './ui.js';
import { api, qAll, windowLabel } from './data.js';
import { aed } from './deposit_core.js';
import { cardMachineDriver } from './card_panel.js';

const BOOK_LABEL = { advance: 'Advances', cash: 'Cash', deduction: 'Deductions', pay: 'Pay' };

/* windowLabel() is written to be a HEADING, and it has five shapes: "This
   month", "Last 30 days", "September 2026", "Q3 2026" and "3 Aug 2026 – 19 Aug
   2026". Two of those read wrong in the middle of a sentence — production
   printed "over This month" — and the other three must keep the case they
   have: lowercasing a month name or a quarter would be a new defect in place
   of the old one. So only the two deictic prefixes are touched. */
const midSentence = (s) => (/^(This|Last) /.test(String(s)) ? s[0].toLowerCase() + s.slice(1) : s);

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
  if (!contract()) return kpiRow(tiles);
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
async function drawWhereTheirMoney(whereP, stmtP, daysP, prof) {
  if (prof?.person_id == null) {
    whereP.body.innerHTML = '';
    whereP.body.append(note('This account is not placed on a person yet, so there is no money statement for it: '
      + 'a statement is over every account a person holds.', 'warn'));
    stmtP.panel.remove(); daysP.panel.remove();
    return;
  }
  const d = await qAll('/api/driver/money-statement', { person: prof.person_id });
  whereP.body.innerHTML = '';
  if (d.absent_reason) {
    whereP.body.append(note(d.absent_reason, 'warn'));
    stmtP.panel.remove(); daysP.panel.remove();
    return;
  }
  const pl = d.places || {};
  const owedNext = (pl.owed_platforms?.lands || [])[0];
  const tiles = [
    { label: 'In the bank', value: `${pl.bank?.at_least ? 'at least ' : ''}${aed(pl.bank?.value) || '—'}`, who: false,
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
    { label: 'Owed by hotels', value: aed(pl.owed_hotels?.value) || aed(0), who: false, sub: 'charged to a room or a salary; nothing records a payment' },
    { label: 'Unexplained', value: aed(pl.unexplained?.value) || '—', who: false,
      sub: pl.unexplained?.value == null ? (pl.unexplained?.absent_reason || 'not measured for these dates') : (pl.unexplained?.reasons || []).length ? `${countOf(pl.unexplained.reasons.length, 'reason')} below` : 'everything is placed' },
  ];
  whereP.body.append(el('p', 'cap', d.earned == null
    ? `What this driver earned over ${windowLabel()} is not measured: ${esc(d.earned_absent_reason || '')}`
    : `Earned <b class="num">${esc(aed(d.earned))}</b> over ${esc(windowLabel())}, after every platform’s fee. This is where all of it is now.`));
  whereP.body.append(moneyTiles(tiles, Object.fromEntries(tiles.filter((t) => t.value === '—').map((t) => [t.label, t.sub]))));
  if (d.check?.unexplained != null) {
    whereP.body.append(el('p', 'cap', `Check: in the bank <b class="num">${esc(aed(pl.bank.value))}</b> + office `
      + `<b class="num">${esc(aed(pl.office.value || 0))}</b> + with the driver <b class="num">${esc(aed(pl.driver.value))}</b> + owed `
      + `<b class="num">${esc(aed(pl.owed_platforms.value || 0))}</b> + hotels <b class="num">${esc(aed(pl.owed_hotels.value || 0))}</b>`
      + ` + unexplained <b class="num">${esc(aed(pl.unexplained.value))}</b> = <b class="num">${esc(aed(d.earned))}</b> earned.`));
  }
  if (pl.bank?.uber_share_note) whereP.body.append(el('p', 'cap', esc(pl.bank.uber_share_note) + '.'));
  whereP.body.append(el('p', 'cap', 'Earned here takes every platform’s fee off. Net earnings in the Over panel further '
    + 'down is the platforms’ own figure, which leaves Bolt and Yango before their commission where no statement was '
    + 'filed — the two differ by that commission.'));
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
    line('Riders paid', (r) => r.riders_paid, sumOf((r) => r.riders_paid)),
    line('Less the platform’s fee or commission', (r) => r.fee, rows.some((r) => r.fee == null) ? null : sumOf((r) => r.fee)),
    line('Plus tips and tolls', (r) => r.adjustments, sumOf((r) => r.adjustments)),
    line('Earned', (r) => r.earned, d.earned),
    line('Paid into the bank by the platform', (r) => (r.platform === 'hotel' || r.platform === 'yango' ? undefined : r.bank), (pl.bank?.parts?.uber || 0) + (pl.bank?.parts?.bolt || 0)),
    line('Cash the driver collected', (r) => r.cash, pl.driver?.collected),
    line('… paid by card on the card machine', () => undefined, pl.bank?.parts?.card_on_cash),
    line('… handed in at the office', () => undefined, pl.office?.handed_in),
    line('… still with the driver', () => undefined, pl.driver?.value),
    line('Card-at-the-car fares paid on the machine', () => undefined, pl.bank?.parts?.card_on_pos),
    line('Owed by the platform, not paid yet', (r) => (r.platform === 'hotel' ? undefined : r.owed), pl.owed_platforms?.value),
    line('Owed by hotels', () => undefined, pl.owed_hotels?.value),
    line('Unexplained', () => undefined, pl.unexplained?.value),
  ];
  stmtP.body.innerHTML = '';
  stmtP.body.append(tableFrom(table, cols.map((c) => ({ ...c, render: (r) => (c.key === 'line' ? esc(r.line) : esc(r[c.key] ?? '')) })), { compact: true }));

  /* Cash, day by day. */
  daysP.body.innerHTML = '';
  const days = (d.days || []).slice().reverse();
  if (!days.length) daysP.body.append(note(`No cash was collected over ${windowLabel()}.`));
  else {
    daysP.body.append(tableFrom(days, [
      { label: 'Day', key: 'day', render: (r) => esc(dmy(r.day)) },
      { label: 'Cash trips', key: 'cash_trips', num: true },
      { label: 'Collected', key: 'collected', num: true, render: (r) => esc(aed(r.collected) || aed(0)) },
      { label: 'Paid by card', key: 'paid_by_card', num: true, render: (r) => (r.paid_by_card == null ? '<span class="dim">not split</span>' : esc(aed(r.paid_by_card) || aed(0))) },
      { label: 'Handed in', key: 'handed_in', num: true, render: (r) => (r.handed_in == null ? '<span class="dim">none recorded</span>' : esc(aed(r.handed_in) || aed(0))) },
      { label: 'With the driver', key: 'with_driver', num: true, render: (r) => `<b>${esc(aed(r.with_driver) || aed(0))}</b>` },
    ], { compact: true }));
    daysP.body.append(el('p', 'cap', `Counted from ${esc(dmy(d.from))}: cash from before these dates is not in it, because no starting count of what this driver held is recorded.`));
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
  const winP = panel(`Over ${midSentence(windowLabel())}`, null, 'driver-money-window');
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
     own, so a slow ledger never holds it up and its failure is its own. The
     "Over <window>" panel stays below it: it carries the cash-taken
     composition the operator asked for (cash fares + cash advanced − cash
     handed back), which the statement does not hold yet — Phase 2. */
  const whereP = panel('Where their money is', null, 'driver-money-where');
  const stmtP = panel(`The statement for ${windowLabel()}`, null, 'driver-money-statement');
  const daysP = panel('Cash, day by day', null, 'driver-money-days');
  root.append(whereP.panel, stmtP.panel, daysP.panel, head.panel, pdP.panel, cardP.panel, winP.panel, regPanel.panel);
  loading(whereP.body);
  drawWhereTheirMoney(whereP, stmtP, daysP, prof).catch((e) => {
    whereP.body.innerHTML = '';
    whereP.body.append(note(`Where their money is could not be drawn: ${String(e.message || e)}`, 'bad'));
  });
  loading(head.body);
  loading(pdP.body);
  loading(cardP.body);
  loading(winP.body);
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
  const [ex, reg, st] = await Promise.all([
    api(`/api/ledger/exposure?${qs}`).catch(() => null),
    qAll('/api/ledger/entries', Object.fromEntries(new URLSearchParams(qs))).catch(() => null),
    qAll('/api/driver/register', Object.fromEntries(new URLSearchParams(qs))).catch(() => null),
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

  /* NOTHING RECORDED IS NOT A BALANCE OF ZERO. */
  if (ex.absent_reason || reg.absent_reason) {
    head.body.append(note(ex.absent_reason || reg.absent_reason, 'warn'));
    head.body.append(el('p', 'cap', 'That is not a balance of zero, and the difference matters: '
      + 'a driver with nothing recorded has had no advance this system knows of, which is not '
      + 'the same as one whose advances have all been repaid. Recording anything against them '
      + '— on Advances, Cash handed in, Salary or Starting balances — opens their record.'));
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

  /* ── where they stand ─────────────────────────────────────────────────── */
  head.body.append(moneyTiles([
    { label: 'Owed in total', value: aed(p.owes?.total) || '—',
      sub: p.owes?.total == null ? (p.owes?.total_absent_reason || 'not measurable')
        : 'advances and deductions, plus the cash they are holding — as it stands now, '
          + 'not over the window' },
    { label: 'Advances outstanding', value: aed(p.owes?.advance) || '—',
      sub: 'what has been advanced, less what has come back' },
    /* CASH TAKEN USED TO SIT HERE, and it was the one tile in this row that
       was not a position — it was a lifetime running total, which is neither.
       It has moved to the windowed panel below, where its dates are named.
       What stays here is what is STILL IN the hand, which genuinely is a
       position: "one is what went into the hand, the other is what is still
       in it", and only the second of those answers to "where they stand". */
    { label: 'Still held', value: p.owes?.cash == null ? '—' : aed(p.owes.cash),
      sub: p.owes?.cash == null ? p.owes?.cash_absent_reason
        : (p.owes?.cash_basis?.is_a_floor && p.owes.cash_basis.is_at_most ? 'may err either way — see below'
          : p.owes?.cash_basis?.is_at_most ? 'at most this — see below'
            : p.owes?.cash_basis?.is_a_floor ? 'at least this — see below' : 'counted from a stated '
          + 'opening position') },
    { label: 'Deductions', value: aed(p.owes?.deduction) || '—',
      sub: 'tolls, fines, damage' },
    { label: 'Against the line', value: p.exposure_pct == null ? '—' : `${p.exposure_pct}%`,
      sub: p.exposure_pct == null ? (p.exposure_absent_reason || 'not measurable')
        : (p.verdict || '') },
  /* The sub-lines of these two are what the figure MEANS, not why it is
     missing; the true reason is the server's books_absent_reason. */
  ], { 'Advances outstanding': p.owes?.books_absent_reason, Deductions: p.owes?.books_absent_reason }));

  /* THE CASH TERM, SHOWN AS ITS PARTS. It is the one figure on this page that
     is derived rather than recorded, and the derivation is where it can be
     wrong — so a reader gets the terms rather than being asked to trust the
     total. */
  const cb = p.owes?.cash_basis;
  if (cb) {
    head.body.append(el('p', 'cap', `Cash in hand is ${esc(aed(cb.opening))} counted on `
      + `${esc(cb.opening_on)}, plus ${esc(aed(cb.collected_since))} of fares on `
      + `${esc(String(cb.collected_trips))} cash-marked trips since, less `
      + `${esc(aed(cb.handed_in_since))} handed in over ${esc(String(cb.handed_in_entries))} `
      + 'deposits.'));
    if (cb.is_a_floor) head.body.append(note(cb.floor_reason, 'warn'));
    if (cb.is_at_most) head.body.append(note(cb.at_most_reason, 'warn'));
  } else if (p.owes?.cash_absent_reason) {
    head.body.append(note(p.owes.cash_absent_reason, 'warn'));
  }

  if (ex.policy) {
    head.body.append(el('p', 'cap', `The line is ${esc(String(ex.policy.pct))}% of what a driver `
      + `generates, in force since ${esc(ex.policy.effective_from)}. Over it an override is `
      + 'needed and nothing is blocked — there is no approval step for an override yet.'));
  } else if (ex.policy_absent_reason) {
    head.body.append(note(ex.policy_absent_reason, 'warn'));
  }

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
  /* Every path through this tab reaches here, the early returns included. */
  if (contract()) pageFoot({ colophon: [windowLabel(), 'positions as of today, flows over the window'] }, root);
  winP.body.innerHTML = '';
  const ow = st?.over_window;
  if (!ow) {
    winP.body.append(note('The windowed figures could not be read just now, so this panel cannot '
      + 'say what moved over these dates. The position tiles above are unaffected — they come '
      + 'from a different read.', 'warn'));
  } else {
    const t = ow.cash_taken_terms || {};
    winP.body.append(moneyTiles([
      /* THE SUB-LINE SAID "what the platforms say this driver generated",
         PLURAL, WHENEVER THERE WAS A FIGURE AT ALL — and measured on
         production a driver with four accounts had ONE reporting. Nothing on
         the page named the other three. So the caption now says which
         channels are in it and which are missing from it, and the value
         carries "at least" when any channel is silent, because a figure that
         omits a channel the driver worked is a floor and not a total. */
      { label: 'Net earnings',
        value: ow.earned == null ? '—'
          : ((ow.accounts_silent || []).length ? 'at least ' : '') + aed(ow.earned),
        sub: ow.earned == null ? ow.earned_absent_reason
          : `${esc(ow.earned_basis)}, over ${esc(midSentence(windowLabel()))} — `
            + `${countOf(ow.earning_days, 'day')} carried money`
            + (ow.earned_days_from_fares
              ? `, ${ow.earned_days_from_fares} of them priced from the bookings because the `
                + 'channel filed no statement' : '')
            + ((ow.accounts_silent || []).length
              ? `. ${esc([...new Set(ow.accounts_silent)].join(' and '))} reported nothing for `
                + 'these dates, so their work on it is MISSING from this figure rather than '
                + 'nought — which is why this reads "at least".'
              : '.') },
      { label: 'Cash taken', value: ow.cash_taken == null ? '—' : aed(ow.cash_taken),
        sub: ow.cash_taken_means },
      { label: 'Cash fares', value: aed(t.cash_fares) || '—',
        sub: `over ${countOf(t.cash_fare_trips, 'cash trip')} in this window` },
      { label: 'Cash advanced', value: t.cash_advance_rows ? aed(t.cash_advance) : '—',
        sub: t.cash_advance_rows
          ? `over ${countOf(t.cash_advance_rows, 'entry')}`
          : 'no cash advance is recorded between these dates. Not nought advanced — nothing '
            + 'written down.' },
      { label: 'Cash handed back', value: t.cash_deposit_rows ? aed(t.cash_deposit) : '—',
        sub: t.cash_deposit_rows
          ? `over ${countOf(t.cash_deposit_rows, 'deposit')}`
          : 'no deposit is recorded between these dates, so nothing comes off. Not nought '
            + 'handed back — nothing written down.' },
    ]));
    /* THE DERIVATION, SPELLED OUT, for the same reason the cash-in-hand term
       above is shown as its parts: this is the other figure on this page that
       is computed rather than recorded, and a reader who cannot see the terms
       can only trust the total. */
    winP.body.append(el('p', 'cap', `Cash taken is ${esc(aed(t.cash_fares))} of cash fares`
      + (t.cash_advance_rows ? `, plus ${esc(aed(t.cash_advance))} advanced` : '')
      + (t.cash_deposit_rows ? `, less ${esc(aed(Math.abs(Number(t.cash_deposit))))} handed back` : '')
      /* CARD-3b: what card payments settled of the cash fares from 1 Aug 2026. */
      + (+t.card_paid > 0 ? `, less ${esc(aed(t.card_paid))} that card payments settled of the fares from ${esc(t.card_paid_from)}` : '')
      + `, over ${esc(midSentence(windowLabel()))}. It is what moved between these dates — not a balance, and `
      + 'not what they are holding now, which is the Still held tile above.'));
    if (!t.cash_advance_rows && !t.cash_deposit_rows) {
      /* CARD-3b: card is a term too (the review of 2026-11-24: "cash fares
         alone" was said of a figure card had been taken off). */
      winP.body.append(note('Nothing is recorded in the cash book for these dates, so this figure is cash fares'
        + (+t.card_paid > 0 ? ' less what card paid of them' : ' alone')
        + (t.card_paid == null && t.card_absent_reason ? ` (card payments not taken off: ${t.card_absent_reason})` : '')
        + '. It is therefore a CEILING on what they took, not a net — an advance nobody entered would raise it and a '
        + 'deposit nobody entered would lower it.', 'warn'));
    }
  }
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
      if (o.cash != null) openBits.push(`Cash in hand ${aed(o.cash)} as of ${esc(o.cash_on)}`);
      else openBits.push('Cash in hand — never counted, so only what they TOOK is shown');
      if (o.owed != null) openBits.push(`Owed ${aed(o.owed)} as of ${esc(o.owed_on)}`);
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

      regPanel.body.append(tableFrom(st.lines, [
        { label: 'When', key: 'on', render: (l) => esc(String(l.on || '').slice(0, 10)) },
        { label: 'What', key: 'detail',
          render: (l) => (l.kind === 'trip'
            ? `${chanChip(l.platform, { label: l.platform || '' })} ${esc(l.plate || '')}`
              + ` <span class="dim">${esc(l.detail || '')}</span>`
            : esc(l.detail || ''))
            + (l.verification ? ' <span class="pill warn">verification</span>' : '') },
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
        { label: 'Still held', key: 'running_cash', num: true,
          render: (l) => (l.running_cash == null
            ? `<span class="dash" title="${esc(o.cash_absent_reason || '')}">—</span>`
            : esc(aed(l.running_cash))) },
        { label: 'Owed', key: 'running_owed', num: true,
          render: (l) => (l.running_owed == null
            ? `<span class="dash" title="${esc(o.owed_absent_reason || '')}">—</span>`
            : esc(aed(l.running_owed))) },
        { label: 'Proof', key: 'proof',
          render: (l) => (l.ledger ? proofCell(l) : '<span class="dim"></span>') },
      ], { cards: true, cardLead: 'detail' }));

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
    + ' Entries are permanent and are never edited — a correction is a reversing entry, which '
    + 'is why a mistake stays visible above the thing that fixed it. Photographs are held for '
    + 'twelve months; one past that says it was held until a date rather than reading as an '
    + 'entry nobody documented.'));
}
