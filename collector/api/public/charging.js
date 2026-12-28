/* CHARGING: what charging the cars cost, car by car and day by day; the drivers'
   PowerDrive wallets; and the charging the fleet paid for a driver by hand.
   ═══════════════════════════════════════════════════════════════════════════
   REBUILT 2026-12-25 (UI audit of 2026-12-24, charging 1–12). What was wrong:

   THE PAGE LED WITH AN EMPTY REGISTER. Its first figure was "Advanced over
   2026-11-25 to 2026-12-24", with no value: nobody has ever recorded a charging
   advance. The page's real figure, AED 107,440.09 for 85,270 kWh, stood in the
   fourth panel under "Paid". It now opens with the cost, the energy, the price
   of a kWh and the cars.

   IT DID NOT SAY WHO PAID. PowerDrive names a customer on a session, not the
   wallet that paid, and we hold no more than it sends. So the cost is every
   wallet's, the company's and the drivers' own, and the split is shown as
   missing, with why. The Income Statement counts all of it and says "at most";
   this page says the same amount in the same words. What can be said is how much
   was charged by drivers who are on the company account TODAY; that is not a
   split, because the setting is today's and the session is not.

   IT SAID "EVERY FIGURE ABOVE WAS TYPED BY A PERSON". True when the page was
   only the register, false since 2026-11-03: the sessions and the wallets above
   that sentence are read from PowerDrive.

   IT EXPLAINED A TOKEN. Four cells of API paths, a script's name and "HTML 403"
   told a reader why Tesla's charging could not be read. That is also no longer
   true: Tesla's own Supercharger sessions are read each night since 2026-12-25
   and stand on each car's page (vehgarage.js). They are not in the cost here,
   and most state no cost, which is what this page says now.

   A FORM AND A MATCHING QUEUE STOOD ON A REPORT. The charging advance is
   recorded on its own page, with every other advance; the wallets waiting for a
   person are answered on Possible duplicates, which has drawn the same queue
   since 2026-11-04. A count and a link stay here.

   ── WHAT HAS NOT CHANGED ─────────────────────────────────────────────────
   A repayment is not shown: the ledger records it against the driver, never
   against one advance, so nothing here may look like an offset.

   The idle hours at charging sites are not a check on this page.
   api/supply_routes.js matches the AREA NAME a car was left in against a list
   of areas that hold a charger. It can say "left somewhere with a charger",
   never "charged".

   Only PowerDrive's network is seen (the operator: "drivers charge outside of
   our network as well. So we won't have complete overview"). A session is put on
   a car by its own plate, by the only car the driver drove within 12 hours of
   it, or by the nearest booking, and the table says which. A wallet is a named
   driver's money, shown only where the link is certain or a person confirmed it. */
import { el, esc, panel, note, loading, tableFrom, kpiRow, entity, glance, glanceBand, verdict, statement, money, dayStr, dateStr,
  absenceBand, pageFoot, dtStr, foldRows, countOf, nameCase } from './ui.js';
import { fmt } from './charts.js';
import { qAll, windowLabel, href, personAddr, currentGen } from './data.js';
import { dayMonth, dubaiDay } from './tz.js';
import { aed } from './deposit_core.js';
import { VIEW_SUBJECT, canDo, canOpenView } from './access.js';
import { formLine, formLink } from './money_parts.js';
import { whoName } from './cost_ui.js';
import { T } from './terms.js';

const BASIS_WORD = { session_plate: 'its own plate', only_car: 'the only car driven within 12 hours', nearest_trip: 'the nearest booking' };
/* One way: its name. More than one: each with its count. */
const linkedBy = (basis) => {
  const ways = Object.entries(basis || {}).filter(([, k]) => k);
  return ways.map(([k, n]) => `<span class="cd-n">${esc(`${BASIS_WORD[k]}${ways.length > 1 ? `: ${fmt(n)}` : ''}`)}</span>`).join(' · ');
};
const when = (t) => (t ? dtStr(t) : '—');
const stays = (n) => { n.dataset.fx = 'keep'; return n; };
const line = (words) => stays(el('p', 'cap', esc(words)));
const shape = (x, key) => (!x || x._err || (!x.why && !x[key])
  ? note(`This could not be read: ${x?._err?.message || 'the answer was not the shape this page reads'}`, 'bad') : x.why ? note(x.why, 'warn') : null);
/* The last read failed after a good one: everything below is as of the good
   one, and the page says so above it (the review, 2026-11-03). */
const failedNote = (x) => (!x?.failed ? null : x.failed.status === 'partial'
  ? note(`The last PowerDrive read, at ${when(x.failed.at)} Dubai, was incomplete: ${x.failed.error}.`, 'warn')
  : note(`The last PowerDrive read failed at ${when(x.failed.at)} Dubai: ${x.failed.error}. `
    + `${x.synced_at ? `What is shown is as of the last good read, ${when(x.synced_at)}.` : 'Nothing has been read successfully yet.'}`, 'warn'));
const span = (from, to) => (from === to ? dayStr(from) : `${dayStr(from)} – ${dayStr(to)}`);
const r2 = (v) => Math.round(v * 100) / 100;

/** The price of a kWh, or of a charged car-day: only where every session states
    its amount. A sum that misses some sessions, over the energy of all of them,
    would read as a cheaper kWh than anybody paid. */
