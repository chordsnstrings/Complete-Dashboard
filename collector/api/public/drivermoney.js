/* WHAT EVERY TAB OF THE DRIVER PAGE NEEDS TO STATE ONE DRIVER'S MONEY
   (MASTER-PLAN Stage 5, the eight driver tabs).
   ─────────────────────────────────────────────────────────────────────────
   Overview, Earnings and Money read the same four answers, so they read them
   here, once, and hand them to earnglance.js, which works nothing out twice:
   the kpis (how many bookings, how many with a fare), the mix (how the riders
   paid), the money statement, and the account's own last trip for the sentence
   about a driver who did not work.

   Also here: the two statements as panels, the platform table that goes with
   them, and the "Not measured" band every tab ends with. An absent figure is
   not a tile among measured ones: a row of nine tiles of which four are dashes
   reads as four noughts (the UI audit, driver-overview 10, driver-activity 7).
   It is said once, in the band, grouped by its reason. */
import { el, esc, money, note, statement, absenceBand, tableFrom } from './ui.js';
import { qAll, windowLabel } from './data.js';
import { driverMoney } from './earnglance.js';
import { paidBy } from './bookingwords.js';
import { platformTable, fromWhere, basisList, platformName } from './finlines.js';
import { T } from './terms.js';
import { trueTile } from './access.js';

/* What the record says about a person outside any window. */
export function personRecord(p) {
  const accs = p?.accounts || [];
  const dates = (k) => accs.map((a) => a[k]).filter(Boolean).sort();
  return {
    evTrips: accs.reduce((a, x) => a + (+x.trips || 0), 0) || null,
    firstEver: dates('first_trip')[0] || p?.span?.first_trip || null,
    lastEver: dates('last_trip').pop() || p?.span?.last_trip || null,
    accountsWithTrips: accs.length,
    accounts: Math.max(accs.length, (p?.ids || []).length, (p?.platforms || []).length),
  };
}

/* Payment codes that say "cash" and are not cash in the driver's hand: a
   supervisor took it, or it was paid on the card machine. */
const CASH_LIKE = /(^|[^a-z])cash([^a-z]|$)|pos-driver/i;

/* A sentence that is a panel's whole content is never folded behind the note
   mark: focus.js folds a line of more than fifteen words, and a panel whose
   one line is folded reads as an empty panel. */
/* The chosen dates inside a sentence. Lower-casing the whole label printed
   "No pickup can be placed in 1 dec 2026 \u2013 24 dec 2026": only its first
   word is a common one, and only when it is a word. */
export const inDates = () => {
  const w = windowLabel();
  if (/^\d/.test(w)) return / \u2013 /.test(w) ? `from ${w.replace(' \u2013 ', ' to ')}` : `on ${w}`;
  const low = w.charAt(0).toLowerCase() + w.slice(1);
  return /^(today|yesterday)/.test(low) ? low : `in ${low}`;
};
export const say = (text, tone) => { const n = note(text, tone); n.dataset.fx = 'keep'; return n; };

export async function readDriverMoney(id, prof) {
  const fail = (e) => ({ _err: e });
  const [k, mix, S] = await Promise.all([
    qAll('/api/driver/kpis', { id }), qAll('/api/driver/mix', { id }),
    /* A statement is over a person. An account not placed on one is not asked
       about: the answer would be a refusal, and the reason is known. */
    prof?.person_id == null ? Promise.resolve(null)
      : qAll('/api/driver/money-statement', { person: prof.person_id }).catch(fail)]);
  const payment = mix?.payment || [];
  const labelled = payment.filter((p) => !/^unknown$/i.test(String(p.label || '')));
  const bookingsN = +k.bookings || +k.trips || 0;
  const ctx = {
    k, bookingsN,
    /* Worked at all: a figure of nought means something only on a day there
       was something to measure. */
    worked: bookingsN > 0 || +k.days_worked > 0,
    lastWorked: personRecord(prof).lastEver,
    labelledTrips: labelled.reduce((a, p) => a + (+p.n || 0), 0),
    cashLabels: payment.filter((p) => CASH_LIKE.test(String(p.label || ''))).map((p) => ({ n: +p.n || 0, label: paidBy(null, p.label) })),
  };
  return { k, mix, S, ctx, ...ctx, M: driverMoney(S, prof, ctx) };
}

