/* A DRIVER'S ACCOUNT WITH THE COMPANY, one row per person: what he owes, the
   cash he holds, what he earned the fleet, and his pay for a month.
   ═══════════════════════════════════════════════════════════════════════
   WHAT WAS WRONG (the UI audit of 2026-12-25). Four pages each worked this
   out in the browser from /api/ledger/exposure, which divides by EVERYTHING a
   driver ever earned: "Exposure" on the advances page and "Generated" beside a
   month's wage were both the whole record, so a driver of two years could owe
   far more than a new one and read as safer. And the cash in the ratio was
   absent for everybody, because it waited for an opening count nobody has
   typed, so not one of 347 exposures could be judged.

   WHAT THIS DOES.
     Net owed     the advance and deduction books: advances and charges, less
                  repayments, refunds and write-offs. Entries that were
                  corrected, and the correction, are both out (STANDING).
     Cash held    api/cash_held.js, the one answer, over the last 30 days or
                  from the driver's own count.
     Net Revenue  a stated period, the last 90 days: his part of the fleet's
                  Net Revenue (api/net_split.js), the figure every other page
                  shows for him.
     Exposure %   (Net owed + cash fares held) ÷ Net Revenue. A cash advance is
                  in Net owed and also in Cash held, because it is money in his
                  pocket either way; in the ratio it is counted ONCE.

   No ratio for the fleet: a limit is judged person by person (the operator).

   A PERSON is a row of `driver`. Nothing marks a company account among them
   and a name rule would hide real people, so none is hidden by name: a person
   with no trip in the period, nothing recorded and no category is counted
   and left out of the list, and two records with one name are marked. */
import { cashHeld, STANDING } from './cash_held.js';
import { SAME_PLATFORM } from '../src/driver_tiers.js';
import { splitRow } from './net_split.js';
import { dubaiToday, daysBack } from '../src/card_notes.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v) => (v == null ? null : r2(v));
const total = (rows, k) => r2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0));
export const EXPOSURE_DAYS = 90;
export const CASH_DAYS = 30;

const ACCT = 'acct AS (SELECT driver_id, platform, external_id FROM driver_platform_id WHERE detached_at IS NULL)';

/* Net Revenue per person over [from, to]: person_id (text) → { net, days,
   absent_reason }. The fleet's own figure, split (api/net_split.js), so a
   driver has ONE Net Revenue here, on Revenue per car and driver and on his
   own page. Until 2026-12-25 this was the base the tiers are judged on, under
   the same name: no tips, no tolls and no VAT on Uber's commission in it.
   Kept for ten minutes a window: an entry typed here moves what he owes, never
   what his trips earned, and ninety days of trips are too many to read again
   for every save. */
const kept = new WeakMap();
const KEEP_MS = 10 * 60e3;
export async function netRevenueByPerson(netSplit, { from, to }) {
  const mine = kept.get(netSplit) || kept.set(netSplit, new Map()).get(netSplit);
  const k = `${from}|${to}`;
  const hit = mine.get(k);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.run;
  const run = netSplit([from, to, null, null]).then((s) => new Map(s.drivers.rows.filter((r) => r.key.startsWith('p:')).map((r) => {
    const x = splitRow(r, { by: 'driver' });
    const absent = x.net_revenue == null ? x.net_revenue_absent_reason : x.days_earning ? null : 'his trips in these dates carry no money yet';
    return [r.key.slice(2), { net: absent ? null : x.net_revenue, days: x.days_earning, absent_reason: absent }];
  })));
  for (const [old, v] of mine) if (Date.now() - v.at >= KEEP_MS) mine.delete(old);
  mine.set(k, { at: Date.now(), run });
  run.catch(() => mine.delete(k));
  return run;
}

/* Everybody on the books: name, one account to open him by, fleet, last trip,
   the category in force on `today`, and whether another record has his name. */
