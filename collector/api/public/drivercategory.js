/* DRIVER CATEGORY — who each driver is to the company, set by a person from HR.
   ─────────────────────────────────────────────────────────────────────────
   docs/DRIVER-CATEGORY-PLAN.md §4, phase 1; FIX-STATUS DCT. The operator,
   2026-12-17: "we categorize using HR inputs by a human in a new page Driver
   Category". Company (New Driver · Commissioned Driver · Fixed Salary
   Driver), Investor, Cancelled — or Not yet categorized, a state of its own
   that is never defaulted.

   ── WHAT THE PAGE DOES ─────────────────────────────────────────────────
   Counts per category, each a filter (#driver-category/<key>). The five
   flags, each a filter too (#driver-category/<key>/<flag>). One table of
   people. A name opens the driver page; History opens his changes here. Tick
   rows and set them together, or press Set on one row. A save appends a dated
   row — nothing is ever overwritten — and the whole page is drawn again from
   a fresh read, so the counts and flags move with it.

   ── REBUILT 2026-12-25 (Stage 2, the audit's #driver-category) ─────────
   Nobody has a category on production, so every tier and three of the five
   checks are empty, and the page never said in which order they are made.
   It now opens on ONE working list — drivers with a trip in the last 60 days
   and no category — under a checklist of the three steps and how far each is.
   Three counts stood side by side (323 records, 146 in 180 days, 126 in 60);
   they are three choices of one list now, each with its number. The two
   records that are the company's own Uber accounts are left off, and said
   (company_account, api/driver_category_routes.js companyRecords()).
   On the Tiers tab the month comes first, its money column has a total and a
   statement of how it is built, and a reason all share is said once.

   ── WHO MAY SET ────────────────────────────────────────────────────────
   A signed-in HR officer, Operations manager or Owner (cap
   drivers.categorise). Everyone else reads; the form is not drawn and the
   page says why. The server refuses a visitor even while sign-in is optional
   (api/driver_category_routes.js categoriserOf), because every row records
   who set it.

   ── WHAT A ROLE DOES NOT SEE IS SAID, NOT GUESSED ─────────────────────
   The HR officer holds no bookings (BK) and no cash (CASH); the Operations
   manager no HR rows (HR) and no cash. The gate turns those fields into null,
   and the first build drew a null last trip as "never", counted the hidden
   flags as 0 and, by hiding everyone with no last trip, left the HR officer
   a default table without the very people HR has to categorise (the review
   of 2026-12-17). Every such cell, count and scope now says "not shown to
   your role", and a role without bookings sees everyone by default.

   ── WHAT IT WILL NOT SAY ───────────────────────────────────────────────
   It does not show a balance as nought when nothing is recorded: "owes"
   reads "nothing recorded" with the reason. It does not call a cancelled
   driver "still live" on the hotel channel's word, nor on a platform row
   the latest roster read did not see. And a change dated behind a later one
   is SAVED but not in force; the page says which change still applies. */
import { el, esc, panel, note, loading, kpiRow, tableFrom, foldRows, statement, entity, pill, fmt, money, countOf, dateStr, sourceLabel, tabBar, dayFields } from './ui.js';
import { api, href, currentGen, alive, personAddr } from './data.js';
import { who, canDo, post, fleetLabel, levelOf } from './access.js';
import { dubaiDay } from './tz.js';
import { investorFees } from './investor_fees.js';
import { answer } from './answers.js';
import { T, DEF } from './terms.js';
import {
  CAT_KEYS, CAT_KEY_LABEL, CAT_MEANS, SUB_LONG, REASON_LABEL, catKey, catMatches, catText, catBadge, shortDay,
  TIER_KEYS, TIER_KEY_LABEL, tierKey, tierBadge, monthLong,
} from './category.js';

const FLAGS = Object.freeze([
  ['not_set', 'To categorize now', 'warn', 'BK'],
  ['nearing_90', 'New Driver → Commissioned within 14 days', 'plat', null],
  ['drove_after', 'Cancelled, still driving', 'bad', 'BK'],
  ['still_live', 'Cancelled, account or car still live', 'bad', 'COND'],
  ['owes', 'Cancelled, still owes advances', 'warn', 'CASH'],
]);
/* The last three judge a cancellation and nobody else: without the word in
   front, "Still owes money · 0" read as "nobody owes the company anything".
   "To categorize now" is the page's own list, not a check beside it. */
