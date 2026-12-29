/* WHAT THE FLEET SPENT, IN ONE PLACE.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3, COMPANY-SYSTEM-PLAN 2.1, 3, 4 and 7.1. The
   Income Statement, the page of what is missing and the two monthly totals
   all read their costs from costStatement() below, beside whereStatement()
   (api/where_money_routes.js) which gives them Net Revenue. No page adds a
   cost up for itself.

   WHERE EACH LINE COMES FROM — one source each, so nothing is counted twice:
     Charging          PowerDrive's sessions, collected, with their VAT
     Driver pay        one total a fleet a month (cost_entry payroll_total), or
                       one entry a driver on Monthly payroll when those cover
                       everybody. Never the two added together
     Salik             the statement's own crossings where a statement covers
                       the days, otherwise one typed total a fleet a month.
                       Never the two added together
     Vehicle costs     the garage's own invoice lines, and the bills in the
                       cost book put against a car or a fleet
     Driver employment the cost book
     Card and bank fees the bank's own daily card-machine reports, and other
                       bank charges in the cost book
     Office            the cost book

   EVERY LINE SAYS ONE OF THREE THINGS, in `state`:
     complete    a figure
     incomplete  a figure or none, and `missing`: exactly what is not in
     absent      no figure, and `absent_reason`: why
   A PROFIT IS SHOWN ONLY WHEN EVERY LINE ABOVE IT IS COMPLETE
   (incomeStatement in api/where_money_routes.js). One bill out of ten is not a
   month's cost, and the profit it would give is the most expensive wrong
   number this product could print.

   WHAT MAKES A LINE COMPLETE.
     · Charging: every day of the window is over and was read, and no day is
       empty. Measured on 2026-12-25: the quietest day of November 2026 holds
       91 charges, so a day with none is a day that was not collected.
     · Driver pay and Salik: every fleet that completed a booking in the month
       has its total, approved where a second person is needed.
     · Card fees: a report from the bank for every machine account and day.
     · Vehicle, employment and office costs: everything the list of types
       expects is in (rent every month, insurance on every car), AND the month
       is closed. Nobody can prove that no other bill exists; closing the month
       is a named person saying so.
     · Something set aside with a reason (expected_exception) is not missing.

   A MONTH'S TOTAL IS FOR A WHOLE MONTH. Half of November's pay is not a
   figure anybody recorded, so a window that starts or ends inside a month says
   so and gives none.

   WHICH DAYS A BILL COUNTS ON. The days it is for (cost_entry.book_from to
   book_to), by day: a year's insurance typed once is a 365th on each day. The
   sum of any two windows is the sum of the longer one, to the fils, because
   each part is the difference of two running totals.

   WHAT THE COMPANY BEARS. A cost is counted at the company's own part. An
   insurer's, a customer's or a warranty's part is money owed to the company. A
   driver's part counts as the company's until a named person decides that he
   pays, and it is written on his account.

   WITH VAT. The operator ruled for charging, 2026-12-25, that the VAT is money
   paid and part of the cost. Every line here follows that one ruling.

   Costs are below zero in `value`, as the statement prints them. */