export async function peopleOnBooks(q, { today }) {
  return (await q(`WITH ${ACCT},
      act AS (SELECT a.driver_id, max(dd.day) FILTER (WHERE dd.completed > 0) AS last_trip,
                     (array_agg(dd.fleet_id ORDER BY dd.day DESC) FILTER (WHERE dd.fleet_id IS NOT NULL))[1] AS fleet_id
                FROM acct a JOIN driver_day dd ON dd.driver_ext_id = a.external_id AND ${SAME_PLATFORM('dd', 'a')}
               WHERE dd.day <= $1::date GROUP BY 1),
      link AS (SELECT DISTINCT ON (driver_id) driver_id, external_id, platform FROM acct ORDER BY driver_id, platform, external_id),
      cat AS (SELECT DISTINCT ON (person_id) person_id, category, subcategory FROM driver_category_change
               WHERE effective_from <= $1::date ORDER BY person_id, effective_from DESC, set_at DESC, id DESC),
      nm AS (SELECT lower(regexp_replace(btrim(full_name), '\\s+', ' ', 'g')) AS k, count(*)::int AS n FROM driver WHERE full_name IS NOT NULL GROUP BY 1)
    SELECT d.id::text AS person_id, d.full_name AS name, link.external_id AS ext_id, link.platform AS link_platform, act.fleet_id,
           to_char(act.last_trip, 'YYYY-MM-DD') AS last_trip, cat.category, cat.subcategory, coalesce(nm.n, 1) - 1 AS same_name
      FROM driver d LEFT JOIN act ON act.driver_id = d.id LEFT JOIN link ON link.driver_id = d.id LEFT JOIN cat ON cat.person_id = d.id
      LEFT JOIN nm ON nm.k = lower(regexp_replace(btrim(d.full_name), '\\s+', ' ', 'g'))
     WHERE d.full_name IS NOT NULL ORDER BY lower(d.full_name), d.id`, [today]))
    .map((p) => ({ ...p, person_id: Number(p.person_id) }));
}

const limitInForce = async (q, today) => (await q(`SELECT pct::float AS pct, to_char(effective_from, 'YYYY-MM-DD') AS effective_from, set_by
    FROM ledger_policy WHERE scope = 'global' AND effective_from <= $1::date ORDER BY effective_from DESC, id DESC LIMIT 1`, [today]))[0] || null;

/* (owed + cash fares held) ÷ Net Revenue, with the reason where it cannot be
   formed. Pure, so the example on the Advance limit page is this same line. */
export function exposureOf({ net_owed, fares_held, net_revenue, net_revenue_absent_reason = null }) {
  if (net_revenue == null) return { pct: null, absent_reason: net_revenue_absent_reason || 'no completed trip in these dates, so there is no Net Revenue to compare with' };
  if (!(net_revenue > 0)) return { pct: null, absent_reason: 'Net Revenue in these dates is nought, so there is nothing to divide by' };
  return { pct: Math.round(((net_owed || 0) + (fares_held || 0)) / net_revenue * 1000) / 10, absent_reason: null };
}
export const overLimit = (rows, pct) => rows.filter((r) => r.exposure_pct != null && r.exposure_pct > pct);

/* THE ADVANCE BOOK, as of `today`. With `person`, his row alone, listed
   whatever is recorded: the driver page reads it, so his exposure there is the
   figure Advances & deductions shows for him (until 2026-12-25 the driver page
   divided by everything he had ever earned, and the two disagreed). */