export const perUnit = (cost, units, unknown) => (cost == null || !units || unknown ? null : r2(cost / units));
const perWhy = (unknown, none) => (unknown ? `${countOf(unknown, 'session')} ${unknown === 1 ? 'states' : 'state'} no amount, so the cost and the energy are not of the same sessions` : none);

/** What the drivers on the company account today charged in these dates. */
export function onCompanyAccount(s, w) {
  const ids = new Set((w?.rows || []).filter((r) => r.using_fleet_wallet && r.person_id != null).map((r) => String(r.person_id)));
  const mine = (s?.drivers || []).filter((d) => ids.has(String(d.person_id)));
  return { set: ids.size, drivers: mine.length, charges: mine.reduce((a, d) => a + d.charges, 0),
    cost: mine.length && mine.every((d) => d.cost != null) ? r2(mine.reduce((a, d) => a + d.cost, 0)) : null };
}
/** Credit on the wallets, and what other wallets owe: an asset and a debt are
    not one balance. */
export function walletSides(rows = []) {
  const up = rows.filter((r) => r.balance > 0), down = rows.filter((r) => r.balance < 0);
  return { credit: r2(up.reduce((a, r) => a + r.balance, 0)), credit_n: up.length, owed: r2(-down.reduce((a, r) => a + r.balance, 0)), owed_n: down.length };
}

/* ── 00 at a glance ─────────────────────────────────────────────────────── */
function drawGlance(band, s, cd) {
  const no = shape(s, 'totals');
  if (no) { band.tilesHost.innerHTML = ''; band.tilesHost.append(no); return; }
  const f = failedNote(s);
  if (f) band.vHost.append(f);
  const t = s.totals, g = cd && !cd._err && !cd.why && cd.totals ? cd : null;
  const kwh = perUnit(t.cost, t.kwh, t.cost_unknown);
  verdict(band.vHost, { claim: !t.charges ? `No charging session delivered energy, ${span(s.from, s.to)}`
    : t.cost == null ? `${fmt(t.charges)} charging sessions, ${fmt(t.kwh)} kWh. None of them states an amount`
      : `Charging cost ${money(t.cost)} for ${fmt(t.kwh)} kWh${kwh == null ? '' : `, ${money(kwh)} a kWh`}`,
  sub: `${span(s.from, s.to)}. PowerDrive only. It covers every wallet: what the company paid and what drivers paid themselves are not split.` });
  glance(band.tilesHost, [
    t.cost == null ? { label: T.CHARGING_COST, hero: true, na: t.charges ? 'no session in these dates states an amount' : 'no session in these dates delivered energy' }
      : { label: T.CHARGING_COST, value: money(t.cost), hero: true,
        sub: `VAT included · ${countOf(t.charges, 'session')}${t.cost_unknown ? ` · ${fmt(t.cost_unknown)} more state no amount` : ''}` },
    { label: 'Energy', value: `${fmt(t.kwh)} kWh`, sub: `${countOf(t.no_energy, 'session')} with 0 kWh (failed or cancelled), excluded`
      + (t.energy_unknown ? `, and ${fmt(t.energy_unknown)} that state no energy` : '') },
    kwh == null ? { label: 'Cost per kWh', na: perWhy(t.cost_unknown, 'no session in these dates has both an amount and energy') }
      : { label: 'Cost per kWh', value: money(kwh), sub: 'charging cost ÷ energy, VAT included' },
    { label: 'Cars charged', value: fmt(s.vehicles.length), sub: g && !g.capped ? `${countOf(g.totals.car_days, 'car-day')} with a session` : 'with at least one session linked to them' },
    !g ? { label: 'Cars worked with no session', na: cd?.why || 'the day-by-day list could not be read' }
      : { label: 'Cars worked with no session', value: `${fmt(g.totals.cars_worked_never_charged)} of ${fmt(g.totals.cars_worked)}`,
        sub: `${NO_SESSION}${g.capped ? ` · ${span(g.from, g.to)} only` : ''}` },
  ]);
}

/* What a worked car with no session may mean. The page cannot know which: a car
   can work a day on the charge it had. */
const NO_SESSION = 'They may have needed no charge, charged on another network, or used a wallet that is not linked.';

/* ── whose cost it is ───────────────────────────────────────────────────── */
function drawCost(host, s, w) {
  host.innerHTML = '';
  const no = shape(s, 'totals');
  if (no) { host.append(no); return; }
  const t = s.totals, c = onCompanyAccount(s, w);
  const why = 'not split: a session names the customer, not the wallet that paid';
  host.append(statement([
    { label: `${T.CHARGING_COST}, every wallet`, value: t.cost == null ? '—' : money(t.cost), note: `${countOf(t.charges, 'PowerDrive session')}, VAT included` },
    { label: 'Paid by the company', na: why, kind: 'of' },
    { label: 'Paid by drivers from their own wallets', na: why, kind: 'of' },
    { label: `In ${T.COST_OF_REVENUE}`, value: t.cost == null ? '—' : `at most ${money(t.cost)}`, kind: 'total',
      note: 'the Income Statement counts all of it until it can be split' },
  ]));
  if (c.set) {
    host.append(line(c.cost == null
      ? `${countOf(c.set, 'driver')} ${c.set === 1 ? 'charges' : 'charge'} on the company account today. No amount is known for these dates.`
      : `${countOf(c.set, 'driver')} ${c.set === 1 ? 'charges' : 'charge'} on the company account today. ${c.drivers === c.set ? '' : `${fmt(c.drivers)} of them had sessions. `}Charged in these dates: ${money(c.cost)}. `
        + 'That is a guide, not the split: PowerDrive gives today’s setting, not the one on the day of the session.'));
  }
  const to = [formLink('income', 'Open the Income Statement'), formLink('unit', 'Revenue of each car')].filter(Boolean);
  if (to.length) host.append(stays(formLine(to.join(' · '))));
}