const CHECKS = FLAGS.filter(([k]) => k !== 'not_set');
const FLAG_KEYS = FLAGS.map((f) => f[0]);
/* "owes" is a flag only when there is a debt; the other states are facts. */
const flagOn = (r, k) => (k === 'owes' ? r.flags?.owes?.state === 'owes' : Boolean(r.flags?.[k]));
const ACTIVE_DAYS = 180;
const CLASS_WORD = { BK: 'bookings', CASH: 'driver cash', HR: 'HR rows', COND: 'platform standing', VEH: 'cars' };
const todayIso = () => dubaiDay();
const daysAgo = (d) => (d ? Math.floor((Date.parse(`${todayIso()}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 864e5) : null);
const withheldCell = (cls) => `<span class="ent-off" title="${esc(CLASS_WORD[cls] || cls)} are not shown to your role">not shown</span>`;
/* A save's answer, carried across the redraw that follows it. */
let flash = null;

/** HR'S OWN EMPLOYEE NUMBER, or none. 47 of the 145 ids on production are
    "EMP-" and thirteen digits: the moment the HR system made the record, which
    it gives where nobody typed a number. That is a database key, not a number
    HR knows a person by. */
export const hrNumbers = (r) => (r.hr_employee_ids || []).filter((x) => !/^EMP-\d{13}$/.test(x));

/** The one working list, and what it is counted from: the people, the
    company's own accounts beside them, who drove in the last 60 days, and who
    of those has no category. */
export function workOf(rows) {
  const people = rows.filter((r) => !r.company_account);
  const recent = people.filter((r) => Number(r.trips_recent) > 0).length;
  const todo = people.filter((r) => r.flags?.not_set).length;
  return { people, company: rows.length - people.length, recent, todo, done: recent - todo };
}

/** The order things are made in, and how far each is: categories, then
    thresholds, then the tiers follow. `done` null is "not known here", never
    "not done". Nothing is returned once all three are done. */
export function setUpSteps({ work = null, noBK = false, sets = null, month = null, tiered = null, days = 60 }) {
  const m = monthLong(month);
  const steps = [
    { what: `Set a category for every driver who drove in the last ${days} days.`,
      done: !work || noBK ? null : work.todo === 0,
      how: !work ? 'the list could not be read' : noBK ? 'who drove is not shown to your role'
        : work.recent ? `${fmt(work.done)} of ${fmt(work.recent)} done` : `nobody drove in the last ${days} days`,
      to: href('driver-category', 'all', 'not_set'), link: 'Open the list' },
    { what: 'Add tier thresholds: the amount Tier A starts from, and the amount Tier B starts from.',
      done: sets == null ? null : sets > 0,
      how: sets == null ? 'the thresholds could not be read' : `${sets ? countOf(sets, 'set') : 'none'} in force for ${m}`,
      to: href('driver-category', 'tiers'), link: 'Open Tiers' },
    { what: 'Tiers follow by themselves: at 00:20 and 12:20 Dubai time, and at once when a threshold is added.',
      done: tiered == null ? null : tiered > 0,
      how: tiered == null ? 'the tiers could not be read' : tiered ? `${countOf(tiered, 'driver')} with a tier for ${m}` : `nobody has a tier for ${m} yet` },
  ];
  return steps.every((x) => x.done) ? [] : steps;
}
function setUpPanel(root, steps, here) {
  if (!steps.length) return;
  const p = panel('Set-up checklist', 'In this order. It goes away once all three are done.', 'dcat-setup');
  /* A table, not a list: focus.js folds a list item away as prose, and the
     step a reader is on went behind the note mark. */
  p.body.append(tableFrom(steps.map((x, i) => ({ ...x, n: i + 1 })), [
    { label: 'Step', key: 'what', render: (x) => `${x.n}. ${esc(x.what)}` },
    { label: 'State', key: '_s', render: (x) => pill(x.done == null ? 'Not known' : x.done ? 'Done' : 'To do', x.done == null ? 'dim' : x.done ? 'ok' : 'warn') },
    { label: 'How far', key: 'how', render: (x) => esc(x.how) + (x.link && x.to !== here ? ` \u00b7 <a class="lnk" href="${x.to}">${esc(x.link)}</a>` : '') },
  ], { compact: true }));
  root.append(p.panel);
}

/** The flag chips for one row, each with its evidence in the title. "No
    category yet" is not one of them: the Category column says it. */
export function flagChips(r) {
  const f = r.flags || {};
  const out = [];
  if (f.drove_after) {
    out.push(pill('still driving', 'bad', `${countOf(f.drove_after.days, 'day')} with a completed trip after their last working day, `
      + `${dateStr(f.drove_after.last_working_day)} (${countOf(f.drove_after.trips, 'trip')}), the last on ${dateStr(f.drove_after.last_day)}`));
  }
  if (f.still_live) {
    const bits = (f.still_live.accounts || []).map((a) => `${sourceLabel(a.platform)} account ${a.state} (roster read ${dateStr(a.seen)})`);
    if (f.still_live.car) bits.push(`car ${f.still_live.car.plate} on their account on ${dateStr(f.still_live.car.day)}`);
    out.push(pill('still live', 'bad', bits.join('; ') || 'the evidence is not shown to your role'));
  }
  if (f.owes?.state === 'owes') out.push(pill(`owes ${money(f.owes.amount)}`, 'warn', 'advances and deductions outstanding on their driver account; cash they may hold is not in this figure'));
  else if (f.owes?.state === 'credit') out.push(`<span class="dim" title="advances and deductions net in their favour">in credit ${esc(money(-f.owes.amount))}</span>`);
  else if (f.owes?.state === 'nothing_recorded') out.push(`<span class="ent-off" title="${esc(f.owes.reason || '')}">owes: nothing recorded</span>`);
  else if (f.owes?.state === 'settled') out.push('<span class="dim" title="advances and deductions net to nothing">owes nothing</span>');
  if (f.nearing_90) {
    out.push(pill(f.nearing_90.days_left < 0 ? 'day 91 passed' : `day 91 in ${countOf(f.nearing_90.days_left, 'day')}`, 'plat',
      `New since ${dateStr(r.new_since)}; moves to Commissioned on ${dateStr(f.nearing_90.day91)}`));
  }
  return out.join(' ');
}

export function canCategorise() {
  return who.signedIn === true && who.kind === 'user' && !who.preview && canDo('drivers.categorise');
}

/* The two tabs: who is in which category, and the tiers. */
const TABS = [{ id: 'categories', label: 'Categories' }, { id: 'tiers', label: 'Tiers' }];
/* WHAT THE TIER FIGURE IS (CAL-K5, 2026-12-17; TIERNET, 2026-12-18). The
   column was headed "Net money in" while Bolt and Yango sat in it at their
   trip prices BEFORE their commission (2.9% of November's base, 18% of one
   driver's). The operator then decided Bolt and Yango count AFTER their
   commission (src/driver_tiers.js header): Bolt's own net per booking it
   sent an order for, Yango's own fee per booking from its payment ledger,
   and otherwise the share each platform kept of the month's bookings it did
   send orders for — measured per month and sent by the route as
   `commission` {bolt, yango: {kept, bookings}}. The figure is said wherever
   it is named: the month's sentence states the month's measured shares, the
   threshold form (which serves every month) the rule. The hotel stays at its
   fares, and the sentence says its own platform fee is not taken off —
   that was not part of the decision. */
/* Each sentence says exactly what the share was measured on (the review of
   TIERNET, 2026-12-18). Bolt sent orders for 298 November 2026 bookings, but
   the share is over the 144 of them that carry a price (src/driver_tiers.js
   kept: priced, in the money); "the 144 bookings it did send orders for" was
   not true. Yango's own figure is a fee in its payment ledger, not an order,
   so the rule names both sources. And Bolt's share is said as what it is,
   1 − Σ Bolt's net / Σ price, not "what Bolt kept": a Bolt trip price is
   ride + booking fee − tip, so on tipped orders the two part (November
   2026: 30.34% against 30.36% for commission + booking fee, which rounds
   to a different figure). */
const TIER_BASIS_RULE = 'The tier base is after each platform\u2019s commission: Uber after its fee; Bolt and Yango after theirs \u2014 the platform\u2019s own figure for every booking it gave one for (Bolt\u2019s order, Yango\u2019s payment ledger), otherwise less the share it kept of that month\u2019s priced bookings it did give one for; the hotel at its fares, its platform fee not taken off.';
/* A MONTH WORKED OUT BEFORE THE BASE WAS NETTED (the review of TIERNET).
   Its rows carry no commission basis, so the route's `commission` is null,
   and their figure is driver_day.money: Bolt and Yango at their trip PRICES.
   This fell through to the netted rule, so the page said "after each
   platform's commission" over gross figures. On production that is every
   November 2026 row from the deploy until the next tier pass (00:20 or 12:20
   Dubai) works the month out again. A month not yet final is last month,
   and the pass works last month out at every run. */
const tierBasisBefore = (m, final) => `The tier base for ${m} was worked out before Bolt and Yango counted after their commission: Uber after its fee, Bolt and Yango at their trip prices before their commission, the hotel at its fares.${final ? '' : ' It is worked out again, after their commission, at the next run (00:20 or 12:20 Dubai).'}`;
const pctOf = (k) => `${(Number(k) * 100).toFixed(1)}%`;
/* `c` is the route's month basis; null either because the reader does not
   hold EARN (shaped away: the rule, with no figures behind it) or because
   the month was worked out before the base was netted (above). */
function tierBasis(c, month, { noEarn = false, final = false } = {}) {
  if (noEarn) return TIER_BASIS_RULE;
  if (!c) return tierBasisBefore(monthLong(month), final);
  const m = monthLong(month);
  const part = (x, have, none) => (!x || x.kept == null ? none : have(pctOf(x.kept), fmt(x.bookings)));
  const bolt = part(c.bolt,
    (p, n) => `Bolt after its commission \u2014 Bolt\u2019s own net for each booking it sent an order for (its commission and the rider\u2019s booking fee off), otherwise less the ${p} by which Bolt\u2019s own net fell short of the price on the ${n} priced ${m} bookings it did send orders for`,
    `Bolt sent no order for a priced ${m} booking, so its commission could not be measured \u2014 a driver with Bolt money it sent no order for has no tier`);
  const yango = part(c.yango,
    (p, n) => `Yango after its commission \u2014 less its own fee for each booking its payment ledger carries one for, otherwise less the ${p} Yango kept of the price of the ${n} priced ${m} bookings the ledger carries a fee for`,
    `Yango\u2019s payment ledger carries no fee for a priced ${m} booking, so its commission could not be measured \u2014 a driver with Yango money it carries no fee for has no tier`);
  return `The tier base is after each platform\u2019s commission: Uber after its fee; ${bolt}; ${yango}; the hotel at its fares, its platform fee not taken off.`;
}
const tabs = (on) => tabBar(TABS, on, (id) => (id === 'tiers' ? href('driver-category', 'tiers') : href('driver-category')));

export async function renderDriverCategory(root, param = null, sub = null) {
  if (param === 'tiers') return renderTiers(root, sub);
  const gen = currentGen();
  root.append(tabs('categories'));
  const wantCat = CAT_KEYS.includes(param) ? param : null;
  const wantFlag = FLAG_KEYS.includes(sub) ? sub : null;
  const tilesP = panel('Categories today', 'Click a figure to list the people behind it.', 'dcat-counts');
  const flagsP = panel('Checks', 'What needs a person\u2019s attention. Click one to list the people.', 'dcat-flags');
  const editP = panel('Set a category', null, 'dcat-edit');
  const histP = panel('History', null, 'dcat-history');
  const tblP = panel('Drivers by category', null, 'dcat-people');
  const meanP = panel('What each category means', 'And how the driver is paid.', 'dcat-means');
  const setupAt = el('div');
  root.append(setupAt, tilesP.panel, flagsP.panel, editP.panel, tblP.panel, meanP.panel);
  loading(tilesP.body); loading(tblP.body);

  const [data, th] = await Promise.all([
    api(`/api/driver-category?_=${Date.now()}`).catch((e) => ({ _err: e })),
    api(`/api/driver-category/thresholds?_=${Date.now()}`).catch((e) => ({ _err: e }))]);
  if (!alive(gen)) return;
  if (data._err) {
    tilesP.body.innerHTML = ''; tblP.panel.remove(); flagsP.panel.remove(); editP.panel.remove(); meanP.panel.remove();
    const m = data._err.message || String(data._err);
    tilesP.body.append(note(`The categories could not be read: ${m}`, 'bad'));
    answer(root, 'driver-category', { err: m });
    return;
  }
  const work = workOf(data.rows || []);
  const rows = work.people;
  const rules = data.rules || {};
  const days = rules.not_set_days || 60;
  const byId = new Map(rows.map((r) => [r.person_id, r]));
  /* What this reader's role does not see: from the answer's own _withheld,
     and from the role's levels (a class with nothing to hide in this answer
     is still not the reader's). */
  const wh = data._withheld || {};
  /* The route says what this reader sees on it (data.sees): the HR officer
     sees bookings and driver cash HERE though the role holds neither
     elsewhere. Failing that, the role's own levels. */
  const hidden = (cls) => Boolean(cls) && (cls in wh
    || (data.sees && cls in data.sees ? data.sees[cls] !== true : levelOf(cls) !== 'F'));
  const noBK = hidden('BK');
  const picked = new Set();
  const drove180 = (r) => Boolean(r.last_trip) && daysAgo(r.last_trip) <= ACTIVE_DAYS;

  /* ONE LIST, FOUR WAYS IN: the working list (no category, drove in the last
     60 days), everybody who drove in the last 180, every record, or one
     category or check from the address. The bare address opens the working
     list while anybody is on it. */
  const listKey = wantFlag || wantCat ? null : param === 'all' || param === 'recent' ? param : noBK ? 'all' : work.todo ? 'not_set' : 'recent';
  const flag = wantFlag || (listKey === 'not_set' ? 'not_set' : null);
  const state = { term: '', tierK: '' };
  const inList = (r) => (listKey === 'recent' ? drove180(r) : true) && catMatches(r, wantCat) && (!flag || flagOn(r, flag));
  const listSays = [
    wantCat ? CAT_KEY_LABEL[wantCat] : null,
    flag === 'not_set' ? `no category, drove in the last ${days} days` : flag ? FLAGS.find((f) => f[0] === flag)[1] : null,
    listKey === 'recent' ? `drove in the last ${ACTIVE_DAYS} days` : null,
  ].filter(Boolean).join(', ');

  /* ── the order things are made in, and the page's answer ──────────── */
  const month = th._err ? null : th.last_month;
  const sets = th._err ? null : (th.in_force?.[month] || []).length;
  const tiered = rows.filter((r) => r.tier?.tier).length;
  setUpPanel(setupAt, setUpSteps({ work, noBK, sets, month: month || rows.find((r) => r.tier)?.tier?.month || null, tiered, days }), href('driver-category', 'all', 'not_set'));
  const flagN = (k) => rows.filter((r) => flagOn(r, k)).length;
  answer(root, 'driver-category', { tab: 'categories', days, hidden: noBK, recent: work.recent, todo: work.todo, people: rows.length,
    unset: rows.filter((r) => !r.category).length, sets, month: month ? monthLong(month) : null, tiered,
    driving: noBK ? null : flagN('drove_after'), live: hidden('COND') ? null : flagN('still_live'), owes: hidden('CASH') ? null : flagN('owes') });

  /* ── the counts ───────────────────────────────────────────────────── */
  const cnt = (k) => rows.filter((r) => catMatches(r, k)).length;
  /* A nought has nobody behind it, so it is not a link to an empty list. */
  const toCat = (k) => (cnt(k) ? href('driver-category', k) : null);
  tilesP.body.innerHTML = '';
  tilesP.body.append(kpiRow([
    noBK ? { label: 'To categorize now', glance: true, na: 'who drove is not shown to your role', key: 'todo' }
      : { label: 'To categorize now', value: fmt(work.todo), key: 'todo', tone: work.todo ? 'warn' : null, to: work.todo ? href('driver-category', 'all', 'not_set') : null,
        sub: `drove in the last ${days} days, no category` },
    { label: 'Company drivers', value: fmt(cnt('company')), key: 'company', to: toCat('company'),
      sub: `New ${fmt(cnt('company.new'))} · Commissioned ${fmt(cnt('company.commissioned'))} · Fixed Salary ${fmt(cnt('company.fixed_salary'))}` },
    { label: 'Investors', value: fmt(cnt('investor')), key: 'investor', to: toCat('investor') },
    { label: 'Cancelled', value: fmt(cnt('cancelled')), key: 'cancelled', to: toCat('cancelled'),
      sub: cnt('cancelled') ? null : 'their checks start with the first one' },
    { label: 'Not yet categorized', value: fmt(cnt('unset')), key: 'unset', to: toCat('unset'), sub: `of ${countOf(rows.length, 'person record')}` },
  ]));
  if (work.company) {
    tilesP.body.append(el('p', 'cap', `${work.company === 1 ? 'One record is' : `${fmt(work.company)} records are`} the company’s own Uber account${work.company === 1 ? '' : 's'}, not ${work.company === 1 ? 'a driver' : 'drivers'}: left off.`));
  }
  const notShown = ['BK', 'CASH', 'HR', 'COND'].filter(hidden);
  if (notShown.length) {
    tilesP.body.append(note(`Your role does not see ${notShown.map((c) => CLASS_WORD[c]).join(', ')}, so the cells and checks built on them `
      + 'say \u201cnot shown\u201d rather than a value. The Owner can change what a role sees on the Access page.'));
  }

  /* ── the checks ───────────────────────────────────────────────────── */
  flagsP.body.innerHTML = '';
  const fl = el('div', 'chips');
  /* A cancelled driver with nothing on their account is not one who owes
     nothing: counted beside the debt, never as part of the nought. */
  const judged = rows.filter((r) => r.flags?.owes).length;
  const unknown = rows.filter((r) => r.flags?.owes?.state === 'nothing_recorded').length;
  fl.innerHTML = CHECKS.map(([k, label, , cls]) => {
    if (hidden(cls)) {
      return `<span class="chip" data-flag="${k}" title="${esc(CLASS_WORD[cls])} are not shown to your role">${esc(label)} \u00b7 not shown</span>`;
    }
    const n = flagN(k);
    const on = flag === k;
    return `<a class="chip${on ? ' on' : ''}" data-flag="${k}"${on ? ' aria-current="true"' : ''} href="${on && wantFlag ? href('driver-category', wantCat || 'all') : href('driver-category', wantCat || 'all', k)}">${esc(label)} \u00b7 ${fmt(n)}${k === 'owes' && unknown ? ` (${fmt(unknown)} not known)` : ''}</a>`;
  }).join(' ');
  flagsP.body.append(fl);
  flagsP.body.append(el('p', 'cap', judged ? `The last three look at ${countOf(judged, 'driver')} whose contract ended or has an end date.`
    : hidden('CASH') ? 'The last three look at drivers whose contract ended or has an end date. What they owe is not shown to your role.'
      : 'Nobody is marked Cancelled yet, so the last three have nobody to look at.'));
  flagsP.body.append(note([
    esc(data.notes?.still_live || ''), esc(data.notes?.owes || ''),
    `A New Driver moves to Commissioned on day ${fmt((rules.new_days || 90) + 1)} counted from their \u201cNew since\u201d date, by the daily job, and is listed here ${fmt(rules.nearing_days || 14)} days before.`,
  ].filter(Boolean).join(' ')));

  /* ── the editor ───────────────────────────────────────────────────── */
  const editable = canCategorise();
  editP.body.innerHTML = '';
  if (!editable) {
    editP.body.append(note(who.signedIn
      ? 'Your role reads categories but does not set them. The HR officer, the Operations manager and the Owner set them.'
      : 'Sign in to set a category: every change records who made it. The HR officer, the Operations manager and the Owner set them.'));
  } else {
    const f = el('form', 'dcat-form');
    f.innerHTML = `
      <p class="cap" id="dcf-who">Tick people in the table, or press <b>Set</b> on one row.</p>
      <div class="dcf-grid">
        <label>Category <select name="category" required>
          <option value="">Choose…</option><option value="company">Company</option>
          <option value="investor">Investor</option><option value="cancelled">Cancelled</option></select></label>
        <label data-for="company">Subcategory <select name="subcategory">
          ${Object.entries(SUB_LONG).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        <label>Effective from <input type="date" name="effective_from"></label>
        <label data-for="new">New since <input type="date" name="new_since"></label>
        <label data-for="cancelled">Last working day <input type="date" name="last_working_day"></label>
        <label data-for="cancelled">Cancellation date <input type="date" name="cancelled_on"></label>
        <label data-for="cancelled">Reason <select name="cancel_reason">
          ${Object.entries(REASON_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        <label class="wide">Note <input type="text" name="note" maxlength="500" placeholder="Optional; required when the reason is Other"></label>
      </div>
      <p class="cap" id="dcf-hint"></p>
      <div class="dcf-act"><button type="submit" class="btn primary">Save</button> <button type="button" class="btn" id="dcf-clear">Clear the selection</button></div>
      <div id="dcf-out"></div>`;
    dayFields(f); editP.body.append(f);
    const $f = (n) => f.elements.namedItem(n);
    const sync = () => {
      const c = $f('category').value;
      const isNew = c === 'company' && $f('subcategory').value === 'new';
      f.querySelectorAll('[data-for]').forEach((l) => { l.hidden = l.dataset.for === 'new' ? !isNew : l.dataset.for !== c; });
      const n = picked.size;
      f.querySelector('#dcf-who').innerHTML = n
        ? `Setting <b>${countOf(n, 'person', 'people')}</b>: ${[...picked].slice(0, 6).map((id) => esc(byId.get(id)?.name || `p${id}`)).join(', ')}${n > 6 ? ', \u2026' : ''}.`
        : 'Tick people in the table, or press <b>Set</b> on one row.';
      f.querySelector('#dcf-hint').textContent = c === 'cancelled'
        ? 'A cancellation takes effect on its cancellation date unless you give another date.'
        : isNew
          ? `A tier needs the category to cover a whole month, so date it from when they actually started. Day ${(rules.new_days || 90) + 1} is New since + ${rules.new_days || 90} days. Left empty: their current start if they are already a New Driver, otherwise the effective date. A start already ${rules.new_days || 90} days gone is moved to Commissioned at the next daily run.`
          : 'Left empty, the effective date is today. A change dated before a later one is kept, but the later one still applies.'
            + (c === 'company' || c === 'investor'
              ? ' A tier needs the category to cover a whole month: for last month\u2019s tier, date it from when they actually started.' : '');
      f.querySelector('button[type=submit]').disabled = !n;
    };
    f.oninput = sync;
    f.querySelector('#dcf-clear').onclick = () => { picked.clear(); drawTable(); sync(); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const out = f.querySelector('#dcf-out');
      const c = $f('category').value;
      const body = { person_ids: [...picked], category: c, effective_from: $f('effective_from').value || null, note: $f('note').value || null };
      if (c === 'company') body.subcategory = $f('subcategory').value;
      if (c === 'company' && body.subcategory === 'new' && $f('new_since').value) body.new_since = $f('new_since').value;
      if (c === 'cancelled') Object.assign(body, { last_working_day: $f('last_working_day').value || null, cancelled_on: $f('cancelled_on').value || null, cancel_reason: $f('cancel_reason').value });
      out.innerHTML = '';
      try {
        const r = await post('/api/driver-category', body);
        const said = [`Saved for ${countOf(r.written, 'person', 'people')}.`];
        if (r.unchanged?.length) said.push(`${countOf(r.unchanged.length, 'person', 'people')} already had exactly this, so nothing was added for them.`);
        for (const s of r.shadowed || []) {
          said.push(`${byId.get(s.person_id)?.name || `p${s.person_id}`}: kept, but a later change still applies today \u2014 ${catText(s.current)} from ${shortDay(s.current.since)}.`);
        }
        for (const m of r.will_move || []) {
          said.push(`${byId.get(m.person_id)?.name || `p${m.person_id}`}: New since ${shortDay(m.new_since)}, so day 91 (${shortDay(m.day91)}) has passed: they will be moved to Commissioned at the next daily run.`);
        }
        /* Drawn again from a fresh read, so the counts, the flags and the
           table all show the save; the answer rides across the redraw. */
        flash = { text: said.join(' '), tone: r.shadowed?.length || r.will_move?.length ? 'warn' : 'ok' };
        if (alive(gen)) window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (e) { out.append(note(e.body?.detail || e.message || String(e), 'bad')); }
    };
    editP.sync = sync;
    editP.fill = (r) => {
      $f('category').value = r.category || '';
      if (r.subcategory) $f('subcategory').value = r.subcategory;
      $f('effective_from').value = '';
      $f('new_since').value = r.new_since || '';
      $f('last_working_day').value = r.last_working_day || '';
      $f('cancelled_on').value = r.cancelled_on || '';
      if (r.cancel_reason) $f('cancel_reason').value = r.cancel_reason;
      $f('note').value = '';
      sync();
      editP.panel.scrollIntoView({ block: 'nearest' });
    };
    sync();
    if (flash) { f.querySelector('#dcf-out').append(note(flash.text, flash.tone)); flash = null; }
  }

  /* ── one person's history ─────────────────────────────────────────── */
  /* Each click is numbered: an answer for an earlier click that lands after a
     later one is dropped, or A's history would sit under B's name (the
     review of 2026-12-17). */
  let histSeq = 0;
  const openHistory = async (id) => {
    const mine = ++histSeq;
    if (!histP.panel.isConnected) tblP.panel.before(histP.panel);
    histP.body.innerHTML = ''; loading(histP.body);
    histP.panel.querySelector('h3').textContent = `History \u2014 ${byId.get(id)?.name || `p${id}`}`;
    try {
      const h = await api(`/api/driver-category/${id}/history?_=${Date.now()}`);
      if (!alive(gen) || mine !== histSeq) return;
      histP.body.innerHTML = '';
      histP.body.append(el('p', 'cap', `Now: ${catBadge(h.current || {}, { next: h.next })} `
        + `${h.day91 ? `\u00b7 New since ${esc(dateStr(h.new_since))}, day 91 ${esc(dateStr(h.day91))} ` : ''}`
        + `\u00b7 ${entity('driver', personAddr(id), 'open the driver page')}`));
      if (!h.rows.length) { histP.body.append(note('No category has ever been set for this person.')); return; }
      histP.body.append(tableFrom(h.rows, [
        { label: 'Set', key: 'set_at', render: (x) => `${dateStr(x.set_at)} <small class="dim">${esc(x.set_by || '')}</small>` },
        { label: 'Category', key: 'category', render: (x) => catBadge(x) + (x.is_current ? ' <small>in force</small>' : x.is_next ? ' <small>dated ahead</small>' : '') },
        { label: 'Effective from', key: 'effective_from', render: (x) => esc(dateStr(x.effective_from)) },
        { label: 'New since', key: 'new_since', absent: 'only a New Driver has one', render: (x) => esc(x.new_since ? dateStr(x.new_since) : '') },
        { label: 'Source', key: 'source', render: (x) => (x.source === 'auto_90_day' ? 'the 90-day rule' : 'by hand') },
        { label: 'Note', key: 'note', absent: 'none was written', render: (x) => esc(x.note || '') },
      ]));
    } catch (e) {
      if (!alive(gen) || mine !== histSeq) return;
      histP.body.innerHTML = ''; histP.body.append(note(`The history could not be read: ${e.message || e}`, 'bad'));
    }
  };

  /* ── the list ─────────────────────────────────────────────────────── */
  const chips = el('div', 'chips');
  const chip = (on, to, words, n) => `<a class="chip${on ? ' on' : ''}" href="${to}"${on ? ' aria-current="true"' : ''}>${esc(words)} \u00b7 ${n}</a>`;
  chips.innerHTML = [
    noBK ? '' : chip(flag === 'not_set' && !wantCat, href('driver-category', 'all', 'not_set'), `To categorize now (${days} days)`, fmt(work.todo)),
    noBK ? '' : chip(listKey === 'recent', href('driver-category', 'recent'), `Drove in the last ${ACTIVE_DAYS} days`, fmt(rows.filter(drove180).length)),
    chip(listKey === 'all', href('driver-category', 'all'), 'Everyone', fmt(rows.length)),
    wantCat || (flag && flag !== 'not_set') ? chip(true, href('driver-category', wantCat || 'all', wantFlag), listSays, fmt(rows.filter(inList).length)) : '',
  ].join('');
  const base = rows.filter(inList);
  /* A column nobody on this list has a value in is left out: Tier read "no
     tier" on all 323 rows, HR number is HR's own or nothing, and the checks
     column repeated the category. */
  const withHr = hidden('HR') || base.some((r) => hrNumbers(r).length);
  const tierMonth = rows.find((r) => r.tier)?.tier?.month || null;
  const withTier = base.some((r) => r.tier?.tier);
  const withFlags = base.some((r) => flagChips(r));
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input id="dcq" type="search" placeholder="Search by name${withHr && !hidden('HR') ? ', HR number' : ''} or platform\u2026">
    ${withTier ? `<select id="dctier" aria-label="Tier"><option value="">Every tier</option>${TIER_KEYS.map((k) => `<option value="${k}">${esc(TIER_KEY_LABEL[k])}</option>`).join('')}</select>` : ''}
    <span class="cap" id="dcn"></span>`;
  tblP.panel.insertBefore(chips, tblP.body);
  tblP.panel.insertBefore(bar, tblP.body);
  const cols = [
    ...(editable ? [{ label: '', key: '_pick', render: (r) => `<input type="checkbox" data-pick="${r.person_id}"${picked.has(r.person_id) ? ' checked' : ''} aria-label="choose ${esc(r.name || '')}">` }] : []),
    { label: 'Driver', key: 'name', render: (r) => entity('driver', personAddr(r.person_id), r.name || `p${r.person_id}`) },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(fleetLabel(r.fleet_id)) : '<span class="ent-off" title="no day of work and no platform account names a fleet">\u2014</span>') },
    ...(withHr ? [{ label: 'HR number', key: '_hr', sortValue: (r) => hrNumbers(r).join(' '), render: (r) => (hidden('HR') ? withheldCell('HR')
      : hrNumbers(r).length ? esc(hrNumbers(r).join(', '))
        : `<span class="ent-off" title="${r.hr_employee_ids?.length ? 'HR has a record of this person without an employee number' : 'none of their accounts is on the latest HR export'}">\u2014</span>`) }] : []),
    { label: 'Platforms', key: 'platforms', render: (r) => (r.platforms || []).map((p) => pill(sourceLabel(p), 'plat')).join('') },
    { label: 'Last trip', key: 'last_trip', render: (r) => (noBK ? withheldCell('BK')
      : r.last_trip ? `${dateStr(r.last_trip).replace(/ /g, '\u00a0')}<small class="csub">${daysAgo(r.last_trip) <= 0 ? 'today' : `${countOf(daysAgo(r.last_trip), 'day')} ago`}</small>` : '<span class="ent-off">never</span>') },
    /* Since and who set it ride under the badge: two columns of their own
       pushed the Set button off a 1440-pixel screen. */
    { label: 'Category', key: '_cat', sortValue: (r) => CAT_KEYS.indexOf(catKey(r)),
      render: (r) => catBadge(r) + (r.category
        ? `<br><small class="dim">since ${esc(dateStr(r.since))} \u00b7 ${r.source === 'auto_90_day' ? 'the 90-day rule' : esc(r.set_by || 'unknown')}</small>` : '') },
    /* Last month's tier: provisional until the 5th, then final. */
    ...(withTier ? [{ label: tierMonth ? `Tier, ${monthLong(tierMonth)}` : 'Tier', key: '_tier', sortValue: (r) => ['A', 'B', 'C'].indexOf(r.tier?.tier ?? 'none'),
      render: (r) => tierBadge(r.tier) }] : []),
    ...(withFlags ? [{ label: 'Checks', key: '_flags', sortValue: (r) => FLAG_KEYS.filter((k) => k !== 'not_set' && flagOn(r, k)).length, render: flagChips }] : []),
    /* No History button where nothing was ever set: a change is never
       deleted, so no category and none dated ahead means no history. */
    ...(editable || base.some((r) => r.category || r.next) ? [{ label: '', key: '_act', render: (r) => (r.category || r.next ? `<button type="button" class="btn" data-hist="${r.person_id}">History</button>` : '')
      + (editable ? ` <button type="button" class="btn" data-set="${r.person_id}">Set</button>` : '') }] : []),
  ];
  const listNow = () => base.filter((r) => (!state.tierK || (r.tier && tierKey(r.tier) === state.tierK))
    && (!state.term || `${r.name || ''} ${hidden('HR') ? '' : hrNumbers(r).join(' ')} ${(r.platforms || []).map(sourceLabel).join(' ')} ${(r.platforms || []).join(' ')}`.toLowerCase().includes(state.term)));
  function drawTable() {
    const list = listNow();
    bar.querySelector('#dcn').innerHTML = `Showing ${fmt(list.length)} of ${fmt(rows.length)}${listSays ? ` (${esc(listSays)})` : ''}`
      + (listKey === 'all' ? '' : ` \u00b7 <a class="lnk" href="${href('driver-category', 'all')}">Show all ${fmt(rows.length)}</a>`);
    tblP.body.innerHTML = '';
    if (!list.length) { tblP.body.append(note(state.term ? `Nobody here matches \u201c${state.term}\u201d.` : flag === 'not_set' ? `Everybody who drove in the last ${days} days has a category.` : 'Nobody is on this list.')); return; }
    const done = list.filter((r) => r.category).length;
    /* The longest silent last on the working list: who drove yesterday first. */
    const sorted = noBK ? list : [...list].sort((a, b) => String(b.last_trip || '').localeCompare(String(a.last_trip || '')));
    tblP.body.append(tableFrom(sorted, cols, { sortable: true, sortId: 'dcat', ...(withFlags ? { defaultSort: { key: '_flags', dir: 'desc' } } : {}),
      foot: { label: '', name: countOf(list.length, 'driver'), _cat: `${fmt(done)} categorized` } }));
  }
  tblP.body.addEventListener('change', (e) => {
    const id = Number(e.target?.dataset?.pick);
    if (!id) return;
    if (e.target.checked) picked.add(id); else picked.delete(id);
    editP.sync?.();
  });
  tblP.body.addEventListener('click', (e) => {
    const h = e.target.closest?.('[data-hist]');
    if (h) { e.preventDefault(); openHistory(Number(h.dataset.hist)); return; }
    const s = e.target.closest?.('[data-set]');
    if (s && editP.fill) { const id = Number(s.dataset.set); picked.clear(); picked.add(id); drawTable(); editP.fill(byId.get(id) || {}); }
  });
  bar.querySelector('#dcq').oninput = (e) => { state.term = e.target.value.trim().toLowerCase(); drawTable(); };
  if (withTier) bar.querySelector('#dctier').onchange = (e) => { state.tierK = e.target.value; drawTable(); };
  drawTable();

  /* ── what each one means ──────────────────────────────────────────── */
  const kinds = ['company.new', 'company.commissioned', 'company.fixed_salary', 'investor', 'cancelled', 'unset'];
  meanP.body.append(tableFrom(kinds.map((k) => ({ k, n: cnt(k) })), [
    { label: 'Category', key: 'k', render: (x) => `<a class="ent" href="${href('driver-category', x.k)}">${esc(CAT_KEY_LABEL[x.k])}</a>` },
    { label: 'What it means', key: '_m', render: (x) => esc(CAT_MEANS[x.k]) },
    { label: 'People today', key: 'n', num: true, render: (x) => fmt(x.n) },
  ], { compact: true, foot: { label: 'Every person record', n: fmt(rows.length) } }));

  /* Only when somebody is or was an investor (investor_fees.js). Marking one
     redraws this page, so the panel appears with the category that needs it. */
  await investorFees(editP.panel, { editable, live: () => alive(gen), redraw: () => { if (alive(gen)) window.dispatchEvent(new HashChangeEvent('hashchange')); } });
}

/* ══ THE TIERS TAB (FIX-STATUS TIER) ═════════════════════════════════════
   #driver-category/tiers[/YYYY-MM]. The threshold sets in force for the
   month shown, adding one (or stopping a group's own), the month's tiers with
   each reason, and the override. Writes need a signed-in holder of
   tiers.configure (the Owner, Management, Operations); everyone else reads. */
export const canConfigureTiers = () => who.signedIn === true && who.kind === 'user' && !who.preview && canDo('tiers.configure');
const groupLabel = (s) => [s.fleet_id ? fleetLabel(s.fleet_id) : 'Every fleet',
  s.category ? (s.category === 'company' ? (s.subcategory ? `Company \u00b7 ${SUB_LONG[s.subcategory]}` : 'Company') : 'Investor') : 'every tiered driver']
  .join(' \u00b7 ');
const shiftMonth = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};
let tierFlash = null;
/* Two decimals, no "AED": the column head carries the unit. */
const aed = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Did they drive at all that month? A person with no day of work and no
    money has no tier base; AED 0.00 said they drove for nothing. */
export const idle = (r) => !(Number(r.days_driven) > 0) && !(Number(r.revenue) !== 0 && r.revenue != null) && !(Number(r.money_gross) > 0);

/** The rows with no tier, grouped by the reason the server gave. */
export function reasonsOf(rows) {
  const by = new Map();
  for (const r of rows) {
    if (r.tier) continue;
    const key = r.reason || 'none';
    if (!by.has(key)) by.set(key, { key, why: r.reason_text || 'no reason was recorded', n: 0 });
    by.get(key).n += 1;
  }
  return [...by.values()].sort((a, b) => b.n - a.n);
}

/** THE TIER BASE, ADDED UP: what the drivers' money was before Bolt's and
    Yango's commission, what came off for each, and what is left. Only rows
    whose figure is known are in it, so the lines meet the total to the fil;
    `unknown` counts the drivers whose commission could not be measured. */
export function baseOf(rows, commission) {
  const has = rows.filter((r) => r.revenue != null && !idle(r));
  if (!has.length) return { drivers: 0, unknown: rows.filter((r) => r.revenue == null && r.money_gross != null).length };
  const c = (k) => has.reduce((a, r) => a + Math.round(Number(r[k] || 0) * 100), 0) / 100;
  const v = has.map((r) => Number(r.revenue)).sort((a, b) => a - b);
  const mid = v.length >> 1;
  const netted = Boolean(commission) && has.every((r) => r.money_gross != null);
  return { drivers: has.length, total: c('revenue'), median: v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) * 50) / 100, highest: v.at(-1),
    unknown: rows.filter((r) => r.revenue == null && r.money_gross != null).length,
    ...(netted ? { gross: c('money_gross'), bolt: c('bolt_off'), yango: c('yango_off') } : {}) };
}
function drawBase(host, b, month, { noEarn, final, commission }) {
  host.innerHTML = '';
  if (noEarn) { host.append(note(`Your role does not see what a driver brings in, so the sum is not shown. ${TIER_BASIS_RULE}`)); return; }
  if (!b.drivers) { host.append(note(`No driver has a tier base for ${monthLong(month)}.`)); return; }
  const share = (x, own, none) => (!x || x.kept == null ? none : `${own}; for the rest ${pctOf(x.kept)}, measured on ${countOf(x.bookings, 'priced booking')}`);
  host.append(statement([
    b.gross == null ? null : { label: 'Revenue before Bolt\u2019s and Yango\u2019s commission', value: money(b.gross), note: `${countOf(b.drivers, 'driver')}. Uber is already after its fee; hotel trips are at their fares.` },
    b.gross == null ? null : { label: 'Less: Bolt\u2019s commission and booking fee', value: `\u2212${money(b.bolt)}`, note: share(commission.bolt, 'Bolt\u2019s own figure for each order it sent', `Bolt sent no order for a priced booking in ${monthLong(month)}`) },
    b.gross == null ? null : { label: 'Less: Yango\u2019s commission', value: `\u2212${money(b.yango)}`, note: share(commission.yango, 'Yango\u2019s own fee for each booking it lists', `Yango listed no fee for a priced booking in ${monthLong(month)}`) },
    b.gross == null ? null : { label: 'Less: hotel platform fee', na: 'Not taken off: it was not part of the tier decision.' },
    { label: T.TIER_BASE, kind: 'total', value: money(b.total), note: `Median ${money(b.median)} a driver, highest ${money(b.highest)}.` },
  ]));
  if (b.unknown) host.append(el('p', 'cap', `${countOf(b.unknown, 'driver')} not in it: the commission on part of their trips is not known.`));
  host.append(note(`${DEF[T.TIER_BASE]} ${tierBasis(commission, month, { final })}`));
}

export async function renderTiers(root, monthParam = null) {
  const gen = currentGen();
  root.append(tabs('tiers'));
  const setupAt = el('div');
  const monthP = panel('Tiers', null, 'tier-month');
  const baseP = panel('How the tier base is built', 'Revenue after platform commission; hotel trips at their fares.', 'tier-base');
  const ovP = panel('Override a tier', null, 'tier-override');
  const setsP = panel('Thresholds', null, 'tier-sets');
  const addP = panel('Add a threshold set', null, 'tier-add');
  /* The month's tiers first: they are what the reader came for. The marks
     they are judged by, and the form that sets them, come after. */
  root.append(setupAt, monthP.panel, baseP.panel, ovP.panel, setsP.panel, addP.panel);
  loading(setsP.body); loading(monthP.body);
  const asked = /^\d{4}-\d{2}$/.test(String(monthParam || '')) ? monthParam : null;
  const [th, tm, list] = await Promise.all([
    api(`/api/driver-category/thresholds?${asked ? `month=${asked}&` : ''}_=${Date.now()}`).catch((e) => ({ _err: e })),
    api(`/api/driver-category/tiers?${asked ? `month=${asked}&` : ''}_=${Date.now()}`).catch((e) => ({ _err: e })),
    /* For the checklist: how many who drove have a category. */
    api(`/api/driver-category?_=${Date.now()}`).catch((e) => ({ _err: e })),
  ]);
  if (!alive(gen)) return;
  /* The month shown: the address's, else last month — worked out here when
     neither read answered, so a failed read is still said, not thrown. */
  const month = asked || th.last_month || tm.month || shiftMonth(dubaiDay().slice(0, 7), -1);
  const editable = canConfigureTiers();
  const work = list._err ? null : workOf(list.rows || []);
  const noBK = !list._err && ('BK' in (list._withheld || {}) || (list.sees && 'BK' in list.sees ? list.sees.BK !== true : levelOf('BK') !== 'F'));
  /* The company's own accounts are judged by nobody (companyRecords()). */
  const people = (tm.rows || []).filter((r) => !r.company_account);
  const sets = th._err ? null : (th.in_force?.[month] || []).length;
  const tieredN = tm._err ? null : people.filter((r) => r.tier).length;
  setUpPanel(setupAt, setUpSteps({ work, noBK, sets, month, tiered: tieredN, days: list.rules?.not_set_days || 60 }), href('driver-category', 'tiers'));
  /* A save's answer rides across the redraw, to the panel it belongs to —
     and only while this render is still the page. */
  const redraw = (text, tone, where) => {
    if (!alive(gen)) return;
    tierFlash = { text, tone, where };
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  /* One click, one write: a button is off while its POST is out. */
  const once = async (btn, fn) => {
    if (btn.disabled) return;
    btn.disabled = true;
    try { await fn(); } finally { btn.disabled = false; }
  };

  /* ── the sets in force ─────────────────────────────────────────────── */
  setsP.body.innerHTML = '';
  if (th._err) setsP.body.append(note(`The thresholds could not be read: ${th._err.message || th._err}`, 'bad'));
  else {
    setsP.panel.querySelector('h3').textContent = `Thresholds in force for ${monthLong(month)}`;
    setsP.body.append(el('p', 'cap', esc(th.rule || '')));
    const live = th.in_force?.[month] || [];
    if (!live.length) {
      setsP.body.append(note(`No threshold set is in force for ${monthLong(month)}, so nobody has a tier for it: each driver reads `
        + '\u201cno threshold set covers their category yet\u201d. Add one below and the month is worked out at once.', 'warn'));
    } else {
      setsP.body.append(tableFrom(live, [
        { label: 'Who it is for', key: 'category', render: (x) => esc(groupLabel(x)) },
        { label: 'Tier A from', key: 'a_from', num: true, render: (x) => esc(money(x.a_from)) },
        { label: 'Tier B from', key: 'b_from', num: true, render: (x) => esc(money(x.b_from)) },
        { label: 'Since', key: 'effective_month', render: (x) => esc(monthLong(x.effective_month)) },
        { label: 'Set by', key: 'set_by', render: (x) => `${esc(x.set_by || '')}${x.note ? ` <small class="dim">${esc(x.note)}</small>` : ''}` },
        ...(editable ? [{ label: '', key: '_stop', render: (x) => `<button type="button" class="btn" data-stop="${x.id}">Stop this set</button>` }] : []),
      ]));
      setsP.body.addEventListener('click', async (e) => {
        const b = e.target.closest?.('[data-stop]');
        if (!b) return;
        const x = live.find((s) => String(s.id) === b.dataset.stop);
        await once(b, async () => {
          try {
            await post('/api/driver-category/thresholds', { effective_month: month, fleet_id: x.fleet_id, category: x.category,
              subcategory: x.subcategory, retire: true, note: 'Stopped from the Tiers tab' });
            redraw(`From ${monthLong(month)}, ${groupLabel(x)} uses the next broader set.`, 'ok', 'sets');
          } catch (err) { setsP.body.append(note(err.body?.detail || err.message || String(err), 'bad')); }
        });
      });
    }
    const older = (th.all || []).length;
    if (older) setsP.body.append(el('p', 'cap', `${countOf(older, 'set has', 'sets have')} been added in all; every one is kept.`));
  }

  /* ── adding a set ──────────────────────────────────────────────────── */
  addP.body.innerHTML = '';
  if (!editable) {
    addP.body.append(note(who.signedIn ? 'Your role reads the thresholds but does not set them. The Owner, Management and Operations set them and override a tier.'
      : 'Sign in to set thresholds: every set records who added it. The Owner, Management and Operations set them.'));
  } else {
    const f = el('form', 'dcat-form');
    f.innerHTML = `<div class="dcf-grid">
        <label>From the month <input type="month" name="effective_month" value="${esc(month)}" required></label>
        <label>Fleet <select name="fleet_id"><option value="">Every fleet</option>${(th.fleets || []).map((x) => `<option value="${esc(x)}">${esc(fleetLabel(x))}</option>`).join('')}</select></label>
        <label>Category <select name="category"><option value="">Every tiered driver</option><option value="company">Company</option><option value="investor">Investor</option></select></label>
        <label data-for="company">Subcategory <select name="subcategory"><option value="">Every subcategory</option>${Object.entries(SUB_LONG).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        <label>A from (AED) <input type="number" name="a_from" min="0" step="1" required></label>
        <label>B from (AED) <input type="number" name="b_from" min="0" step="1" required></label>
        <label class="wide">Note <input type="text" name="note" maxlength="500"></label>
      </div>
      <p class="cap">Tier A: a tier base at or above \u201cA from\u201d. Tier B: at or above \u201cB from\u201d.</p>
      <p class="cap">Below that, Tier C. The set applies from its month on.</p>
      <p class="cap">${TIER_BASIS_RULE} Earlier months keep the set they were judged by.</p>
      <div class="dcf-act"><button type="submit" class="btn primary">Add the set</button></div><div id="tsf-out"></div>`;
    addP.body.append(f);
    const $f = (n) => f.elements.namedItem(n);
    const sync = () => { f.querySelector('[data-for="company"]').hidden = $f('category').value !== 'company'; };
    f.oninput = sync; sync();
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const body = { effective_month: $f('effective_month').value, fleet_id: $f('fleet_id').value || null, category: $f('category').value || null,
        subcategory: $f('category').value === 'company' ? ($f('subcategory').value || null) : null,
        a_from: $f('a_from').value, b_from: $f('b_from').value, note: $f('note').value || null };
      await once(f.querySelector('button[type=submit]'), async () => {
        try {
          const r = await post('/api/driver-category/thresholds', body);
          redraw(`Added for ${groupLabel(r.set)} from ${monthLong(r.set.effective_month)}.`
            + (r.recomputed?.length ? ` Worked out again: ${r.recomputed.map((x) => monthLong(x.month)).join(', ')}.` : ''), 'ok', 'add');
        } catch (e) { f.querySelector('#tsf-out').append(note(e.body?.detail || e.message || String(e), 'bad')); }
      });
    };
  }
  const flashFor = (where) => {
    if (!tierFlash || tierFlash.where !== where) return null;
    const n = note(tierFlash.text, tierFlash.tone); tierFlash = null; return n;
  };
  { const n = flashFor('add') || flashFor('sets'); if (n) (editable ? addP.body : setsP.body).append(n); }

  /* ── the month's tiers ─────────────────────────────────────────────── */
  monthP.panel.querySelector('h3').textContent = `Tiers for ${monthLong(month)}`;
  monthP.body.innerHTML = '';
  /* The months either side: a link where one was worked out, and in words
     where none was. With one month on record there was no link at all, so the
     page looked as if it had no months. */
  const first = tm.first_month || null;
  const before = shiftMonth(month, -1), after = shiftMonth(month, 1);
  const today = dubaiDay();
  const isFinal = Boolean(tm.final_from) && today >= tm.final_from;
  const nav = el('div', 'dcat-month');
  nav.innerHTML = [
    first && before >= first ? `<a class="lnk" href="${href('driver-category', 'tiers', before)}">\u2039 ${esc(monthLong(before))}</a>`
      : `<span class="dim">\u2039 ${esc(monthLong(before))}${first ? ': before the first month worked out' : ''}</span>`,
    /* "Final" is said of a tier that was given. A month nobody has a tier for
       is still open: a row with none is judged again at every run. */
    !tm.worked_out ? '' : !isFinal ? pill(`Provisional until ${dateStr(tm.final_from)}`, 'warn')
      : tieredN ? pill(`Final since ${dateStr(tm.final_from)}`, 'ok') : pill('Open: no tier given yet', 'warn'),
    after <= (th.last_month || month) ? `<a class="lnk" href="${href('driver-category', 'tiers', after)}">${esc(monthLong(after))} \u203a</a>`
      : `<span class="dim">${esc(monthLong(after))}: not over yet \u203a</span>`,
  ].filter(Boolean).join('');
  monthP.body.append(nav);
  if (tm._err) {
    const held = tm._err.name === 'WithheldError';
    monthP.body.append(note(held
      ? 'Your role does not see drivers, so the month\u2019s tiers are not shown here. The thresholds are below.'
      : `The tiers could not be read: ${tm._err.message || tm._err}`, held ? null : 'bad'));
    answer(root, 'driver-category', { tab: 'tiers', month: monthLong(month), err: held ? null : (tm._err.message || String(tm._err)), withheld: held });
    ovP.panel.remove(); baseP.panel.remove();
    return;
  }
  if (!tm.worked_out) {
    answer(root, 'driver-category', { tab: 'tiers', month: monthLong(month), none: tm.not_worked_out || 'Not worked out yet.' });
    monthP.body.append(note(tm.not_worked_out || 'Not worked out yet.')); ovP.panel.remove(); baseP.panel.remove(); return;
  }
  /* Counted here, from the rows this reader was given. */
  const cnt = (t) => people.filter((r) => (t ? r.tier === t : !r.tier)).length;
  const reasons = reasonsOf(people);
  monthP.body.append(kpiRow([
    { label: 'Tier A', value: fmt(cnt('A')), key: 'tA' }, { label: 'Tier B', value: fmt(cnt('B')), key: 'tB' },
    { label: 'Tier C', value: fmt(cnt('C')), key: 'tC' },
    { label: 'No tier', value: fmt(cnt(null)), key: 'tnone', sub: !reasons.length ? null : reasons.length === 1 ? 'all for one reason' : `for ${fmt(reasons.length)} reasons` },
  ]));
  /* ONE REASON IS SAID ONCE: "no category on the month's last day" stood on
     all 323 rows. More than one is a small table that adds up to the tile. */
  if (reasons.length === 1) monthP.body.append(el('p', 'cap', `No tier, ${fmt(reasons[0].n)} of ${fmt(people.length)}: ${esc(reasons[0].why)}.`));
  else if (reasons.length) {
    monthP.body.append(tableFrom(reasons, [{ label: 'Reason for no tier', key: 'why', render: (x) => esc(x.why) },
      { label: 'Drivers', key: 'n', num: true, render: (x) => fmt(x.n) }], { compact: true, foot: { label: 'No tier', n: fmt(cnt(null)) } }));
  }
  monthP.body.append(note(isFinal
    ? 'A tier given now never changes. A driver with no tier is judged again when HR sets their category or a threshold set is added.'
    : `Worked out again at every run until ${dateStr(tm.final_from)}, because the month\u2019s last statements can still arrive.`));
  const noEarn = levelOf('EARN') !== 'F';
  const base = baseOf(people, tm.commission);
  drawBase(baseP.body, base, month, { noEarn, final: isFinal, commission: tm.commission });
  answer(root, 'driver-category', { tab: 'tiers', month: monthLong(month), A: cnt('A'), B: cnt('B'), C: cnt('C'), no: cnt(null), people: people.length,
    unset: reasons.find((x) => x.key === 'not_set')?.n || 0, oneReason: reasons.length === 1 ? reasons[0].why : null, sets,
    todo: noBK || !work ? null : work.todo, days: list.rules?.not_set_days || 60, final: isFinal, finalOn: dateStr(tm.final_from) });
  const tstate = { term: '', k: '' };
  const tbar = el('div', 'toolbar');
  tbar.innerHTML = `<input id="tq" type="search" placeholder="Search by name\u2026">
    <select id="tk" aria-label="Tier"><option value="">Every tier</option>${TIER_KEYS.map((k) => `<option value="${k}">${esc(TIER_KEY_LABEL[k])}</option>`).join('')}</select>
    <span class="cap" id="tn"></span>`;
  monthP.body.append(tbar);
  const host = el('div'); monthP.body.append(host);
  const cols = [
    { label: 'Driver', key: 'name', render: (r) => entity('driver', personAddr(r.person_id), r.name || `p${r.person_id}`) },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(fleetLabel(r.fleet_id)) : '<span class="ent-off" title="no day of work and no platform account names a fleet">\u2014</span>') },
    { label: 'Category', key: 'category', render: (r) => esc(catText({ category: r.category, subcategory: r.subcategory })) },
    { label: `${T.TIER_BASE} (AED)`, key: 'revenue', num: true, sortValue: (r) => (r.revenue == null || idle(r) ? -1 : r.revenue), render: (r) => (noEarn ? withheldCell('EARN')
      /* AED 0.00 stood against 121 people who never drove that month, and a
         bare dash against 81 more: neither is a sum of money. */
      : idle(r) ? '<span class="ent-off">did not drive</span>'
        /* Not "see Why": an earlier reason (not set, not the whole month, a day
           short of money) is what the reason column gives when one applies, so
           the cell says its own (the review of TIERNET). */
        : r.revenue == null ? `<span class="ent-off" title="${esc(r.money_gross == null ? 'no money on file for the month'
          : `not known after commission: ${tm.reasons?.commission_unmeasured || 'the platform\u2019s commission on part of it could not be measured'}`)}">not known</span>`
          : (r.bolt_off != null || r.yango_off != null)
            /* What came OFF, not "what Bolt kept" (the review of TIERNET): a Bolt
               trip price is ride + booking fee − tip (all 64 tipped orders
               held), so price less Bolt's own net understates Bolt's take by
               the tip on a tipped order (November 2026: 7 orders, AED 82). The
               figure after is Bolt's own net either way. */
            ? `<span title="${esc([`${money(r.money_gross)} before commission`, r.bolt_off != null ? `${money(r.bolt_off)} off for Bolt` : '',
              r.yango_off != null ? `${money(r.yango_off)} off for Yango` : ''].filter(Boolean).join(' \u00b7 '))}">${esc(aed(r.revenue))}</span>`
            : esc(aed(r.revenue))) },
    { label: 'Tier', key: 'tier', sortValue: (r) => ['A', 'B', 'C'].indexOf(r.tier ?? 'none'), render: (r) => tierBadge(r) },
    ...(tieredN ? [{ label: 'Judged against (AED)', key: '_against', sortValue: (r) => r.threshold?.a_from ?? -1,
      render: (r) => (r.tier && r.threshold && !noEarn ? `A from ${esc(aed(r.threshold.a_from))}<small class="csub">B from ${esc(aed(r.threshold.b_from))}</small>` : '')
        + (r.overridden ? `<small class="csub">Overridden: ${esc(r.override_reason || '')}</small>` : '') }] : []),
    ...(reasons.length > 1 ? [{ label: 'Reason for no tier', key: 'reason_text', render: (r) => (r.tier ? '' : `<span class="dcat-why">${esc(r.reason_text || '')}</span>`) }] : []),
    ...(editable ? [{ label: '', key: '_ov', render: (r) => `<button type="button" class="btn" data-ov="${r.person_id}">Override</button>` }] : []),
  ];
  const drawT = () => {
    const list = people.filter((r) => (!tstate.k || tierKey(r) === tstate.k)
      && (!tstate.term || String(r.name || '').toLowerCase().includes(tstate.term)));
    tbar.querySelector('#tn').textContent = `Showing ${fmt(list.length)} of ${countOf(people.length, 'driver')}`;
    host.innerHTML = '';
    if (!list.length) { host.append(note('Nobody is in this view.')); return; }
    /* Best tier first, and inside a tier the most revenue first. */
    const order = (r) => ({ A: 0, B: 1, C: 2 }[r.tier] ?? 3);
    const sorted = [...list].sort((a, b) => order(a) - order(b) || (b.revenue ?? -1) - (a.revenue ?? -1));
    const has = list.filter((r) => r.revenue != null && !idle(r));
    foldRows(host, tableFrom(sorted, cols, { sortable: true, sortId: 'tiers', foot: { label: `${countOf(list.length, 'driver')}, ${fmt(has.length)} with a ${T.TIER_BASE.toLowerCase()}`,
      revenue: noEarn ? '' : aed(has.reduce((a, r) => a + r.revenue, 0)), tier: `${fmt(list.filter((r) => r.tier).length)} with a tier` } }),
    { shown: 15, total: sorted.length, noun: 'driver', key: 'tiers' });
  };
  tbar.querySelector('#tq').oninput = (e) => { tstate.term = e.target.value.trim().toLowerCase(); drawT(); };
  tbar.querySelector('#tk').onchange = (e) => { tstate.k = e.target.value; drawT(); };
  drawT();

  /* ── the override ──────────────────────────────────────────────────── */
  ovP.body.innerHTML = '';
  if (!editable) { ovP.panel.remove(); return; }
  const of = el('form', 'dcat-form');
  of.innerHTML = `<p class="cap" id="ovw">Press <b>Override</b> on a row.</p>
    <div class="dcf-grid">
      <label>Tier <select name="tier"><option value="A">Tier A</option><option value="B">Tier B</option><option value="C">Tier C</option><option value="">Clear the override</option></select></label>
      <label class="wide">Reason <input type="text" name="reason" maxlength="500" required placeholder="Required: why this tier and not the computed one"></label>
    </div>
    <div class="dcf-act"><button type="submit" class="btn primary" disabled>Save the override</button></div><div id="ovo"></div>`;
  ovP.body.append(of);
  let target = null;
  host.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-ov]');
    if (!b) return;
    target = people.find((r) => String(r.person_id) === b.dataset.ov) || null;
    of.querySelector('#ovw').innerHTML = target
      ? `Overriding <b>${esc(target.name || `p${target.person_id}`)}</b> for ${esc(monthLong(month))}: computed ${target.computed ? `Tier ${esc(target.computed)}` : 'no tier'}${target.overridden ? `, now ${esc(`Tier ${target.tier}`)} by override` : ''}.`
      : 'Press <b>Override</b> on a row.';
    of.querySelector('button[type=submit]').disabled = !target;
    ovP.panel.scrollIntoView({ block: 'nearest' });
  });
  { const n = flashFor('override'); if (n) of.querySelector('#ovo').append(n); }
  of.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!target) return;
    await once(of.querySelector('button[type=submit]'), async () => {
      try {
        const r = await post('/api/driver-category/tier-override', { person_id: target.person_id, month,
          tier: of.elements.namedItem('tier').value || null, reason: of.elements.namedItem('reason').value });
        redraw(`${target.name || `p${target.person_id}`}: ${r.tier?.overridden ? `Tier ${r.tier.tier} by override` : 'back to the computed tier'} for ${monthLong(month)}.`, 'ok', 'override');
      } catch (e) { of.querySelector('#ovo').append(note(e.body?.detail || e.message || String(e), 'bad')); }
    });
  };
}