export async function advanceBook(q, netSplit, { today = dubaiToday(), person = null } = {}) {
  const from = daysBack(today, EXPOSURE_DAYS - 1);
  const cashFrom = daysBack(today, CASH_DAYS - 1);
  const [people, books, net, cash, limit] = await Promise.all([
    peopleOnBooks(q, { today }),
    q(`SELECT l.person_id::text AS person_id, count(*)::int AS entries, to_char(max(l.effective_on), 'YYYY-MM-DD') AS last_on,
              coalesce(sum(l.amount) FILTER (WHERE l.book = 'advance' AND l.direction > 0 AND l.type_code <> 'repayment_given_back'), 0)::float AS advances,
              coalesce(sum(l.amount) FILTER (WHERE l.book = 'deduction' AND l.direction > 0 AND l.type_code <> 'deduction_given_back'), 0)::float AS deductions,
              coalesce(sum(-l.amount) FILTER (WHERE l.type_code IN ('repayment', 'refund', 'deduction_taken', 'deduction_given_back', 'repayment_given_back')), 0)::float AS repayments,
              coalesce(sum(-l.amount) FILTER (WHERE l.direction < 0 AND l.type_code NOT IN ('repayment', 'refund', 'deduction_taken')), 0)::float AS written_off,
              sum(l.amount)::float AS net_owed
         FROM driver_ledger l WHERE l.book IN ('advance', 'deduction') AND ${STANDING('l')} AND l.effective_on <= $1::date
        GROUP BY 1`, [today]),
    netRevenueByPerson(netSplit, { from, to: today }),
    cashHeld(q, { from: cashFrom, to: today, today, person }),
    limitInForce(q, today),
  ]);
  const bookBy = new Map(books.map((b) => [Number(b.person_id), b]));
  const cashBy = new Map(cash.held.people.map((c) => [Number(c.person_id), c]));
  const all = people.map((p) => {
    const b = bookBy.get(p.person_id); const c = cashBy.get(p.person_id); const n = net.get(String(p.person_id));
    const fares = c ? c.fares_held : 0;
    const row = { ...p, entries: b?.entries || 0, last_entry_on: b?.last_on || null,
      advances: b ? r2(b.advances) : null, deductions: b ? r2(b.deductions) : null, repayments: b ? r2(b.repayments) : null,
      written_off: b ? r2(b.written_off) : null, net_owed: b ? r2(b.net_owed) : null,
      cash_held: c ? c.with_driver : 0, fares_held: fares, holding_since: c?.oldest_open_day || null, days_held: c?.days_held ?? null,
      cash_start: c ? { on: c.start_on, basis: c.start_basis } : null, last_hand_in: c?.last_hand_in || null,
      net_revenue: n ? n.net : null, net_revenue_absent_reason: n ? n.absent_reason : 'no completed trip in these dates', earning_days: n?.days || 0 };
    if (person) row.cash_build = c ? { opening: c.opening, collected: c.collected, advanced: c.advanced, kept: c.kept, paid_by_card: c.paid_by_card, handed_in: c.handed_in, from_before: r2(c.before_window + c.over_handed) } : null;
    const x = exposureOf(row);
    return { ...row, exposure_pct: x.pct, exposure_absent_reason: x.absent_reason,
      status: !limit ? 'no_limit' : x.pct == null ? 'not_measured' : x.pct > limit.pct ? 'over' : 'within' };
  });
  const rows = person ? all.filter((r) => r.person_id === person)
    : all.filter((r) => r.entries || r.cash_held > 0 || (r.last_trip && r.last_trip >= from));
  const recorded = rows.filter((r) => r.entries);
  rows.sort((a, b) => (b.net_owed || 0) - (a.net_owed || 0) || b.cash_held - a.cash_held || String(a.name).localeCompare(String(b.name)));
  const over = limit ? overLimit(rows, limit.pct) : [];
  return {
    as_of: today, period: { from, to: today, days: EXPOSURE_DAYS },
    limit, limit_absent_reason: limit ? null : 'Not set yet, so nobody is judged against it',
    rows, not_listed: all.length - rows.length,
    summary: { recorded: recorded.length, entries: recorded.reduce((a, r) => a + r.entries, 0),
      net_owed: recorded.length ? total(recorded, 'net_owed') : null, net_owed_absent_reason: recorded.length ? null : 'No advance or deduction has been recorded for any driver yet',
      advances: recorded.length ? total(recorded, 'advances') : null, deductions: recorded.length ? total(recorded, 'deductions') : null,
      repayments: recorded.length ? total(recorded, 'repayments') : null, written_off: recorded.length ? total(recorded, 'written_off') : null,
      measured: rows.filter((r) => r.exposure_pct != null).length, over: limit ? over.length : null },
    cash: { ...cash.answer, listed: total(rows, 'cash_held') },
  };
}