/* ── the wallets ────────────────────────────────────────────────────────── */
function drawWallets(host, w) {
  host.innerHTML = '';
  const no = shape(w, 'totals');
  if (no) { host.append(no); return; }
  const f = failedNote(w);
  if (f) host.append(f);
  const t = w.totals, side = walletSides(w.rows);
  host.append(kpiRow([
    { label: 'Drivers with a linked wallet', value: fmt(t.linked_people),
      sub: `${fmt(t.auto)} linked by phone and name, ${fmt(t.confirmed)} by a person` },
    { label: 'Prepaid credit on wallets', value: money(side.credit), sub: `on ${countOf(side.credit_n, 'wallet')}${t.balance_unknown ? ` · ${fmt(t.balance_unknown)} without a personal wallet` : ''}` },
    { label: 'Owed to PowerDrive', value: money(side.owed), sub: side.owed_n ? `${countOf(side.owed_n, 'wallet')} below zero` : 'no wallet is below zero' },
    { label: 'On the company account', value: fmt(t.on_fleet_wallet), sub: 'charging against a company limit' },
    { label: 'Wallet matches to confirm', value: fmt(t.review + t.unplaced), sub: `${fmt(t.review)} suggested, ${fmt(t.unplaced)} with no match` },
  ]));
  if (t.review + t.unplaced) {
    const to = formLink('same-person', 'Confirm the wallet matches on Possible duplicates');
    if (to && canOpenView('same-person')) host.append(stays(formLine(to)));
    /* Finance answers these too and cannot open Possible duplicates: the pay
       run sent it here, and here was a count with no way to answer it. */
    else if (canDo('cost.record')) {
      host.append(el('h4', 'sub', 'Whose charging account is it')); const queue = el('div'); host.append(queue);
      import('./charging_review.js').then(({ readReview, drawReview }) => { const read = async () => { const x = await readReview(); if (queue.isConnected) drawReview(queue, x, read); }; return read(); }).catch(() => {});
    }
  }
  /* Folded to the first twelve (lowest balance first): production's first
     read linked 180 drivers, and the whole list was 15,000px of page — on a
     phone, 87,000. Every row is still built and sortable (ui.js foldRows). */
  foldRows(host, tableFrom(w.rows, [
    { label: 'Driver', key: 'name', render: (r) => entity('driver', r.person_id != null ? personAddr(r.person_id) : null, nameCase(r.name) || `person ${r.person_id}`) },
    { label: 'Balance', key: 'balance', num: true, render: (r) => (r.balance == null
      ? '<span class="ent-off" title="the PowerDrive account carries no personal wallet">—</span>'
      : `<span class="${r.balance < 0 ? 'bad' : ''}">${esc(aed(r.balance))}</span>${r.balance < 0 ? ' <span class="dim">owed</span>' : ''}`) },
    { label: 'On hold', key: 'hold_amount', num: true, render: (r) => esc(r.hold_amount ? aed(r.hold_amount) : '—') },
    { label: 'Company account', key: 'fleet_limit_available', num: true,
      render: (r) => (!r.using_fleet_wallet ? '<span class="dim">own wallet</span>'
        : r.fleet_limit_available == null ? '<span class="ent-off" title="on the company account, and PowerDrive states no limit left">limit not stated</span>'
          : `${esc(aed(r.fleet_limit_available))} <span class="dim">left of the limit</span>`) },
    { label: 'Last session', key: 'last_session_at', render: (r) => esc(when(r.last_session_at)) },
    { label: 'Sessions, 30 days', key: 'charges_30d', num: true, render: (r) => esc(fmt(r.charges_30d)) },
    { label: 'Linked', key: 'tier', render: (r) => esc(r.tier === 'confirmed' ? 'by a person' : 'by phone and name') },
  ], { sortable: true, sortId: 'pdw', defaultSort: { key: 'balance', dir: 'asc' }, cards: true, cardLead: 'name' }),
  { shown: 12, total: w.rows.length, noun: 'wallet', key: 'pd-wallets' });
  host.append(el('p', 'cap', esc(`Credit less what is owed is ${t.balance == null ? 'not known' : money(t.balance)}. Last read ${when(w.synced_at)} Dubai: our drivers’ wallets every three hours, every customer every six. `
    + `${w.customers_read ? `${fmt(w.customers_read)} customers read, ` : ''}${fmt(w.customers)} kept: those in our groups there `
    + 'or matching one of our drivers. Nobody else’s details are stored. A wallet is linked by itself only when its mobile belongs to exactly '
    + 'one of our drivers and one PowerDrive customer, and the two names share a word. '
    + 'A driver with no linked wallet is not in this list; he is not shown with a zero balance.')));
}