/* ── the two statements, as panels ────────────────────────────────────── */
const totals = (rows) => {
  const add = (f) => (rows.every((r) => f(r) == null) ? null : Math.round(rows.reduce((a, r) => a + (Number(f(r)) || 0), 0) * 100) / 100);
  return { gross: add((r) => r.gross), fee: rows.some((r) => r.fee == null) ? null : add((r) => r.fee), tips: add((r) => r.tips), tolls: add((r) => r.tolls),
    refunds: add((r) => r.refunds), net: rows.some((r) => r.net == null) ? null : add((r) => r.net) };
};
export function drawIncome(host, M, { platforms = true } = {}) {
  host.innerHTML = '';
  if (!M.income) return host.append(say(`No income statement: ${M.figs.net.na}.`, M.state.ok === false && /could not be read/.test(M.figs.net.na) ? 'bad' : ''));
  host.append(statement(M.income));
  if (!platforms) return null;
  const rows = M.rows.filter((r) => [r.riders_paid, r.fee, r.earned, r.tips, r.tolls].some((v) => Number(v))).map(fromWhere);
  /* A platform this driver took no trip on is one line of words, not a row of
     dashes and AED 0.00 (driver-earnings 5, 9). */
  if (rows.length > 1) { host.append(el('h4', null, 'By platform')); host.append(platformTable(rows, totals(rows), { sortId: 'drvplat' })); }
  const ul = basisList(rows);
  if (ul.children.length) host.append(ul);
  return null;
}
export const noTripsOn = (rows) => {
  const on = new Set((rows || []).filter((r) => Number(r.riders_paid) || Number(r.earned)).map((r) => r.platform));
  const off = ['uber', 'bolt', 'yango', 'hotel'].filter((p) => !on.has(p)).map((p) => (p === 'hotel' ? 'hotel' : platformName(p)));
  return off.length && on.size ? `No ${off.length > 1 ? `${off.slice(0, -1).join(', ')} or ${off.at(-1)}` : off[0]} trips with a fare in these dates.` : null;
};
export function drawWhere(host, M) {
  host.innerHTML = '';
  if (!M.where) return host.append(say(`Nothing to place: ${M.figs.net.na}.`));
  host.append(statement(M.where));
  return null;
}

/* Settled, cash and still owed, platform by platform: the split of the lines
   above it, for the one question the statement cannot answer (whose cash). */
export function placesTable(rows) {
  const n = (v, why) => (v == null ? `<span class="dash" title="${esc(why || 'not measured')}">\u2014</span>` : esc(money(v)));
  const shown = rows.filter((r) => Number(r.bank) || Number(r.cash) || Number(r.owed));
  if (shown.length < 2) return null;
  const sum = (k) => shown.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  return tableFrom(shown, [
    { label: 'Platform', key: 'platform', render: (r) => esc(platformName(r.platform)) },
    { label: 'Settled', key: 'bank', num: true, render: (r) => n(r.bank, r.bank_absent_reason || 'the hotel pays through its own account') },
    { label: T.CASH_FARES, key: 'cash', num: true, render: (r) => n(r.cash) },
    { label: 'Not paid yet', key: 'owed', num: true, render: (r) => n(r.owed, r.absent_reason || 'see hotels in the statement above') },
  ], { compact: true, sortId: 'drvplaces', foot: { platform: 'Total', bank: esc(money(sum('bank'))), cash: esc(money(sum('cash'))), owed: esc(money(sum('owed'))) } });
}

/* ── what is not measured, once, by reason ────────────────────────────── */
export function splitAbsent(tiles) {
  const list = tiles.filter(Boolean).map(trueTile);
  return { shown: list.filter((t) => !t.na), absent: list.filter((t) => t.na).map((t) => ({ label: t.label, why: t.na })) };
}
export function notMeasured(root, list) {
  const by = new Map();
  for (const x of (list || []).filter((y) => y && y.why)) by.set(x.why, [...(by.get(x.why) || []), x.label]);
  if (!by.size) return null;
  const host = el('div'); root.append(host);
  const up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return absenceBand(host, [...by].map(([why, labels]) => ({ label: [...new Set(labels)].join(', '), none: 'Not measured',
    why: `${up(why)}${/[.!?]$/.test(why) ? '' : '.'}` })), { name: '\u2020 Not measured, and why', note: null });
}