import { dubaiToday } from '../src/card_notes.js';
import { garageCarsSql, garageDay, garageWaiting, LINE_COUNTS } from './garage_sql.js';
import { partsLost, LOST } from './upkeep_parts.js';
import { closedMonths, monthOf, monthEnd, monthName, nextMonth } from './period_lock.js';
import { INVESTOR_CHANGES, investorDays } from './investor.js';
import { outsideFleetScope } from '../src/fleet_scope.js';
import { overheadMonths, overheadMissing } from './overheads.js';
import { carOwnCosts, OWN_KINDS } from './car_cost.js';
import { serviceGaps, SERVICE } from './service_cost.js';
import { carOnSql, carsInMonthsSql } from '../src/car_file.js';
import { soldIn, SALE_GAIN, SALE_COST } from './car_sales.js';
import { COMPLETED_SQL } from './income_sql.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const f2 = (n) => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const N = (v) => (v == null ? null : Number(v));
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;
const some = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`;
/* 25 Nov 2026, as the pages write it. */
const dayName = (d) => `${Number(d.slice(8, 10))} ${monthName(`${d.slice(0, 7)}-01`).replace(/^(\p{L}{3})\p{L}*/u, '$1')}`;
const cap1 = (t) => t && t[0].toUpperCase() + t.slice(1);
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

export const COST_OF_REVENUE = Object.freeze(['charging', 'driver_pay', 'salik_paid']);
export const OPERATING = Object.freeze(['vehicle', 'employment', 'fees', 'office']);

/* A cost that counts: nobody turned it down, and where a second person is
   needed one has approved it. A reversal obeys the same rule, so an entry and
   the line that undoes it stop counting at the same moment. */
export const COUNTED = (e) => `(${e}.refused_by IS NULL AND (NOT ${e}.needs_second OR ${e}.approved_by IS NOT NULL))`;
export const WAITING = (e) => `(${e}.refused_by IS NULL AND ${e}.needs_second AND ${e}.approved_by IS NULL)`;
export const UNDONE = (e) => `EXISTS (SELECT 1 FROM cost_entry rv WHERE rv.reverses_id = ${e}.id AND ${COUNTED('rv')})`;
/* The company's own part of an entry: its share, and a driver's part nobody
   has decided to charge him. */
export const OWN_PART = (e) => `(SELECT coalesce(sum(s.amount), 0) FROM cost_share s WHERE s.entry_id = ${e}.id
    AND (s.bearer = 'company' OR (s.bearer = 'driver' AND s.decision IS DISTINCT FROM 'charge')))`;

/** A recorder's short name as a reader sees it: "haseeb" is stored, "Haseeb" is
    said. An address or a full name is left as it is. */
export const sayWho = (w) => (w && /^[a-z]+$/.test(w) ? `${w[0].toUpperCase()}${w.slice(1)}` : w || 'somebody');

/** A setting as it stood on a day. Read outside a one-fleet reader's scope
    (src/fleet_scope.js): the company's own settings carry no fleet, and inside
    the scope they were not there, so the page said "no limit is set" to a
    reader of one fleet while the limit held (test/rls_routes.test.mjs found it,
    2026-12-25). It is a rule of the company, not one fleet's figure. */
export async function costSetting(q, key, day, fleet = null) {
  const [r] = await outsideFleetScope(() => q(`SELECT value::float AS value, to_char(effective_from, 'YYYY-MM-DD') AS since, set_by, why FROM cost_setting
      WHERE key = $1 AND effective_from <= $2::date AND (fleet_id IS NULL OR fleet_id = $3)
      ORDER BY (fleet_id IS NOT NULL) DESC, effective_from DESC, id DESC LIMIT 1`, [key, day, fleet]));
  return r || null;
}

/* Fleet names as the business has them, falling back to the id. */
export async function fleetNames(q) {
  /* The masthead's rule (api/access/service.js): a name the platforms agree on
     or an admin chose. Where they disagree the stored name is every name at
     once, and Month close called a fleet by three names in a row (production,
     2026-12-27). */
  const rows = await q(`SELECT f.id, f.name, to_jsonb(f)->>'name_basis' AS name_basis FROM fleet f`).catch(() => []);
  const m = new Map(rows.map((f) => [f.id, [undefined, null, 'brand', 'chosen'].includes(f.name_basis) ? f.name : null]));
  return (id) => (id ? m.get(id) || `${String(id)[0].toUpperCase()}${String(id).slice(1)}` : 'the company');
}

/* Every fleet that holds a booking, and the first one: a walk along the
   (fleet_id, requested_at) index, not a scan of the bookings. */
const FLEETS_SQL = `WITH RECURSIVE f AS (
    (SELECT fleet_id FROM trip WHERE fleet_id IS NOT NULL ORDER BY fleet_id LIMIT 1)
    UNION ALL
    SELECT (SELECT t.fleet_id FROM trip t WHERE t.fleet_id > f.fleet_id ORDER BY t.fleet_id LIMIT 1) FROM f WHERE f.fleet_id IS NOT NULL)
  SELECT f.fleet_id, to_char(((SELECT min(t.requested_at) FROM trip t WHERE t.fleet_id = f.fleet_id) AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS first_day
    FROM f WHERE f.fleet_id IS NOT NULL`;

/** The calendar months a window touches: [{ month, from, to, whole }]. */
export function monthSlices(from, to) {
  const out = [];
  for (let m = monthOf(from); m <= to; m = nextMonth(m)) {
    const end = monthEnd(m);
    const a = from > m ? from : m; const b = to < end ? to : end;
    out.push({ month: m, from: a, to: b, whole: a === m && b === end });
  }
  return out;
}

async function contextOf(q, { from, to, platform, fleet, today }) {
  const known = await q(FLEETS_SQL);
  /* "All time" arrives as 2000 to 2100. The costs are asked for from the first
     booking to the end of this month: before one and after the other there is
     nothing to be missing. */
  const first = known.map((f) => f.first_day).filter(Boolean).sort()[0] || today;
  const a = from < first && from < '2010-01-01' ? monthOf(first) : from;
  const b = to > monthEnd(monthOf(today)) && to > '2090-01-01' ? monthEnd(monthOf(today)) : to;
  const slices = b >= a ? monthSlices(a, b) : [];
  const months = slices.map((s) => s.month);
  const [types, worked, aside, closed, waiting, nameOf, categories] = await Promise.all([
    q(`SELECT code, label, coalesce(line, 'stock') AS line, source, cadence, expected_for, owner, due_day, active FROM cost_category ORDER BY sort`),
    slices.length && known.length ? q(`SELECT to_char(m.month, 'YYYY-MM-DD') AS month, f.fleet FROM unnest($1::date[], $2::date[], $3::date[]) AS m(month, a, b)
        CROSS JOIN unnest($4::text[]) AS f(fleet)
       WHERE EXISTS (SELECT 1 FROM trip t WHERE t.fleet_id = f.fleet AND ${COMPLETED_SQL('t.status')}
               AND t.requested_at >= (m.a::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < ((m.b + 1)::timestamp AT TIME ZONE 'Asia/Dubai'))`,
    [months, slices.map((s) => s.from), slices.map((s) => s.to), known.map((k) => k.fleet_id)]) : [],
    /* Outside a one-fleet reader's scope for the same reason: "it does not
       apply to anybody this month" carries no fleet. One about the other
       fleet is left out here instead; one about a car carries its fleet. */
    outsideFleetScope(() => q(`SELECT id, category, to_char(month, 'YYYY-MM-DD') AS month, fleet_id, plate, why, set_by, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS set_on
         FROM expected_exception WHERE undone_at IS NULL AND month = ANY($1::date[]) AND ($2::text IS NULL OR fleet_id = $2 OR (fleet_id IS NULL AND plate IS NULL)) ORDER BY month, id`, [months, fleet])),
    closedMonths(q),
    q(`SELECT e.id, e.category, coalesce(c.line, 'stock') AS line, c.label, e.fleet_id, e.plate, e.gross::float AS gross, e.entered_by, to_char(e.book_from, 'YYYY-MM-DD') AS a, to_char(e.book_to, 'YYYY-MM-DD') AS b
         FROM cost_entry e JOIN cost_category c ON c.code = e.category
        WHERE ${WAITING('e')} AND e.book_from <= $2::date AND e.book_to >= $1::date AND ($3::text IS NULL OR e.fleet_id = $3) ORDER BY e.id`, [a, b, fleet]),
    fleetNames(q),
    /* AN INVESTOR PAYS THE COMPANY (api/investor.js), so payroll owes no entry
       for one: everybody who was ever an investor, with the whole timeline. */
    q(INVESTOR_CHANGES, [b]),
  ]);
  /* A garage bill above the limit waits as a cost does (api/garage_second.js). */
  if (!platform) waiting.push(...(await garageWaiting(q, { fleet, from: a, to: b })).map((g) => ({ id: null, garage_second_id: g.id, visit_id: g.visit_id, category: 'car_repair', line: 'vehicle', label: g.label, fleet_id: g.fleet_id, plate: g.plate, gross: g.gross, entered_by: g.entered_by, a: g.a, b: g.b })));
  const investors = investorDays(categories);
  /* What a person said to expect every month (api/overheads.js). */
  const overheads = platform || fleet ? [] : await overheadMonths(q, months);
  const setAside = (category, month, f = null, plate = null) => aside.find((x) => x.category === category && x.month === month
    && (x.fleet_id == null || x.fleet_id === f) && (x.plate == null || x.plate === plate)) || null;
  return { q, from: a, to: b, platform, fleet, today, slices, types, setAside, aside, waiting, nameOf, overheads,
    closed: new Set(closed.map((c) => c.month)),
    investorsAll: (x, y) => investors.everyDay(x, y), anyInvestor: investors.any(a, b < today ? b : today),
    fleetsIn: (month) => worked.filter((w) => w.month === month && (!fleet || w.fleet === fleet)).map((w) => w.fleet) };
}

/* One line's answer, from what was found. */
function line(key, { value = null, missing = [], absent = null, note = '', aside = 0, ...rest }) {
  const gaps = missing.filter((m) => m.kind !== 'not_closed');
  const open = missing.filter((m) => m.kind === 'not_closed');
  const incomplete = missing.length > 0;
  const state = value == null && absent ? 'absent' : incomplete ? 'incomplete' : 'complete';
  const n = gaps.reduce((a, m) => a + (m.count ?? 1), 0);
  return { key, value: value == null ? null : r2(value), state,
    ...(state === 'absent' ? { absent_reason: absent } : {}),
    ...(incomplete && value != null ? { incomplete: true, at_least: true } : {}),
    missing, missing_count: n, set_aside: aside,
    state_text: state === 'complete' ? 'complete' : state === 'absent' ? absent
      : n ? `incomplete, ${n} missing` : `incomplete until ${list(open.map((m) => monthName(m.month)))} ${open.length === 1 ? 'is' : 'are'} closed`,
    note, ...rest };
}
const waitingFor = (ctx, match) => ctx.waiting.filter(match).map((w) => ({ kind: 'second_person', category: w.category, entry_id: w.garage_second_id ? null : Number(w.id), ...(w.garage_second_id ? { garage_second_id: w.garage_second_id, visit_id: w.visit_id } : {}),
  month: monthOf(w.a), day: w.a, fleet_id: w.fleet_id, plate: w.plate, text: w.gross < 0 ? `the undoing of ${w.label.toLowerCase()}, AED ${f2(-w.gross)}, asked for by ${sayWho(w.entered_by)}, waits for a second person` : `${w.label} of AED ${f2(w.gross)}, entered by ${sayWho(w.entered_by)}, waits for a second person` }));

/* ── charging ──────────────────────────────────────────────────────────── */
async function chargingLine(ctx) {
  const { q, from, to, platform, fleet, today } = ctx;
  if (platform || fleet) {
    return line('charging', { absent: platform
      ? 'charging is a cost of the car, not of one platform, so it is not split by platform'
      : 'charging sessions are placed on a car, not yet on a fleet, so they are not split by fleet' });
  }
  const [c] = await q(`SELECT count(*) FILTER (WHERE kwh > 0)::int AS sessions,
         round(sum(cost_excl_vat) FILTER (WHERE kwh > 0), 2)::float AS excl,
         round(sum(cost_incl_vat) FILTER (WHERE kwh > 0), 2)::float AS incl,
         count(*) FILTER (WHERE kwh > 0 AND cost_incl_vat IS NULL)::int AS no_cost,
         round(sum(kwh) FILTER (WHERE kwh > 0), 1)::float AS kwh
    FROM charging_session
   WHERE started_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND started_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [from, to]);
  const [ever] = await q(`SELECT to_char((min(started_at) AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS first,
         to_char((max(fetched_at) AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS fetched FROM charging_session`);
  if (!ever?.first) {
    const gone = ctx.slices.filter((s) => !ctx.setAside('charging', s.month));
    return line('charging', { ...(gone.length || !ctx.slices.length ? { absent: 'no charging session has been collected from PowerDrive' } : { value: 0, note: `${ctx.slices.length} set aside with a reason` }),
      aside: ctx.slices.length - gone.length, missing: gone.map((s) => ({ kind: 'days', category: 'charging', month: s.month, count: daysBetween(s.from, s.to), of: daysBetween(s.from, s.to), text: `no charging session of ${monthName(s.month)} has been collected from PowerDrive` })) });
  }
  /* WHICH DAYS ARE IN. The collector keeps the last day it read to
     (sessions_through); that day itself is still filling, so the days before
     it are the finished ones. A finished day with no charge at all is a day
     that was not collected (the header has the measurement). */
  const [st] = await q(`SELECT value FROM source_state WHERE source = 'yocharge' AND fleet_id = '-' AND key = 'sessions_through'`);
  let through = null;
  try { through = JSON.parse(st?.value ?? 'null'); } catch { through = null; }
  if (typeof through !== 'string') through = ever.fetched;
  const lastDone = [addDays(through, -1), addDays(today, -1)].sort()[0];
  const missing = [];
  let aside = 0;
  for (const s of ctx.slices) {
    const wait = Math.max(0, s.to > lastDone ? daysBetween(s.from > lastDone ? s.from : addDays(lastDone, 1), s.to) : 0);
    const upTo = s.to < lastDone ? s.to : lastDone;
    const held = upTo >= s.from ? await q(`SELECT count(DISTINCT (started_at AT TIME ZONE 'Asia/Dubai')::date)::int AS n FROM charging_session
        WHERE kwh > 0 AND started_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND started_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [s.from, upTo]) : [{ n: 0 }];
    const empty = upTo >= s.from ? daysBetween(s.from, upTo) - Number(held[0].n) : 0;
    if (!wait && !empty) continue;
    const of = daysBetween(s.from, s.to);
    /* A DAY NOBODY HAS READ IS NOT SET ASIDE WITH AN EMPTY ONE. The reason
       given is about days with no session; the days still to come were dropped
       with them, and Gross Profit was printed from 28 days of 30. */
    const spare = empty && ctx.setAside('charging', s.month);
    if (spare) aside += 1;
    if (empty && !spare) missing.push({ kind: 'days', category: 'charging', month: s.month, count: empty, of, text: `${some(empty, 'day')} of ${monthName(s.month)} ${empty === 1 ? 'has' : 'have'} no charging session at all, so ${empty === 1 ? 'it was' : 'they were'} not collected` });
    if (wait) missing.push({ kind: 'not_finished', category: 'charging', month: s.month, count: wait, of, text: `${some(wait, 'day')} of ${monthName(s.month)} ${wait === 1 ? 'is' : 'are'} not ${s.to < today ? '' : 'over or not '}read yet` });
  }
  if (Number(c?.no_cost)) missing.push({ kind: 'no_cost', category: 'charging', month: monthOf(from), count: Number(c.no_cost), text: `${some(Number(c.no_cost), 'session')} ${Number(c.no_cost) === 1 ? 'carries' : 'carry'} no cost with VAT yet` });
  /* INCLUDING VAT (the operator, 2026-12-25, decision RD1: "charging costs
     should include VAT and VAT gets paid to the govt"). */
  const n = Number(c?.sessions) || 0;
  /* NOTHING READ IS NOT ZERO, AND PART OF IT IS NOT "AT MOST". A month with no
     session collected read "at most AED 0.00, incomplete, 31 missing": the cost
     of 31 days nobody has cannot be at most anything. The figure is an upper
     limit only for what a driver paid himself, so only when every day is in. */
  if (!n && missing.length) {
    return line('charging', { missing, aside, absent: `no charging session is in for these dates: ${missing.map((m) => m.text).join('; ')}` });
  }
  return line('charging', { value: -(Number(c?.incl) || 0), missing, aside, excl_vat: r2(-(Number(c?.excl) || 0)),
    vat: r2(-((Number(c?.incl) || 0) - (Number(c?.excl) || 0))), sessions: n, kwh: Number(c?.kwh) || 0,
    at_most: !missing.length, at_least: false, no_cost: Number(c?.no_cost) || 0,
    note: `${some(n, 'PowerDrive session')}, including VAT (AED ${f2(Number(c?.excl) || 0)} before VAT + AED ${f2((Number(c?.incl) || 0) - (Number(c?.excl) || 0))} VAT, paid to the government); not split by who paid, so a session a driver paid from their own wallet is in it`
      /* A session names a car, not whether an investor drove it, so his part
         is still inside the line: said, not guessed (api/investor.js). */
      + (ctx.anyInvestor ? '; charging by investor drivers, which they bear, is still in this figure' : '')
      + (missing.length ? `. ${cap1(missing.map((m) => m.text).join('; '))}` : '') });
}

/* ── one total a fleet a month ─────────────────────────────────────────── */
/* The live totals of one type for these months: entered, not undone, and
   whether each still waits for a second person. */
const totalsOf = (ctx, category) => ctx.q(`SELECT e.id, to_char(e.service_from, 'YYYY-MM-DD') AS month, e.fleet_id, e.gross::float AS gross, e.people, e.entered_by,
       e.approved_by, ${COUNTED('e')} AS counted FROM cost_entry e
    WHERE e.category = $1 AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')}
      AND e.service_from = ANY($2::date[]) AND ($3::text IS NULL OR e.fleet_id = $3) ORDER BY e.service_from, e.fleet_id`,
[category, ctx.slices.map((s) => s.month), ctx.fleet]);

const SPAN_WORDS = (s) => (s.from === s.to ? `${s.from}` : `${s.from} to ${s.to}`);

/* ── driver pay ────────────────────────────────────────────────────────── */
/* ONE ENTRY A DRIVER, on Monthly payroll (the lines that were here before the
   totals), month by month. ONE SALARY IS NOT THE PAYROLL (2026-12-25, found by
   the company-system audit): everybody who completed a booking in a month is a
   person payroll has to answer for, so until each has an entry the sum is "at
   least". A driver on two platforms is one person; an account placed on nobody
   counts as one it cannot tick off.

   EACH MONTH ANSWERS FOR ITSELF (the review of Stage 3, 2026-12-25). Asked of
   the whole window, October and November with pay in for November alone read
   "complete", because each driver had an entry somewhere in it, and Gross
   Profit was printed from one month's pay of two; and the second half of
   November carried the whole month's pay as its own. `split` counts, where a
   month is not whole, the entries whose own days (or, with none written, whose
   month) reach past the window: a month's salary cannot be cut at the 16th. */
/* driver_ledger_standing (sql/schema_v151.sql) leaves out a wrong entry and the
   entry that undid it, so a corrected salary is not in the cost twice. */
const PAY_ENTRIES = `l.type_code = 'salary'`;
/** The same entries person by person, for each car's share of them
    (api/car_statement.js payOnCars). */
export const payByPerson = (q, slices) => q(`SELECT to_char(m.month, 'YYYY-MM-DD') AS month, l.person_id::text AS person_id, sum(abs(l.amount))::float AS amount
    FROM unnest($1::date[], $2::date[], $3::date[]) AS m(month, a, b) JOIN driver_ledger_standing l ON ${PAY_ENTRIES} AND l.effective_on BETWEEN m.a AND m.b
   GROUP BY 1, 2 ORDER BY 1, 2`, [slices.map((s) => s.month), slices.map((s) => s.from), slices.map((s) => s.to)]);
/** Everybody a month's pay is expected for: who completed a booking in it, less
    who was an investor all through. $1 the first day, $2 the last, $3 the
    investors. An account nobody is matched to is one of them, by its own name.
    One rule for the count here and for the names on Month close
    (api/pay_month_routes.js). */
export const DROVE_SQL = `SELECT coalesce(p.driver_id::text, 'a:' || t.platform || ':' || t.driver_ext_id) AS who, count(*)::int AS trips, max((t.requested_at AT TIME ZONE 'Asia/Dubai')::date) AS last_trip
          FROM trip t LEFT JOIN driver_platform_id p ON p.platform = t.platform AND p.external_id = t.driver_ext_id
         WHERE NOT (coalesce(p.driver_id::text, '') = ANY($3::text[])) AND ${COMPLETED_SQL('t.status')} AND t.driver_ext_id IS NOT NULL AND t.platform <> 'fms'
           AND t.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') GROUP BY 1`;
/** Whose pay for the days $1 to $2 is recorded. */
export const PAID_SQL = `SELECT DISTINCT l.person_id::text AS who FROM driver_ledger_standing l WHERE ${PAY_ENTRIES} AND l.effective_on BETWEEN $1::date AND $2::date`;
async function payEntries(ctx) {
  const rows = await ctx.q(`SELECT to_char(m.month, 'YYYY-MM-DD') AS month, count(l.id)::int AS n, coalesce(sum(abs(l.amount)), 0)::float AS amount,
         count(l.id) FILTER (WHERE least(l.effective_on, coalesce(l.period_start, date_trunc('month', l.effective_on)::date)) < $4::date
           OR greatest(l.effective_on, coalesce(l.period_end, (date_trunc('month', l.effective_on) + interval '1 month - 1 day')::date)) > $5::date)::int AS split
    FROM unnest($1::date[], $2::date[], $3::date[]) AS m(month, a, b) LEFT JOIN driver_ledger_standing l ON ${PAY_ENTRIES} AND l.effective_on BETWEEN m.a AND m.b
   GROUP BY m.month ORDER BY m.month`, [ctx.slices.map((s) => s.month), ctx.slices.map((s) => s.from), ctx.slices.map((s) => s.to), ctx.from, ctx.to]);
  const months = [];
  for (const r of rows) {
    const s = ctx.slices.find((x) => x.month === r.month);
    const e = { month: r.month, n: Number(r.n), amount: Number(r.amount), split: s.whole ? 0 : Number(r.split), drove: 0, paid: 0, nil: 0, short: 0 };
    if (rows.some((x) => Number(x.n))) {
      /* Somebody nothing is due to, because a named person said so with the reason
         (sql/schema_v190.sql), is not missing: a month could not close over one
         trip of a driver who left (finding M20). */
      const [w] = await ctx.q(`WITH drove AS (${DROVE_SQL}), paid AS (${PAID_SQL}),
      nil AS (SELECT person_id::text AS who FROM pay_nothing_due WHERE month = date_trunc('month', $1::date)::date AND undone_at IS NULL)
      SELECT (SELECT count(*)::int FROM drove) AS drove, (SELECT count(*)::int FROM drove JOIN paid USING (who)) AS in_payroll, (SELECT count(*)::int FROM drove JOIN nil USING (who) WHERE who NOT IN (SELECT who FROM paid)) AS nil`, [s.from, s.to, ctx.investorsAll(s.from, s.to)]);
      e.drove = Number(w.drove); e.paid = Number(w.in_payroll); e.nil = Number(w.nil); e.short = Math.max(0, e.drove - e.paid - e.nil);
    }
    months.push(e);
  }
  return months;
}

async function payLine(ctx) {
  const { q, platform, fleet } = ctx;
  if (platform) return line('driver_pay', { absent: 'driver pay is recorded per fleet and per person, not per platform, so it is not split here' });
  const totals = await totalsOf(ctx, 'payroll_total');
  const months = fleet ? [] : await payEntries(ctx);
  const n = months.reduce((a, m) => a + m.n, 0);
  const amount = r2(months.reduce((a, m) => a + m.amount, 0));
  const wholeOnly = (list1) => line('driver_pay', { absent: `driver pay is recorded for whole months, so it is shown for whole months only. Choose ${list(list1.map((m) => `${m} to ${monthEnd(m)}`))}` });
  const perDriver = () => {
    const short = months.filter((m) => m.short);
    const one = months.length === 1;
    const drove = months.reduce((a, m) => a + m.drove, 0); const paid = months.reduce((a, m) => a + m.paid, 0);
    const said = (m) => `pay is in for ${m.paid} of the ${m.drove} drivers who completed a booking in ${one ? 'these dates' : monthName(m.month)}${m.nil ? `, and nothing is due to ${m.nil}` : ''}`;
    const nil = months.reduce((a, m) => a + m.nil, 0);
    return line('driver_pay', { value: -amount, entries: n, drivers: drove, recorded_for: paid, ...(nil ? { nothing_due: nil } : {}), basis: 'one entry a driver',
      missing: short.map((m) => ({ kind: 'drivers', category: 'payroll_total', month: m.month, count: m.short, of: m.drove, text: said(m) })),
      note: `${n} salary entr${n === 1 ? 'y' : 'ies'} recorded on Monthly payroll`
        + (short.length ? `: ${short.map(said).join('; ')}, so this is only part of it` : nil ? `. Nothing is due to ${nil} more who drove, as somebody said on Month close` : '')
        + (totals.length ? `. The monthly total typed for the same dates is not added` : '') });
  };
  const whole = ctx.slices.length > 0 && ctx.slices.every((x) => x.whole);
  /* Entries for everybody say more than a total does, so they win. */
  const full = months.filter((m) => m.n && !m.short && !m.split);
  if (n && full.length === months.length) return perDriver();
  if (whole && totals.length) {
    const left = months.filter((m) => m.n && !full.includes(m)).reduce((a, m) => a + m.n, 0);
    return totalsLine(ctx, 'driver_pay', 'payroll_total', 'Driver pay', totals, new Map(),
      left ? `. The ${some(left, 'salary entry', 'salary entries')} on Monthly payroll for the same dates ${left === 1 ? 'is' : 'are'} not added` : '',
      new Map(full.map((m) => [m.month, m])));
  }
  if (months.some((m) => m.split)) return wholeOnly([...new Set([...months.filter((m) => m.split).map((m) => m.month), ...totals.map((t) => t.month)])].sort());
  if (n) return perDriver();
  if (totals.length) return wholeOnly([...new Set(totals.map((t) => t.month))]);
  /* NO PAY AT ALL IS THE LARGEST GAP THERE IS, and it was on nobody's list: the
     line said "absent" and named nothing missing, so What is missing read
     "Nothing is missing" and a month with not one dirham of pay in it could be
     closed (the review of 2026-12-25). */
  const missing = nothingIn(ctx, 'payroll_total', 'Driver pay');
  if (whole && !missing.length && ctx.slices.some((s) => ctx.fleetsIn(s.month).length)) return totalsLine(ctx, 'driver_pay', 'payroll_total', 'Driver pay', totals, new Map());
  const [ever] = fleet ? [] : await q(`SELECT EXISTS (SELECT 1 FROM driver_ledger_standing l WHERE ${PAY_ENTRIES}) AS any`);
  return line('driver_pay', { missing, absent: fleet ? 'no driver pay total is in for this fleet and these dates'
    : !ever.any ? 'no salary has ever been recorded on Monthly payroll and no monthly total is in, so what the drivers were paid is not known'
      : 'no salary is recorded for these dates on Monthly payroll, and no monthly total is in' });
}

/* Every fleet-month nothing answers and nobody has set aside. */
const nothingIn = (ctx, category, label, partly = new Map()) => ctx.slices.flatMap((s) => ctx.fleetsIn(s.month).filter((f) => !ctx.setAside(category, s.month, f))
  .map((f) => ({ kind: 'none', category, month: s.month, fleet_id: f, text: notIn(`${label} for ${ctx.nameOf(f)}, ${monthName(s.month)}`, partly.get(`${s.month}|${f}`)) })));

/* Whole months added up from one total a fleet, or what is missing. `better`
   holds the fleet-months a statement answers instead: month|fleet → row.
   `entries` holds the months answered by one entry a driver instead, and
   `partly` why a statement that is in does not answer a fleet-month yet. */
const notIn = (name, why) => (why ? `${name} is not all in: ${why}` : `${name} is not in`);
function totalsLine(ctx, key, category, label, totals, better, more = '', entries = new Map(), partly = new Map()) {
  let value = 0; let got = 0; let people = 0; let aside = 0;
  const missing = []; const parts = [];
  for (const s of ctx.slices) {
    const e = entries.get(s.month);
    if (e) { value += e.amount; got += 1; parts.push({ category, month: s.month, fleet_id: null, value: r2(-e.amount), basis: 'one entry a driver', entries: e.n }); continue; }
    const fleets = [...new Set([...ctx.fleetsIn(s.month), ...totals.filter((t) => t.month === s.month).map((t) => t.fleet_id),
      ...[...better.keys()].filter((k) => k.startsWith(`${s.month}|`)).map((k) => k.slice(11))])].sort();
    for (const f of fleets) {
      const b = better.get(`${s.month}|${f}`);
      const t = totals.find((x) => x.month === s.month && x.fleet_id === f);
      if (b) { value += b.amount; got += 1; parts.push({ category, month: s.month, fleet_id: f, value: r2(-b.amount), basis: 'statement', crossings: b.crossings }); continue; }
      if (t && t.counted && s.whole) {
        value += t.gross; got += 1; people += Number(t.people) || 0;
        parts.push({ category, month: s.month, fleet_id: f, value: r2(-t.gross), basis: 'one total', people: t.people == null ? null : Number(t.people), entry_id: Number(t.id), entered_by: t.entered_by, approved_by: t.approved_by });
        continue;
      }
      if (ctx.setAside(category, s.month, f)) { aside += 1; got += 1; continue; }
      const name = `${label} for ${ctx.nameOf(f)}, ${monthName(s.month)}`;
      missing.push(t && !t.counted
        ? { kind: 'second_person', category, month: s.month, fleet_id: f, entry_id: Number(t.id), text: `${name}: AED ${f2(t.gross)}, entered by ${sayWho(t.entered_by)}, waits for a second person` }
        : t ? { kind: 'part_month', category, month: s.month, fleet_id: f, text: `${name} is one total for the whole month, and these dates hold only ${SPAN_WORDS(s)}` }
          : { kind: 'none', category, month: s.month, fleet_id: f, text: notIn(name, partly.get(`${s.month}|${f}`)) });
    }
  }
  const said = [];
  const st = parts.filter((p) => p.basis === 'statement'); const tt = parts.filter((p) => p.basis === 'one total');
  if (tt.length) said.push(`${some(tt.length, 'monthly total')} typed${people ? `, covering ${some(people, 'person', 'people')}` : ''}`);
  if (st.length) said.push(`${some(st.reduce((a, p) => a + p.crossings, 0), 'crossing')} from the Salik statement`);
  if (entries.size) said.push(`${some([...entries.values()].reduce((a, e) => a + e.n, 0), 'salary entry', 'salary entries')} on Monthly payroll for ${list([...entries.keys()].map(monthName))}`);
  if (aside) said.push(`${aside} set aside with a reason`);
  return line(key, { value: got ? -value : null, missing, aside, parts, people: people || null, basis: 'one total a month',
    absent: got ? null : missing.map((m) => m.text).join('; ') || `no ${label.toLowerCase()} total is in`,
    note: `${said.join(' and ')}${missing.length ? `. ${missing.map((m) => m.text).join('; ')}` : ''}${more}` });
}

/* ── Salik ─────────────────────────────────────────────────────────────── */
/** Which fleet-months the Salik statements answer. `better`: month|fleet →
    { amount, crossings } where they cover every day of it; `partly`: why a
    statement that is in does not. The Income Statement's line and each driver's
    tolls (src/pay/facts.js) ask this one question here. */
export async function salikCover(q, slices, fleet = null) {
  /* A statement answers a fleet's days when, for as many Salik accounts as the
     fleet has, the statements loaded cover every one of those days. Only the
     crossings of a statement in use: one that waits for its second person
     keeps its crossings, so the same line is not loaded again, and it was
     counted the moment another account's statement was in (AED 2,000 nobody
     had approved, in the review of 2026-12-25).

     AN ACCOUNT WE HOLD A STATEMENT OF IS AN ACCOUNT. The setting starts at one
     a fleet, so a second account's statement for half the month was added to
     the first one's whole and the line said "complete". Every account with a
     statement touching these days must cover all of them, whatever the setting
     says.

     A REPORT OF SALIK'S OWN COVERS WHAT IT IS COMPLETE TO, not the day printed on
     it: on 13 December 2026 a report "to 13 December" held nothing after the 8th
     (src/known_files.js). A statement whose days a person typed has no such day,
     and covers what was typed. */
  const covered = await q(`WITH m AS (SELECT * FROM unnest($1::date[], $2::date[], $3::date[]) AS x(month, a, b)),
      acc AS (SELECT m.month, i.fleet_id, i.account, m.a, m.b, count(*) FILTER (WHERE i.status = 'waiting')::int AS waiting,
                coalesce(range_agg(daterange(i.covers_from, coalesce(i.complete_to, i.covers_to), '[]')) FILTER (WHERE i.status = 'ok' AND coalesce(i.complete_to, i.covers_to) >= i.covers_from) @> daterange(m.a, m.b, '[]'), false) AS all_days
           FROM m JOIN statement_import i ON i.kind = 'salik' AND i.status IN ('ok', 'waiting') AND i.covers_from <= m.b AND i.covers_to >= m.a
          WHERE ($4::text IS NULL OR i.fleet_id = $4) GROUP BY 1, 2, 3, 4, 5)
      SELECT to_char(acc.month, 'YYYY-MM-DD') AS month, acc.fleet_id, count(*)::int AS known, count(*) FILTER (WHERE acc.all_days)::int AS accounts, sum(acc.waiting)::int AS waiting, max(acc.b)::text AS b,
             tc.amount, tc.crossings
        FROM acc CROSS JOIN LATERAL (SELECT coalesce(sum(t.amount), 0)::float AS amount, count(*)::int AS crossings
               FROM toll_crossing t JOIN statement_import i ON i.id = t.import_id AND i.status = 'ok'
              WHERE t.live AND t.fleet_id = acc.fleet_id AND t.crossed_day BETWEEN acc.a AND acc.b) tc
       GROUP BY acc.month, acc.fleet_id, tc.amount, tc.crossings ORDER BY 1, 2`, [slices.map((s) => s.month), slices.map((s) => s.from), slices.map((s) => s.to), fleet]);
  const better = new Map(); const partly = new Map();
  for (const c of covered) {
    const need = Math.max(Number((await costSetting(q, 'salik_accounts', c.b, c.fleet_id))?.value) || 1, Number(c.known));
    const full = Number(c.accounts);
    if (full >= need && !Number(c.waiting)) better.set(`${c.month}|${c.fleet_id}`, { amount: Number(c.amount), crossings: Number(c.crossings) });
    else partly.set(`${c.month}|${c.fleet_id}`, Number(c.waiting) ? 'a statement waits for a second person'
      : need > 1 ? `a statement covers these days for ${full} of ${need} Salik accounts` : 'the statement loaded does not cover every day of it');
  }
  return { better, partly };
}

async function salikLine(ctx) {
  const { q, platform, fleet } = ctx;
  if (platform) return line('salik_paid', { absent: 'Salik is a cost of the car, not of one platform, so it is not split by platform' });
  if (!ctx.slices.length) return line('salik_paid', { absent: 'the Salik the fleet pays is not recorded in FleetMirror for these dates' });
  const totals = await totalsOf(ctx, 'salik_total');
  const { better, partly } = await salikCover(q, ctx.slices, fleet);
  /* With every fleet-month set aside there is nothing to wait for: the line is
     complete at nothing, as a typed total set aside is. It stayed absent, so
     Gross Profit could never be shown for that month. */
  const missing = nothingIn(ctx, 'salik_total', 'Salik', partly);
  if (!totals.length && !better.size && (missing.length || !ctx.slices.some((s) => ctx.fleetsIn(s.month).length))) {
    const part = [...partly].map(([k, why]) => `${ctx.nameOf(k.slice(11))}, ${monthName(k.slice(0, 10))}: ${why}`);
    return line('salik_paid', { missing, absent: `the Salik the fleet pays is not recorded in FleetMirror for these dates: ${part.length ? part.join('; ') : 'no statement and no monthly total is in'}` });
  }
  return lessCharged(ctx, totalsLine(ctx, 'salik_paid', 'salik_total', 'Salik', totals, better, '', new Map(), partly));
}

/* WHAT DRIVERS WERE CHARGED IS NOT THE COMPANY'S COST (COMPANY-SYSTEM-PLAN 4.4:
   cost - refund - charged = what the company bore). The refund is in Net
   Revenue already. The charge is the standing `salik` lines of the driver
   accounts, which the pay run writes on the last day of its month
   (api/pay_run_routes.js), so only whole months are lessened by it: ten days of
   a month hold ten days of crossings and none of the charge. A line a person
   typed on an account counts too, for the whole company: it names no fleet. */
async function lessCharged(ctx, l) {
  const whole = ctx.slices.filter((s) => s.whole);
  if (l.value == null || !whole.length) return l;
  const [c] = await ctx.q(`SELECT coalesce(sum(s.amount), 0)::float AS amount, count(DISTINCT s.person_id)::int AS n FROM driver_ledger_standing s
        LEFT JOIN pay_run_person rp ON s.source_ref = 'pay_run:' || rp.run_id || ':' || rp.id
       WHERE s.type_code = 'salik' AND to_char(s.effective_on, 'YYYY-MM') = ANY($1::text[]) AND ($2::text IS NULL OR rp.fleet_id = $2)`, [whole.map((s) => s.month.slice(0, 7)), ctx.fleet]);
  if (!r2(c.amount)) return l;
  return { ...l, value: r2(l.value + c.amount), charged_to_drivers: r2(c.amount), before_charge: l.value,
    note: `AED ${f2(-l.value)} paid, less AED ${f2(c.amount)} charged to ${some(c.n, 'driver')}${ctx.fleet ? ', each counted in the fleet he drove most for' : ''}${l.note ? `. ${l.note}` : ''}` };
}

/* ── the four lines below Gross Profit ─────────────────────────────────── */
/* What the cost book holds on these days, by type: the company's own part,
   spread by day (the header). */
const bookRows = `SELECT e.category, e.plate, e.service_from, e.reverses_id,
           round(p.own * p.upto / p.days, 2) - round(p.own * p.before / p.days, 2) AS part,
           round((e.gross - p.own) * p.upto / p.days, 2) - round((e.gross - p.own) * p.before / p.days, 2) AS others,
           round(p.und * p.upto / p.days, 2) - round(p.und * p.before / p.days, 2) AS undecided
      FROM cost_entry e CROSS JOIN LATERAL (SELECT ${OWN_PART('e')} AS own,
             (SELECT coalesce(sum(s.amount), 0) FROM cost_share s WHERE s.entry_id = e.id AND s.bearer = 'driver' AND s.decision IS NULL) AS und,
             (e.book_to - e.book_from + 1)::numeric AS days,
             (least(e.book_to, $2::date) - e.book_from + 1)::numeric AS upto,
             greatest(0, $1::date - e.book_from)::numeric AS before) p
     WHERE ${COUNTED('e')} AND e.book_from <= $2::date AND e.book_to >= $1::date AND ($3::text IS NULL OR e.fleet_id = $3)`;
const bookSql = `SELECT x.category, count(*) FILTER (WHERE x.reverses_id IS NULL)::int AS entries, sum(x.part)::float AS value, sum(x.others)::float AS others,
       sum(x.undecided)::float AS undecided FROM (${bookRows}) x GROUP BY 1`;
/** The same rows, plate by plate, for each car's own statement
    (api/car_statement.js): one calculation, so the cars add up to the line. */
export const bookByPlateSql = `SELECT x.category, x.plate, to_char(x.service_from, 'YYYY-MM-DD') AS day, count(*) FILTER (WHERE x.reverses_id IS NULL)::int AS entries, sum(x.part)::float AS value FROM (${bookRows}) x GROUP BY 1, 2, 3`;

/** True when a garage line is the company's cost: `v` the visit, `l` the line.
    The one place this is decided; Accidents reads it too. */
export const companyLine = (v = 'v', l = 'l') => `(coalesce(${v}.who_pays, 'company') = 'company' OR (${l}.work_type = 'excess' AND ${v}.who_pays IS DISTINCT FROM 'driver'))`;

/* The garage's own lines on these days: the day on the invoice, or the day the
   car went in when there is none. The insurer, a warranty or a driver pays for
   some visits (garage_visit.who_pays); the excess on an insured repair is
   still the company's. */
const garageRows = `SELECT CASE WHEN l.work_type = 'service' THEN 'car_service' WHEN l.work_type IN ('tyres', 'wheels', 'alignment') THEN 'car_tyres'
              WHEN l.work_type = 'excess' THEN 'insurance_excess' ELSE 'car_repair' END AS category, v.plate, coalesce(i.invoice_date, ${garageDay('v.in_at')}) AS on_day,
         l.parts + l.labour + l.vat AS amount, own.co
    FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id LEFT JOIN garage_invoice i ON i.id = l.invoice_id
    LEFT JOIN car ON car.plate = v.plate
    CROSS JOIN LATERAL (SELECT ${companyLine()} AS co) own
   WHERE ${LINE_COUNTS()} AND v.voided_at IS NULL AND coalesce(i.invoice_date, ${garageDay('v.in_at')}) BETWEEN $1::date AND $2::date
     AND ($3::text IS NULL OR car.fleet_id = $3)`;
const garageSql = `WITH car AS (${garageCarsSql})
  SELECT g.category, count(*)::int AS entries, coalesce(sum(g.amount) FILTER (WHERE g.co), 0)::float AS value,
         coalesce(sum(g.amount) FILTER (WHERE NOT g.co), 0)::float AS others FROM (${garageRows}) g GROUP BY 1`;
/** The garage's lines plate by plate and day by day, the company's part only.
    The garage's invoices reach a car's statement here and nowhere else: the
    cost book refuses these kinds (api/cost_routes.js), so none counts twice. */
export const garageByPlateSql = `WITH car AS (${garageCarsSql})
  SELECT g.category, g.plate, to_char(g.on_day, 'YYYY-MM-DD') AS day, count(*)::int AS entries, sum(g.amount)::float AS value FROM (${garageRows}) g WHERE g.co GROUP BY 1, 2, 3`;

/* The cars with no policy or card covering every day of a month THEY WERE OURS
   (src/car_file.js carsInMonthsSql): a car written off, sold or handed back is
   not asked for one after its last day, nor before its first. It would stand on
   the list, and hold the month open, for ever. A policy belongs to the car that
   carried the plate on the policy's first day, the rule its cost follows. */
const coverSql = `WITH car AS (${carsInMonthsSql}),
  bill AS MATERIALIZED (SELECT e.plate, e.service_from, e.service_to, ${carOnSql('e.plate', 'e.service_from')} AS car_id FROM cost_entry e
     WHERE e.plate IS NOT NULL AND e.category = $5 AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')})
  SELECT to_char(car.month, 'YYYY-MM-DD') AS month, count(*)::int AS cars,
         array_agg(car.plate ORDER BY car.plate) FILTER (WHERE NOT coalesce(h.ok, false)) AS without,
         array_agg(car.fleet_id ORDER BY car.plate) FILTER (WHERE NOT coalesce(h.ok, false)) AS without_fleet,
         array_agg(car.car_id::int ORDER BY car.plate) FILTER (WHERE NOT coalesce(h.ok, false)) AS without_car
    FROM car
    LEFT JOIN LATERAL (SELECT range_agg(daterange(b.service_from, b.service_to, '[]')) @> daterange(car.a, car.b, '[]') AS ok FROM bill b
         WHERE CASE WHEN car.car_id IS NULL THEN b.plate = car.plate ELSE b.car_id = car.car_id END) h ON true
   GROUP BY car.month ORDER BY car.month`;

async function cardFees(ctx) {
  const { q, from, to, fleet, today } = ctx;
  const accounts = await q(`SELECT merchant_no, max(fleet_id) AS fleet_id, to_char(min(day_from), 'YYYY-MM-DD') AS first FROM ni_report
      WHERE status = 'ok' AND ($1::text IS NULL OR fleet_id = $1) GROUP BY 1 ORDER BY 1`, [fleet]);
  if (!accounts.length) return { value: null, absent: 'no card-machine report from the bank has been read', missing: [], aside: 0 };
  /* A payment read twice (a report sent again) counts once: the newest report.
     THE BANK PRINTS ITS FEE AS WHAT IT TAKES OFF: 100.00 -1.90 -0.10 98.00
     (src/sources/ni_reports.js, test/ni_reports.test.mjs). Added as it stands,
     the fee was a cost below nought, which is income (production, 2026-12-27;
     the tests had typed it as a positive number). */
  const [f] = await q(`SELECT count(*)::int AS payments, coalesce(-sum(coalesce(msf, 0) + coalesce(vat, 0)), 0)::float AS fees, coalesce(-sum(vat), 0)::float AS vat,
        count(*) FILTER (WHERE msf IS NULL)::int AS unknown FROM (
      SELECT DISTINCT ON (t.merchant_no, t.bank_ref) t.msf, t.vat FROM ni_card_txn t JOIN ni_report r ON r.id = t.report_id
       WHERE r.status = 'ok' AND t.report_day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR r.fleet_id = $3)
       ORDER BY t.merchant_no, t.bank_ref, t.report_id DESC) x`, [from, to, fleet]);
  const last = addDays(today, -1);
  const missing = []; let aside = 0; let held = 0;
  for (const s of ctx.slices) for (const a of accounts) {
    const end = s.to < last ? s.to : last;
    const of = daysBetween(s.from, s.to);
    let n = 0;
    if (end >= s.from) {
      const [d] = await q(`SELECT count(*)::int AS n FROM generate_series($1::date, $2::date, interval '1 day') g(day)
          WHERE EXISTS (SELECT 1 FROM ni_report r WHERE r.merchant_no = $3 AND r.status = 'ok' AND g.day::date BETWEEN r.day_from AND r.day_to)`, [s.from, end, a.merchant_no]);
      n = Number(d.n);
    }
    held += n;
    const ahead = s.to > last ? daysBetween(s.from > last ? s.from : addDays(last, 1), s.to) : 0;
    if (ahead) missing.push({ kind: 'not_finished', category: 'card_fees', month: s.month, fleet_id: a.fleet_id, count: ahead, of, text: `${some(ahead, 'day')} of ${monthName(s.month)} ${ahead === 1 ? 'is' : 'are'} not over yet, so the bank's card report for ${ctx.nameOf(a.fleet_id)} is not in for ${ahead === 1 ? 'it' : 'them'}` });
    const gone = of - ahead - n;
    if (!gone) continue;
    if (ctx.setAside('card_fees', s.month, a.fleet_id)) { aside += 1; continue; }
    if (ctx.closed.has(s.month)) continue;
    missing.push({ kind: 'days', category: 'card_fees', month: s.month, fleet_id: a.fleet_id, count: gone, of,
      text: `the bank's card report for ${ctx.nameOf(a.fleet_id)} is not in for ${some(gone, 'day')} of ${monthName(s.month)}`
        + (a.first > s.from ? ` (the reports start on ${dayName(a.first)})` : '') });
  }
  if (!held) return { value: null, absent: `no card-machine report from the bank covers these dates; the reports start on ${dayName(accounts.map((a) => a.first).sort()[0])}`, missing, aside };
  return { value: Number(f.fees), vat: Number(f.vat), payments: Number(f.payments), missing, aside, absent: null };
}

/* A CLOSED MONTH IS NOT ASKED AGAIN what was expected of it. It closed because
   every item was in or set aside, by a named person. Asked again later, a
   policy cancelled in December took November's Operating Profit away (its
   undoing goes into the open month, api/cost_routes.js bookDays), and so did a
   car or a card machine that joined after it was closed: a closed month whose
   figures moved, found in the review of 2026-12-25. */
const LINE_WORDS = { vehicle: 'vehicle cost', employment: 'driver employment cost', fees: 'card or bank fee', office: 'office cost' };

/* A fine is a cost once a named person has said who pays it (api/fine_routes.js).
   Until then it is missing from the month it happened in, by name. */
async function openFines(ctx) {
  const rows = await ctx.q(`SELECT to_char(f.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM') || '-01' AS month, f.fleet_id, count(*)::int AS n FROM fine_notice f
      WHERE f.decision IS NULL AND f.withdrawn_at IS NULL AND (f.at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR f.fleet_id = $3)
      GROUP BY 1, 2 ORDER BY 1, 2`, [ctx.from, ctx.to, ctx.fleet]);
  return rows.filter((r) => !ctx.closed.has(r.month)).map((r) => ({ kind: 'fines', category: 'traffic_fine', month: r.month, fleet_id: r.fleet_id, count: r.n,
    text: `nobody has decided who pays ${some(r.n, 'traffic fine')} of ${monthName(r.month)} for ${ctx.nameOf(r.fleet_id)}` }));
}

async function operatingLines(ctx, only = OPERATING) {
  const { q, from, to, platform, fleet } = ctx;
  if (platform) return only.map((k) => line(k, { absent: `${/^[aeiou]/.test(LINE_WORDS[k]) ? 'an' : 'a'} ${LINE_WORDS[k]} belongs to the company, not to one platform, so it is not split by platform` }));
  const [book, garage, fees] = [await q(bookSql, [from, to, fleet]), await q(garageSql, [from, to, fleet]), only.includes('fees') ? await cardFees(ctx) : {}];
  /* The value the cars lost, and the cars nobody has said enough about
     (api/car_cost.js). */
  const own = await carOwnCosts(q, { from, to, slices: ctx.slices, fleet, today: ctx.today });
  const bookOf = new Map(book.map((b) => [b.category, b])); const garageOf = new Map(garage.map((g) => [g.category, g]));
  const out = [];
  for (const key of only) {
    if (key === 'office' && fleet) { out.push(line('office', { absent: 'office costs are the whole company\u2019s, so they are not split by fleet' })); continue; }
    const types = ctx.types.filter((t) => t.line === key);
    const parts = []; const missing = []; let aside = 0; let value = 0; let rows = 0; let others = 0; let undecided = 0; let service = null;
    for (const t of types) {
      const b = bookOf.get(t.code); const g = garageOf.get(t.code);
      const lost = t.code === 'car_depreciation';
      /* What a count of the spare parts found missing (api/upkeep_parts.js). */
      const shelf = t.code === LOST ? await partsLost(q, { from, to, fleet }) : null;
      const v = (shelf?.value || 0) + (Number(b?.value) || 0) + (Number(g?.value) || 0) + (t.code === 'card_fees' ? Number(fees.value) || 0 : 0) + (lost ? own.value / 100 : 0);
      const n = (shelf?.entries || 0) + (Number(b?.entries) || 0) + (Number(g?.entries) || 0) + (t.code === 'card_fees' && fees.value != null ? fees.payments : 0) + (lost ? own.byPlate.size : 0);
      others += (Number(b?.others) || 0) + (Number(g?.others) || 0); undecided += Number(b?.undecided) || 0;
      if (n || r2(v)) { parts.push({ category: t.code, label: t.label, value: r2(-v), entries: n, source: t.source }); value += v; rows += 1; }
      /* A TYPE OUT OF USE STILL COUNTS WHAT IS RECORDED UNDER IT, and is asked
         for no more. The list left it out whole, so taking a type out of use
         would have lowered the cost of every month it was ever used in, the
         closed ones too (api/cost_types.js, 2026-12-25). */
      if (!t.active) continue;
      if (t.code === 'card_fees') { missing.push(...fees.missing); aside += fees.aside; continue; }
      if (t.code === SERVICE) { service = await serviceGaps(ctx); missing.push(...service.missing); aside += service.aside; continue; }
      /* A LINE A PERSON WROTE DOWN IS ASKED FOR BY NAME (api/overheads.js), and
         then the type is not asked for as well: "Office rent for November is not
         in" beside "Office rent, first floor for November is not in" is one bill
         counted as two gaps. A month with no such line asks as it always did. */
      const lines = ctx.overheads.filter((x) => x.overhead.category === t.code);
      for (const x of lines) {
        if (x.state === 'set_aside') { aside += 1; continue; }
        if (x.state !== 'missing' || ctx.closed.has(x.month)) continue;
        if (ctx.setAside(t.code, x.month)) { aside += 1; continue; }
        missing.push({ kind: 'overhead', category: t.code, month: x.month, overhead_id: x.overhead.id, name: x.overhead.label, supplier: x.overhead.supplier, supplier_id: x.overhead.supplier_id, text: overheadMissing(x) });
      }
      if (t.expected_for === 'company' && !fleet) {
        const have = await q(`SELECT to_char(m.month, 'YYYY-MM-DD') AS month FROM unnest($1::date[], $2::date[], $3::date[]) AS m(month, a, b)
            WHERE EXISTS (SELECT 1 FROM cost_entry e WHERE e.category = $4 AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')} AND e.service_from <= m.b AND e.service_to >= m.a)`,
        [ctx.slices.map((s) => s.month), ctx.slices.map((s) => s.from), ctx.slices.map((s) => s.to), t.code]);
        for (const s of ctx.slices) {
          if (have.some((h) => h.month === s.month) || lines.some((x) => x.month === s.month)) continue;
          if (ctx.setAside(t.code, s.month)) { aside += 1; continue; }
          if (ctx.closed.has(s.month)) continue;
          if (ctx.waiting.some((x) => x.category === t.code && x.a <= s.to && x.b >= s.from)) continue;
          missing.push({ kind: 'none', category: t.code, month: s.month, text: `${t.label} for ${monthName(s.month)} is not in` });
        }
      }
      if (OWN_KINDS.includes(t.code)) {
        for (const m of own.missing.filter((x) => x.category === t.code)) {
          const at = m.plates.map((p, i) => i).filter((i) => !ctx.setAside(t.code, m.month, m.fleets[i], m.plates[i])); const left = at.map((i) => m.plates[i]);
          aside += m.plates.length - left.length;
          if (left.length && !ctx.closed.has(m.month)) missing.push({ kind: 'cars', why: m.kind, category: t.code, month: m.month, count: left.length, of: m.of, plates: left, car_ids: at.map((i) => m.car_ids[i]), text: `${left.length} of ${some(m.of, 'car')} ${left.length === 1 ? 'has' : 'have'} ${m.text} in ${monthName(m.month)}` });
        }
      } else if (t.expected_for === 'car') {
        const rowsC = await q(coverSql, [ctx.slices.map((s) => s.month), ctx.slices.map((s) => s.from), ctx.slices.map((s) => s.to), fleet, t.code]);
        for (const c of rowsC) {
          const at = (c.without || []).map((p, i) => i).filter((i) => !ctx.setAside(t.code, c.month, c.without_fleet[i], c.without[i])); const out1 = at.map((i) => c.without[i]);
          aside += (c.without || []).length - out1.length;
          if (out1.length && !ctx.closed.has(c.month)) missing.push({ kind: 'cars', category: t.code, month: c.month, count: out1.length, of: Number(c.cars), plates: out1, car_ids: at.map((i) => c.without_car[i]), text: `${out1.length} of ${some(Number(c.cars), 'car')} ${out1.length === 1 ? 'has' : 'have'} no ${t.label.toLowerCase()} covering ${monthName(c.month)}` });
        }
      }
    }
    missing.push(...waitingFor(ctx, (w) => w.line === key));
    if (key === 'vehicle') missing.push(...await openFines(ctx));
    for (const s of ctx.slices) if (!ctx.closed.has(s.month)) missing.push({ kind: 'not_closed', category: null, month: s.month, text: `${monthName(s.month)} is not closed, so a bill can still be missing` });
    const complete = !missing.length;
    const absent = key === 'fees' && fees.absent && rows === 0 ? fees.absent : `no ${LINE_WORDS[key]} is recorded for these dates`;
    const say = [];
    if (parts.length) say.push(parts.map((p) => `${p.label} AED ${f2(-p.value)}`).join(', '));
    else if (complete) say.push('nothing is recorded, and the month is closed');
    if (r2(others)) say.push(`AED ${f2(others)} more is borne by an insurer, a driver, a customer or a warranty and is not in it`);
    if (r2(undecided)) say.push(`AED ${f2(undecided)} may be a driver\u2019s to pay: nobody has decided, so it is counted here`);
    if (aside) say.push(`${aside} set aside with a reason`);
    const gaps = missing.filter((m) => m.kind !== 'not_closed');
    if (gaps.length) say.push(cap1(gaps.map((m) => m.text).join('; ')));
    if (service?.say) say.push(service.say);
    out.push(line(key, { value: rows || complete ? -value : null, absent: rows || complete ? null : absent, missing, aside, parts,
      others: r2(others), undecided: r2(undecided), note: `${say.join('. ')}` }));
  }
  const sales = await carSalesLine(ctx, bookOf, own); if (sales) out.push(sales);
  return out;
}

/** One operating line by itself, with the same words, gaps and sum as on the
    Income Statement (api/cost_types.js, the Vehicle costs page). */
export async function operatingLine(q, key, { from, to, fleet = null, today = dubaiToday() }) {
  const ctx = await contextOf(q, { from, to, platform: null, fleet, today });
  const [line] = await operatingLines(ctx, [key]);
  return { line, from: ctx.from, to: ctx.to, slices: ctx.slices, closed: ctx.closed };
}

/* THE LINE UNDER THE COSTS: what selling cars won or lost, less the bills it
   took to sell them (api/car_sales.js; docs/MASTER-PLAN.md Stage 10). It stands
   after the last cost and inside Operating Profit, because the loss of value it
   settles is itself a car cost above. A window in which no car was sold and no
   such bill came has no such line at all: "AED 0.00" on every month of the year
   would be a line about nothing. It is the one line here that can be above
   zero, so it is never "at least". */
async function carSalesLine(ctx, bookOf, own) {
  const sold = await soldIn(ctx.q, { from: ctx.from, to: ctx.to, fleet: ctx.fleet, known: own });
  const bills = bookOf.get(SALE_COST); const waiting = waitingFor(ctx, (w) => w.line === 'car_sales');
  if (!sold.length && !bills && !waiting.length) return null;
  const missing = []; let aside = 0; let gain = 0; let known = 0;
  for (const s of sold) {
    if (s.gain != null) { gain += s.gain; known += 1; continue; }
    if (s.missing !== 'sale_waits' && ctx.setAside(SALE_GAIN, s.month, s.fleet_id, s.plate)) { aside += 1; continue; }
    if (!ctx.closed.has(s.month)) missing.push({ kind: s.missing === 'sale_waits' ? 'sale_waits' : 'car_sale', why: s.missing, category: SALE_GAIN, month: s.month, fleet_id: s.fleet_id, plate: s.plate, plates: [s.plate], text: s.missing_text });
  }
  missing.push(...waiting);
  for (const s of ctx.slices) if (!ctx.closed.has(s.month)) missing.push({ kind: 'not_closed', category: null, month: s.month, text: `${monthName(s.month)} is not closed, so a bill can still be missing` });
  const cost = r2(bills?.value); const parts = [];
  if (known) parts.push({ category: SALE_GAIN, label: `${gain < 0 ? 'Loss' : 'Gain'} on ${some(known, 'car')} sold`, value: r2(gain / 100), entries: known, source: 'feed' });
  if (bills) parts.push({ category: SALE_COST, label: 'Cost of selling', value: -cost, entries: Number(bills.entries) || 0, source: 'manual' });
  const say = parts.map((p) => `${p.label} AED ${f2(Math.abs(p.value))}`); if (aside) say.push(`${aside} set aside with a reason`);
  const gaps = missing.filter((m) => m.kind !== 'not_closed'); if (gaps.length) say.push(gaps.map((m) => m.text).join('; ').replace(/^./, (c) => c.toUpperCase()));
  const has = known > 0 || Boolean(bills) || (!gaps.length && aside > 0);
  return line('car_sales', { value: has ? r2(gain / 100 - cost) : null, absent: has ? null : gaps.map((m) => m.text).join('; '), missing, aside, parts, note: say.join('. '), at_least: false, sold: sold.length });
}

/** The costs of a window, line by line.
    `by`: null, 'month' (the same answer for each month it touches) or 'fleet'
    (for each fleet, and what cannot be put on one). */
export async function costStatement(q, { from, to, by = null, platform = null, fleet = null, today = dubaiToday() } = {}) {
  const ctx = await contextOf(q, { from, to, platform, fleet, today });
  const cor = [await chargingLine(ctx), await payLine(ctx), await salikLine(ctx)];
  const ops = await operatingLines(ctx);
  const out = { from: ctx.from, to: ctx.to, platform, fleet, months: ctx.slices.map((s) => ({ month: s.month, whole: s.whole, closed: ctx.closed.has(s.month) })),
    whole_months: ctx.slices.length > 0 && ctx.slices.every((s) => s.whole),
    cost_of_revenue: cor, operating_costs: ops,
    set_aside: ctx.aside.map((a) => ({ id: Number(a.id), category: a.category, month: a.month, fleet_id: a.fleet_id, plate: a.plate, why: a.why, by: a.set_by, on: a.set_on }))
      .concat(ctx.overheads.filter((x) => x.state === 'set_aside').map((x) => ({ id: `o${x.skip.id}`, category: x.overhead.category, label: x.overhead.label, month: x.month, fleet_id: null, plate: null, why: x.skip.why, by: x.skip.set_by, on: x.skip.set_on }))) };
  if (by === 'month') {
    out.by_month = [];
    for (const s of ctx.slices) {
      const m = await costStatement(q, { from: s.from, to: s.to, platform, fleet, today });
      out.by_month.push({ month: s.month, from: s.from, to: s.to, closed: ctx.closed.has(s.month), cost_of_revenue: m.cost_of_revenue, operating_costs: m.operating_costs });
    }
  }
  if (by === 'fleet') {
    out.by_fleet = [];
    const fleets = [...new Set(ctx.slices.flatMap((s) => ctx.fleetsIn(s.month)))].sort();
    for (const f of fleets) {
      const m = await costStatement(q, { from: ctx.from, to: ctx.to, fleet: f, today });
      out.by_fleet.push({ fleet_id: f, cost_of_revenue: m.cost_of_revenue, operating_costs: m.operating_costs });
    }
  }
  return out;
}