/* ── charging by car ────────────────────────────────────────────────────── */
function drawCars(host, s) {
  host.innerHTML = '';
  const no = shape(s, 'totals');
  if (no) { host.append(no); return; }
  const t = s.totals, b = t.basis || {};
  if (!s.vehicles.length) { host.append(line(t.charges ? 'None of the sessions in these dates could be linked to a car.' : 'No session in these dates delivered energy.')); return; }
  host.append(line(`Linked to a car: ${fmt(t.on_a_car)} of ${countOf(t.charges, 'session')} (${fmt(b.session_plate)} by its own plate, `
    + `${fmt(b.only_car)} by the only car the driver drove within 12 hours, ${fmt(b.nearest_trip)} by the nearest booking).`));
  const add = (k) => s.vehicles.reduce((a, v) => a + (Number(v[k]) || 0), 0);
  const unstated = s.vehicles.some((v) => v.cost == null) || t.cost_unknown;
  const on = { charges: add('charges'), kwh: Math.round(add('kwh') * 10) / 10, cost: r2(add('cost')) };
  const rest = { charges: t.charges - on.charges, kwh: Math.max(0, Math.round((t.kwh - on.kwh) * 10) / 10), cost: t.cost == null ? null : r2(t.cost - on.cost) };
  const each = (c, k) => { const v = perUnit(c, k, t.cost_unknown); return v == null ? '—' : esc(aed(v)); };
  const totalRow = (label, x) => ({ plate: esc(label), charges: esc(fmt(x.charges)), kwh: esc(fmt(x.kwh)), cost: x.cost == null ? '—' : esc(money(x.cost)), per: each(x.cost, x.kwh) });
  foldRows(host, tableFrom(s.vehicles.map((v) => ({ ...v, per: perUnit(v.cost, v.kwh, t.cost_unknown) })), [
    { label: 'Car', key: 'plate', render: (v) => entity('vehicle', v.plate, v.plate) },
    { label: 'Sessions', key: 'charges', num: true, render: (v) => esc(fmt(v.charges)) },
    { label: 'kWh', key: 'kwh', num: true, render: (v) => esc(fmt(v.kwh)) },
    { label: 'AED', key: 'cost', num: true, render: (v) => esc(v.cost == null ? '—' : aed(v.cost) || '—') },
    { label: 'AED per kWh', key: 'per', num: true, render: (v) => (v.per == null ? '—' : esc(aed(v.per))) },
    { label: 'Minutes', key: 'minutes', num: true, render: (v) => esc(fmt(v.minutes)) },
    { label: 'Last session', key: 'last_at', render: (v) => esc(when(v.last_at)) },
    { label: 'Drivers', key: 'drivers', num: true, render: (v) => esc(fmt(v.drivers)) },
    /* No key: sorting by "how" means nothing, and a shared key lit this
       header's sort arrow whenever Sessions was the sort. */
    { label: 'Linked by', render: (v) => linkedBy(v.basis) },
  ], { sortable: true, sortId: 'pdc', defaultSort: { key: 'charges', dir: 'desc' }, cards: true, cardLead: 'plate',
    foot: [totalRow(`${countOf(s.vehicles.length, 'car')}`, on), rest.charges ? totalRow('Not linked to a car', rest) : null, totalRow('Every session', t)] }),
  { shown: 12, total: s.vehicles.length, noun: 'car', key: 'pd-cars' });
  if (unstated) host.append(line(`${countOf(t.cost_unknown, 'session')} ${t.cost_unknown === 1 ? 'states' : 'state'} no amount, so the AED column is a little short and no price per kWh is worked out.`));
  host.append(el('p', 'cap', esc(`Not linked: ${fmt(b.no_trip)} by a linked driver who drove no car within 12 hours of it, `
    + `${fmt(b.no_link)} by a PowerDrive customer in our groups who is linked to none of our drivers`
    + `${b.not_yet ? `, ${fmt(b.not_yet)} not yet worked out` : ''}. Only PowerDrive’s network is seen: a charge anywhere else is not here.`)));
}
/* EVERY CAR'S CHARGING, DAY BY DAY (CCD) — the operator, 2026-12-14: "let's
   start tracking charging sessions per car per day from now on". The grain
   is api/charging_routes.js /car-days (its head has why it is computed on
   each read and stored nowhere else). Three readings of one cell, kept
   apart because they mean different things: a number is charges put on
   that car that day; a dot is a day the car took bookings with no
   PowerDrive charge on it — which is NOT "charged nothing", the charge may
   be on another network or by a driver whose wallet is not linked; blank is
   neither. The charges on no car stand in their own first row, by reason,
   so they are never read as a car's zero. A battery reading of 0 is the
   chargers' "did not read the car" (measured 2026-12-14) and reads "no
   reading", never 0%. */
const dayWord = (d) => dayMonth(`${d}T12:00:00Z`, { weekday: true });
const dayHead = (d) => { const t = new Date(`${d}T12:00:00Z`); return `${'SMTWTFS'[t.getUTCDay()]} ${t.getUTCDate()}`; };
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const socWord = (r) => (r.soc_known ? `lowest battery at plug-in ${fmt(r.soc_min)}%${r.soc_low ? ` (${plural(r.soc_low, 'session')} started below 20%)` : ''}`
  : 'no battery reading: the charger did not read the car');
