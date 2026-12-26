/* WHAT THE CASH AND ADVANCE PAGES STILL SHARE.
   ─────────────────────────────────────────────────────────────────────────
   Written for six pages that each drew the same "ceiling" as bars, bands and
   months. Those charts showed one upper limit in three ways and went on
   2026-12-25 (MASTER-PLAN Stage 3); what is left is what a page still uses:
   the first band of the Charging page, its two-form bars, and the sum behind
   "Upper limit of cash held (all dates)".

   THAT SUM IS NOT A BALANCE. owes.cash_taken is every cash fare ever put into
   a driver's hand, less card. What drivers hold is /api/money/cash-held
   (api/cash_held.js); nothing here works it out a second way.

   A person with a row and no cash_taken has no cash fare on record. A person
   with no row has not been measured. They are never added together. */
import { el, esc, secHead } from './ui.js';
import { fmt } from './charts.js';
import { dubaiDay } from './tz.js';

const r2 = (v) => Math.round(v * 100) / 100;
const DAY = 864e5;
const days = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

/* The 00 band, empty, for a page to put first and fill when its data lands.
   The window note says so when the page is NOT windowed: every ledger read
   here is the whole record, and a control bar reading "This month" above it
   would otherwise be read as governing it. */
export function ledgerBand(note = 'The whole record — the date range above does not apply') {
  const band = el('section', 'cband');
  const tiles = el('div');
  band.append(secHead('00', 'At a glance', note), tiles);
  return { band, tiles };
}

/* The cash-fare ceiling across a list of people from loadPeople(). */
export function ceiling(people) {
  const measured = people.filter((p) => p.owes != null);
  const carriers = measured.filter((p) => p.owes.cash_taken != null);
  const froms = carriers.map((p) => p.owes.cash_taken_from).filter(Boolean).sort();
  const tos = carriers.map((p) => p.owes.cash_taken_to).filter(Boolean).sort();
  const top = carriers.reduce((m, p) => (!m || +p.owes.cash_taken > +m.owes.cash_taken ? p : m), null);
  return {
    people: people.length,
    measured: measured.length,
    unmeasured: people.length - measured.length,
    carriers,
    n: carriers.length,
    none: measured.length - carriers.length,
    sum: r2(carriers.reduce((a, p) => a + (+p.owes.cash_taken || 0), 0)),
    /* CARD-3b: what card settled of the fares from cash_taken_card_from, already
       taken off `sum`; null when no row could take it off (the reason rides on
       each row). */
    card: carriers.some((p) => p.owes.cash_taken_card != null)
      ? r2(carriers.reduce((a, p) => a + (+p.owes.cash_taken_card || 0), 0)) : null,
    card_from: carriers.find((p) => p.owes.cash_taken_card_from)?.owes.cash_taken_card_from || null,
    /* Carriers whose card part is unknown, and the reason the first of them
       gives (the sheet never read, a failed read, no Emirates ID known) — so a
       page never calls the ceiling "less card" where card was not taken off. */
    card_unknown: carriers.filter((p) => p.owes.cash_taken_card == null).length,
    card_why: carriers.find((p) => p.owes.cash_taken_card == null && p.owes.cash_taken_card_absent_reason)?.owes.cash_taken_card_absent_reason || null,
    trips: carriers.reduce((a, p) => a + (+p.owes.cash_taken_trips || 0), 0),
    from: froms[0] || null,
    to: tos[tos.length - 1] || null,
    top,
  };
}

/* Counts in two FORMS on one scale: a measured count solid, a count of
   people with NO RECORD as the absence outline — both proportional, both
   with their number, so "347 not recorded" is not drawn as though it were a
   quantity of something. rows: [{ label, n, outline?, why? }]. */
/* A row with `na` has no count at all — not a nought — and prints its
   reason where the number would be, over a fixed-width outline. */
export function formBars(host, rows, { of = null } = {}) {
  const max = Math.max(...rows.map((r) => (r.na ? 0 : +r.n || 0)), 1);
  const w = el('div', 'hbars');
  w.innerHTML = rows.map((r) => {
    const pc = r.na ? 24 : Math.max((+r.n || 0) / max * 100, r.n ? 0.6 : 0);
    const out = r.outline || r.na;
    return `<div class="hb"${r.why ? ` title="${esc(r.why)}"` : ''}><div class="k">${esc(r.label)}</div>`
      + `<div class="track"><div class="fill${out ? ' hb-outline' : ''}" style="width:${pc.toFixed(1)}%;`
      + `${out ? '' : 'background:var(--ink)'}"></div></div>`
      + `<div class="v num">${r.na ? `<span class="ak-why">${esc(r.na)}</span>`
        : `${fmt(r.n)}${of ? `<span class="dim"> ${((+r.n || 0) / of * 100).toFixed(1)}%</span>` : ''}`}</div></div>`;
  }).join('');
  host.append(w);
}

export const daysSince = (d) => (d ? days(d, dubaiDay()) : null);