/* ONE MONTH'S PAY, per person: what is recorded, last month's figure, the
   category and the Net Revenue of the same month. Recorded, never worked out. */
export async function payrollMonth(q, netSplit, { month, today = dubaiToday() }) {
  const from = `${month}-01`;
  const end = daysBack(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10), 1);
  const to = end < today ? end : today;
  const before = daysBack(from, 1).slice(0, 7);
  const pays = (lo, hi) => q(`SELECT l.person_id::text AS person_id, sum(-l.amount)::float AS amount, count(*)::int AS entries,
        min(l.id) AS id, max(l.entered_by) AS entered_by, to_char(max(l.entered_at AT TIME ZONE 'Asia/Dubai'), 'YYYY-MM-DD') AS entered_on
      FROM driver_ledger l WHERE l.type_code = 'salary' AND ${STANDING('l')} AND l.effective_on BETWEEN $1::date AND $2::date GROUP BY 1`, [lo, hi]);
  const [people, now, prev, net, ever] = await Promise.all([
    peopleOnBooks(q, { today }), pays(from, end), pays(`${before}-01`, daysBack(from, 1)),
    from <= today ? netRevenueByPerson(netSplit, { from, to }) : new Map(),
    q(`SELECT count(*)::int AS entries, to_char(min(effective_on), 'YYYY-MM') AS first FROM driver_ledger l WHERE l.type_code = 'salary' AND ${STANDING('l')}`),
  ]);
  const by = (rs) => new Map(rs.map((r) => [Number(r.person_id), r]));
  const N = by(now); const P = by(prev);
  const cut = `${before}-01`;
  const all = people.map((p) => {
    const s = N.get(p.person_id); const l = P.get(p.person_id); const n = net.get(String(p.person_id));
    const pay = s ? r2(s.amount) : null; const rev = n ? n.net : null;
    return { ...p, salary: pay, salary_entries: s?.entries || 0, entered_by: s?.entered_by || null, entered_on: s?.entered_on || null, last_salary: num(l?.amount),
      net_revenue: rev, net_revenue_absent_reason: n ? n.absent_reason : 'no completed trip in this month',
      salary_pct: pay != null && rev > 0 ? Math.round((pay / rev) * 1000) / 10 : null };
  });
  /* On the payroll: paid this month or last, or drove in one of them, and not
     cancelled. The rest are counted, never dropped in silence. */
  const rows = all.filter((p) => p.salary != null || p.last_salary != null || (p.category !== 'cancelled' && p.last_trip && p.last_trip >= cut));
  const paid = rows.filter((p) => p.salary != null);
  const both = paid.filter((p) => p.net_revenue > 0);
  return {
    month, from, to, month_over: end <= today, last_month: before, rows,
    not_listed: { cancelled: all.filter((p) => !rows.includes(p) && p.category === 'cancelled').length,
      no_trip_since: cut, no_trip: all.filter((p) => !rows.includes(p) && p.category !== 'cancelled').length },
    summary: { recorded: paid.length, total: paid.length ? total(paid, 'salary') : null, last_recorded: rows.filter((p) => p.last_salary != null).length,
      last_total: rows.some((p) => p.last_salary != null) ? total(rows, 'last_salary') : null,
      net_revenue: rows.some((p) => p.net_revenue != null) ? total(rows, 'net_revenue') : null,
      salary_pct: both.length ? Math.round(total(both, 'salary') / total(both, 'net_revenue') * 1000) / 10 : null, salary_pct_over: both.length,
      ever: ever[0]?.entries || 0, first_month: ever[0]?.first || null },
  };
}