/* A field the access gate withheld from this reader arrives null, and the
   answer names its class in `_withheld` (api/access/shape.js): the reason is
   then "not shown to your role", never "none". Sites are LOC, who charged ID,
   amounts CASH — the Finance manager holds no LOC, the HR officer no CASH. */
const hidOf = (d) => (cls) => !!(d && d._withheld && Object.prototype.hasOwnProperty.call(d._withheld, cls));
const NOT_YOURS = 'not shown to your role';
const listOr = (xs, hidden, none) => (hidden ? NOT_YOURS : (xs || []).join(', ') || none);
/* Why a charge sits on a day the car took no booking: by its own plate it
   needs none; by a booking it was the booking within 12 hours, on the day
   before or after (attributeSessions reads the same trips). */
const noBookingWhy = (r) => (r.basis.session_plate === r.charges ? 'Linked by its own plate; the car took no booking that day'
  : !r.basis.session_plate ? 'Linked by a booking within 12 hours of the session, on the day before or after'
    : 'Linked by its own plate or by a booking within 12 hours, on the day before or after');
function cellOf(r, w, plate, day, hid) {
  if (r) {
    const t = `${plate}, ${dayWord(day)}: ${plural(r.charges, 'session')}, ${fmt(r.kwh)} kWh, ${r.cost == null ? (hid('CASH') ? `amount ${NOT_YOURS}` : 'no amount stated') : aed(r.cost)}, `
      + `${fmt(r.minutes)} min; ${socWord(r)}; ${r.trips ? plural(r.trips, 'booking') : 'no booking that day'}`
      + `${!hid('ID') && (r.drivers || []).length ? `; ${r.drivers.join(', ')}` : ''}`;
    return `<span class="cd-n" title="${esc(t)}"><b>${esc(fmt(r.charges))}</b>${r.soc_low ? '<span class="cd-low" aria-label="started below 20% battery">↓</span>' : ''}</span>`;
  }
  if (w) {
    return `<span class="ent-off" title="${esc(`${plate}, ${dayWord(day)}: ${plural(w.trips, 'booking')}`
      + `${!hid('ID') && (w.drivers || []).length ? ` (${w.drivers.join(', ')})` : ''}, no PowerDrive session linked to this car`)}">·</span>`;
  }
  return '';
}
/* Every part of the grid's key, beside the grid: "↓", "·" and an empty square
   stood unexplained until 2026-12-25, and mean three different things. */
const KEY = '<b>2</b>: two charging sessions that day. <span class="cd-low">↓</span>: one started below 20% battery. '
  + '<b>·</b>: the car took bookings and had no PowerDrive session. Empty: neither.';
function drawCarDays(host, d) {
  host.innerHTML = '';
  const no = shape(d, 'totals');
  if (no) { host.append(no); return; }
  const f = failedNote(d);
  if (f) host.append(f);
  const t = d.totals;
  const hid = hidOf(d);
  if (d.capped) {
    host.append(note(`One column a day reads at most ${d.capped.max_days} days: this shows ${span(d.from, d.to)}, not from ${dateStr(d.capped.asked_from)}. `
      + 'Choose a shorter range to see earlier days.', 'warn'));
  }
  if (!t.car_days && !t.worked_car_days && !t.off_car) {
    host.append(line(`No car charged at PowerDrive or took a booking, ${span(d.from, d.to)}.`));
    return;
  }
  const each = perUnit(t.cost, t.car_days, t.cost_unknown);
  host.append(kpiRow([
    { label: 'Car-days charged', value: fmt(t.car_days),
      sub: `${plural(t.cars_charged, 'car')}, ${plural(t.charges, 'session')}, ${fmt(t.kwh)} kWh` },
    { label: 'Cost per car-day charged', value: each == null ? '—' : money(each),
      sub: each != null ? 'charging cost ÷ car-days, linked sessions only' : hid('CASH') ? NOT_YOURS : perWhy(t.cost_unknown, 'no linked session in these dates states an amount') },
    { label: 'Worked and charged', value: `${fmt(t.worked_car_days_charged)} of ${fmt(t.worked_car_days)}`,
      sub: `car-days with a booking that also had a PowerDrive session${t.charged_without_booking ? ` · ${fmt(t.charged_without_booking)} charged on a day with no booking` : ''}` },
    { label: 'Cars worked with no session', value: plural(t.cars_worked_never_charged, 'car'),
      sub: `of ${plural(t.cars_worked, 'car')} that took bookings. ${NO_SESSION}` },
    t.soc_known
      ? { label: 'Sessions started below 20% battery', value: fmt(t.soc_low),
        sub: `of ${plural(t.soc_known, 'session')} with a battery reading · ${fmt(t.charges - t.soc_known)} had none` }
      : { label: 'Sessions started below 20% battery', value: '—',
        sub: `none of ${plural(t.charges, 'session')} carried a battery reading` },
  ]));
  const byKey = new Map(d.rows.map((r) => [`${r.plate}|${r.day}`, r]));
  const wkKey = new Map(d.worked_only.map((w) => [`${w.plate}|${w.day}`, w]));
  const off = d.off_car ? new Map(d.off_car.map((o) => [o.day, o])) : null;
  const OFF = '\u0000off';
  const grid = [...(off ? [{ plate: OFF }] : []), ...d.cars];
  const cols = [
    { label: 'Car', render: (c) => (c.plate === OFF ? '<span class="ent-off">Not linked</span>' : entity('vehicle', c.plate, c.plate)) },
    { label: 'Days charged / days worked', num: true,
      render: (c) => (c.plate === OFF ? '' : `<span title="${esc(`charged on ${plural(c.days_charged, 'day')}, took bookings on ${plural(c.days_worked, 'day')}`)}">${esc(`${fmt(c.days_charged)} / ${fmt(c.days_worked)}`)}</span>`) },
    ...d.days.map((day) => ({ label: dayHead(day), num: true,
      render: (c) => {
        if (c.plate !== OFF) return cellOf(byKey.get(`${c.plate}|${day}`), wkKey.get(`${c.plate}|${day}`), c.plate, day, hid);
        const o = off.get(day);
        return o ? `<span class="ent-off" title="${esc(`${dayWord(day)}: ${plural(o.charges, 'session')} linked to no car. ${fmt(o.no_link)} by a PowerDrive customer linked to none of our drivers, ${fmt(o.no_trip)} by a linked driver who drove no car within 12 hours${o.not_yet ? `, ${fmt(o.not_yet)} not yet worked out` : ''}`)}">${esc(fmt(o.charges))}</span>` : '';
      } })),
    { label: 'Sessions', num: true, render: (c) => (c.plate === OFF ? esc(fmt(t.off_car)) : esc(fmt(c.charges))) },
  ];
  host.append(stays(el('p', 'cap cd-key', KEY)));
  const box = el('div', 'cd-grid');
  host.append(box);
  foldRows(box, tableFrom(grid, cols, { compact: true }), { shown: 16, total: grid.length, noun: 'car', key: 'pd-cardays' });
  host.append(el('p', 'cap', esc(`Point at a square for its energy, amount, minutes, battery and who charged. PowerDrive is read every three hours; the last good read was ${when(d.synced_at)} Dubai`
    + `${d.read_through ? `, and the latest session it has is from ${when(d.read_through)}` : ''}.`
    + `${d.today_partial ? ' Today’s column holds what has been read so far.' : ''}`)));
  const ledger = [...d.rows].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.charges - a.charges));
  foldRows(host, tableFrom(ledger, [
    { label: 'Day', key: 'day', render: (r) => esc(dayWord(r.day)) },
    { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Sessions', key: 'charges', num: true, render: (r) => esc(fmt(r.charges)) },
    { label: 'kWh', key: 'kwh', num: true, render: (r) => esc(fmt(r.kwh)) },
    { label: 'AED', key: 'cost', num: true,
      render: (r) => (r.cost == null && hid('CASH') ? `<span class="ent-off" title="${NOT_YOURS}">—</span>`
        : esc(r.cost == null ? '—' : aed(r.cost) || '—') + (r.cost_unknown ? ` <span class="ent-off">+${fmt(r.cost_unknown)} unstated</span>` : '')) },
    { label: 'Minutes', key: 'minutes', num: true, render: (r) => esc(fmt(r.minutes)) },
    { label: 'Lowest at plug-in', key: 'soc_min', num: true,
      render: (r) => (r.soc_known ? esc(`${fmt(r.soc_min)}%`) : '<span class="ent-off" title="The charger sent 0: it did not read the car">no reading</span>') },
    { label: 'Bookings', key: 'trips', num: true,
      render: (r) => (r.trips ? esc(fmt(r.trips)) : `<span class="ent-off" title="${esc(noBookingWhy(r))}">none that day</span>`) },
    { label: 'Charged by',
      render: (r) => (hid('ID') ? esc(NOT_YOURS) : (r.driver_refs || []).length
        ? r.driver_refs.map((x) => entity('driver', personAddr(x.person_id), nameCase(x.name))).join(', ') : esc('no linked driver')) },
    { label: 'Site', render: (r) => esc(listOr(r.sites, hid('LOC'), '(site not named)')) },
    { label: 'Linked by', render: (r) => linkedBy(r.basis) },
  ], { sortable: true, sortId: 'pdcd', defaultSort: { key: 'day', dir: 'desc' }, cards: true, cardLead: 'plate' }),
  { shown: 12, total: ledger.length, noun: 'car-day', key: 'pd-cardays-ledger' });
  if (d.off_car) {
    host.append(el('p', 'cap', esc(`${plural(t.off_car, 'session')} in these dates ${t.off_car === 1 ? 'is' : 'are'} linked to no car: `
      + `${fmt(t.off_car_reasons.no_link)} by a PowerDrive customer linked to none of our drivers, `
      + `${fmt(t.off_car_reasons.no_trip)} by a linked driver who drove no car within 12 hours`
      + `${t.off_car_reasons.not_yet ? `, ${fmt(t.off_car_reasons.not_yet)} not yet worked out` : ''}.`)));
  }
}
/* YESTERDAY, a fixed day and not the window, so it names its date (the
   operator, 2026-12-14). It stood on Fleet activity until 2026-12-25, between
   the bookings and their chart; the figures are this page's. Drawn on its
   own, so a refusal or a failure costs this panel only. */
async function chargingYesterday(host, gen) {
  const y = dubaiDay(new Date(Date.now() - 864e5));
  let d;
  try { d = await qAll('/api/charging/car-days', { from: y, to: y }); } catch (e) {
    if (gen !== currentGen()) return;
    host.innerHTML = '';
    host.append(note(e?.name === 'WithheldError' ? `Charging is not shown to your role: ${e.message}` : `Charging could not be read: ${e.message}`,
      e?.name === 'WithheldError' ? null : 'bad'));
    return;
  }
  if (gen !== currentGen()) return;
  host.innerHTML = '';
  const no = shape(d, 'totals');
  if (no) { host.append(no); return; }
  const t = d.totals;
  host.append(kpiRow([
    { label: `Cars charged, ${dayMonth(y)}`, value: fmt(t.cars_charged), sub: `${plural(t.charges, 'session')}, ${fmt(t.kwh)} kWh${t.cost == null ? '' : `, ${money(t.cost)}`}` },
    { label: 'Cars worked with no session', value: fmt(t.cars_worked_never_charged),
      sub: `of ${fmt(t.cars_worked)} cars that took bookings. ${NO_SESSION}` },
    { label: 'Started below 20% battery', value: t.soc_known ? fmt(t.soc_low) : '\u2014',
      sub: t.soc_known ? `of ${plural(t.soc_known, 'session')} with a battery reading` : 'no session carried a battery reading' },
    { label: 'Not linked to a car', value: t.off_car == null ? '\u2014' : fmt(t.off_car),
      /* Every reason with its count, so they add up to the figure (on
         production, 15 read "6 by a customer linked to none of our drivers"
         while 8 more were waiting to be put on cars). */
      sub: t.off_car_reasons ? [
        t.off_car_reasons.no_link ? `${fmt(t.off_car_reasons.no_link)} by a customer linked to none of our drivers` : null,
        t.off_car_reasons.no_trip ? `${fmt(t.off_car_reasons.no_trip)} by a driver who drove no car within 12 hours` : null,
        t.off_car_reasons.not_yet ? `${fmt(t.off_car_reasons.not_yet)} not yet worked out` : null,
      ].filter(Boolean).join(', ') : '' },
  ]));
}

/* ── charging paid for a driver, by hand ────────────────────────────────────
   The register's own dates, not the control bar's: the two differed until
   2026-09-24 (S5), and a register asked for no dates answers over everything.
   An empty register is one sentence. A sum over no rows is no record, never
   AED 0. */
const spanOf = (reg) => (reg.from || reg.to
  ? `${reg.from ? dateStr(reg.from) : 'the first entry'} to ${reg.to ? dateStr(reg.to) : 'today'}` : 'all time');
function drawAdvances(host, reg) {
  host.innerHTML = '';
  /* The form lives on its own page under Record. */
  const add = formLink(VIEW_SUBJECT.advance ? 'advance' : 'advances', 'Record a charging advance');
  const links = [add, formLink('advances', 'Every advance and repayment')].filter(Boolean);
  const foot = () => { if (links.length) host.append(stays(formLine([...new Set(links)].join(' · ')))); };
  if (!reg || !Array.isArray(reg.entries)) { host.append(note('The charging advances could not be read.', 'bad')); foot(); return; }
  const t = reg.totals || {}, people = reg.by_person || [];
  if (!reg.entries.length && t.advance == null) {
    host.append(line(`No charging advance is recorded, ${spanOf(reg)}. They are typed by hand, so this means no record, not zero.`));
    foot(); return;
  }
  host.append(kpiRow([
    { label: 'Charging advances', value: t.advance == null ? '—' : money(t.advance), sub: `${spanOf(reg)}, typed by hand` },
    { label: 'Drivers with one', value: fmt(people.length), sub: 'each owes it until he pays it back' },
    { label: 'Entries', value: fmt(t.rows), sub: t.verification_rows ? `${countOf(t.verification_rows, 'test entry', 'test entries')} not counted` : `${fmt(reg.entries.filter((e) => e.receipt?.held).length)} of ${fmt(reg.entries.length)} with a photo of the proof` },
  ]));
  const who = el('div'), all = el('div');
  who.dataset.part = 'people'; all.dataset.part = 'entries';
  who.append(tableFrom(people, [
    { label: 'Driver', key: 'person_name',
      /* entity(), not a bare name — test/interlinking.test.mjs: a column
         whose label names a thing must be able to OPEN it. A person with
         no account degrades to plain text rather than a broken link. */
      render: (r) => entity('driver', r.ext_id, r.person_name) },
    { label: 'Advanced', key: 'out', num: true, render: (r) => `<b>${esc(aed(r.out) || '—')}</b>` },
    { label: 'Entries', key: 'entries', num: true, render: (r) => esc(String(r.entries)) },
    { label: 'Last one', key: 'last_on', render: (r) => esc(dateStr(r.last_on)) },
  ], { cards: true, cardLead: 'person_name' }));
  if (reg.listed_why) all.append(note(reg.listed_why, 'warn'));
  all.append(tableFrom(reg.entries, [
    { label: 'Date', key: 'effective_on', render: (e) => esc(dateStr(e.effective_on)) },
    { label: 'Driver', key: 'person_name', render: (e) => entity('driver', e.ext_id, e.person_name) },
    { label: 'Amount', key: 'amount', num: true, render: (e) => `<b>${esc(aed(e.amount))}</b>` },
    { label: 'Proof', key: 'proof',
      /* Three states, not two: held, held-until-a-date-and-since-gone, and
         a type that never has one. Collapsing them makes an expired
         photograph read as an entry nobody documented. */
      render: (e) => (e.receipt?.held
        ? `<a class="lnk" href="/api/ledger/receipt/${esc(e.receipt.sha256)}" target="_blank" rel="noopener">photo</a>`
        : `<span class="dash" title="${esc(e.receipt?.absent_reason || '')}">—</span>`) },
    { label: 'Recorded by', key: 'entered_by', render: (e) => `${esc(whoName(e.entered_by))} ${e.entered_at ? `<span class="dim">${esc(dateStr(e.entered_at))}</span>` : ''}` },
    { label: 'Note', key: 'note', render: (e) => esc(e.note || '—') },
  ], { cards: true, cardLead: 'person_name' }));
  host.append(who, el('h4', 'cd-head', 'Every entry, newest first'), all);
  foot();
}

export async function renderCharging(root) {
  root.innerHTML = '';
  const gen = currentGen();
  /* A WAY DOWN TO THE GRID (the operator, 2026-12-14, asked how people reach
     the per-car-per-day tracking): it stands far down, so the page opens with
     a link to it. */
  const jump = stays(el('p', 'cap cd-jump'));
  jump.innerHTML = '<a href="#charging" data-jump="charging-car-days">Every car\u2019s charging, day by day \u2193</a>';
  jump.querySelector('a').addEventListener('click', (e) => {
    e.preventDefault();
    root.querySelector('[data-panel="charging-car-days"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  root.append(jump);
  const band = glanceBand(root, windowLabel());
  const cost = panel('Whose cost it is', null, 'charging-cost');
  const yes = panel('Charging yesterday', null, 'charging-yesterday');
  const cars = panel('Cost by car', null, 'charging-cars');
  const byDay = panel('Every car, day by day', null, 'charging-car-days');
  const wal = panel('PowerDrive wallets', null, 'charging-wallets');
  const adv = panel('Charging advances to drivers', 'Charging the fleet paid for a driver, typed by hand. He owes it back. It is kept apart from the cost above, and the two are not matched.', 'charging-advances');
  [cost, yes, cars, byDay, wal].forEach((x) => { x.panel.dataset.feed = 'yocharge'; });
  for (const p of [cost, yes, cars, byDay, wal, adv]) { root.append(p.panel); loading(p.body); }
  loading(band.tilesHost);
  const abs = el('div');
  root.append(abs);
  chargingYesterday(yes.body, gen);

  const read = (path, over) => qAll(path, over).catch((e) => ({ _err: e }));
  const [s, cd, w, reg] = await Promise.all([read('/api/charging/sessions'), read('/api/charging/car-days'), read('/api/charging/wallets'),
    /* qAll carries the shell's own window and drops the platform and fleet
       chips, which this route does not take. */
    qAll('/api/ledger/entries', { type_code: 'charging_advance' }).catch(() => null)]);
  if (gen !== currentGen()) return;
  /* One panel's drawing failing costs that panel, never the page. */
  const draw = (host, f) => { try { f(); } catch (e) { host.innerHTML = ''; host.append(note(`This could not be drawn: ${e.message}`, 'bad')); } };
  draw(band.tilesHost, () => drawGlance(band, s, cd));
  draw(cost.body, () => drawCost(cost.body, s, w));
  draw(cars.body, () => drawCars(cars.body, s));
  draw(byDay.body, () => drawCarDays(byDay.body, cd));
  draw(wal.body, () => drawWallets(wal.body, w));
  draw(adv.body, () => drawAdvances(adv.body, reg));

  absenceBand(abs, [
    { label: 'Who paid for each session', hl: true, fig: null, none: 'Not split',
      why: 'PowerDrive names the customer on a session, not the wallet that paid. So the company’s own charging cost is not known: it is at most the figure above.' },
    { label: 'Charging on other networks', fig: null, none: 'Not in the cost', html: true,
      why: 'Drivers also charge outside PowerDrive. Tesla Superchargers are read from Tesla each night and are on each car’s page, under Garage. '
        + 'Most of them state no cost. Any other network is not seen at all.' },
    { label: 'Advances matched to sessions', fig: null, none: 'Not built',
      why: 'Charging advances are typed by hand. PowerDrive sessions are read automatically. Matching the two is not built: a session is a car’s, an advance is a driver’s.' },
    { label: 'Idle hours at charging sites', fig: null, none: 'Not a charge', html: true,
      why: `The idle hours at charging sites on <a class="lnk" href="${href('supply')}">Online time</a> say a car was left in an area that holds a charger. They do not say it charged.` },
  ]);
  pageFoot({ basis: 'Cost, energy and wallets are PowerDrive’s own figures. Which car a session belongs to is worked out here.',
    colophon: [s?.from ? span(s.from, s.to) : windowLabel(), s?.synced_at ? `PowerDrive read ${when(s.synced_at)} Dubai` : null].filter(Boolean) }, root);
}
