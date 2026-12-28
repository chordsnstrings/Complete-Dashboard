/* INVESTOR DRIVERS — their fares stand apart, and their fee is income.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2 and question 2; docs/COMPANY-SYSTEM-PLAN.md
   section 5 (I1-I6); sql/schema_v151.sql investor_fee.

   The operator, 2026-12-25: "Investor Drivers need to pay the company one
   fixed monthly money". What that means for his fares is not decided, so this
   is built on the plan's own suggestion: an investor KEEPS his fares and bears
   his running costs, and pays the company one fixed amount a month. So on the
   days a person is an Investor (Driver category page):

     his share of Net Revenue    is not the company's. It is taken out on its
                                 own line, and the figure for every driver
                                 stays beside the new one.
     his monthly fee             is the company's income, on its own line,
                                 day by day: a month is the whole amount, 10
                                 days of a 31-day month are 10/31 of it.

   WHILE NOBODY IS AN INVESTOR NOTHING CHANGES: investorBlock answers null, no
   page prints a line and no figure moves by a fils
   (test/investor_fee.test.mjs compares the whole answers).

   His share of Net Revenue is his row of the split (api/net_split.js), so it
   is a part of the very figure it is taken from.

   THE FEE IS WHAT IS DUE, not what was paid: payments from investors are not
   recorded yet (stage 5). An investor with no fee entered makes the line "at
   least", and says so. */
import { LINES, aedOf } from './net_split.js';
import { dubaiToday } from '../src/card_notes.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const DAY_MS = 864e5;
const nextDay = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
const daysIn = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** Who is an investor on a day, from the category timeline: the row in force
    on day D is the latest with effective_from <= D, two on one day by when
    they were set (src/driver_category.js). Pure. */
export function investorDays(changes) {
  const by = new Map();
  for (const c of changes) by.set(String(c.person_id), [...(by.get(String(c.person_id)) || []), c]);
  for (const list of by.values()) {
    list.sort((a, b) => (a.effective_from < b.effective_from ? -1 : a.effective_from > b.effective_from ? 1
      : new Date(a.set_at) - new Date(b.set_at) || Number(a.id) - Number(b.id)));
  }
  const on = (person, day) => {
    let cur = null;
    for (const c of by.get(String(person)) || []) { if (c.effective_from > day) break; cur = c; }
    return cur?.category === 'investor';
  };
  const people = [...by.keys()];
  const all = (p, from, to) => { for (let d = from; d <= to; d = nextDay(d)) if (!on(p, d)) return false; return true; };
  const some = (from, to) => { for (let d = from; d <= to; d = nextDay(d)) if (people.some((p) => on(p, d))) return true; return false; };
  return { people, on, any: (from, to) => people.length > 0 && some(from, to), everyDay: (from, to) => people.filter((p) => all(p, from, to)) };
}

/** Everybody who was ever an investor by $1, with their whole timeline: the
    rows investorDays reads. */
export const INVESTOR_CHANGES = `SELECT id, person_id::text AS person_id, category, to_char(effective_from, 'YYYY-MM-DD') AS effective_from, set_at
      FROM driver_category_change
     WHERE person_id IN (SELECT person_id FROM driver_category_change WHERE category = 'investor' AND effective_from <= $1::date)`;

/** An amount counts once a second person approved it (sql/schema_v190.sql). What
    was typed before that rule stands as it was. */
export const FEE_COUNTS = '(NOT needs_second OR approved_by IS NOT NULL) AND refused_by IS NULL';
/** The entries that stand: not replaced by a later one, and not themselves a
    "that entry was a mistake". Pure. */
export const standingFees = (fees) => {
  const gone = new Set(fees.filter((f) => f.replaces_id != null).map((f) => String(f.replaces_id)));
  return fees.filter((f) => !gone.has(String(f.id)) && f.monthly_aed != null);
};

/** The fee due over [from, to] and who has none. Pure. */
export function feesDue({ people, on }, fees, from, to) {
  const standing = standingFees(fees);
  const parts = new Map();
  const without = new Set(), feeing = new Set(), investors = new Set();
  for (let d = from; d <= to; d = nextDay(d)) {
    for (const p of people) {
      if (!on(p, d)) continue;
      investors.add(p);
      const f = standing.filter((x) => String(x.person_id) === p && x.starts_on <= d && (x.ends_on == null || x.ends_on >= d))
        .sort((a, b) => Number(b.id) - Number(a.id))[0];
      if (!f) { without.add(p); continue; }
      feeing.add(p);
      const k = `${f.id}|${d.slice(0, 7)}`;
      const x = parts.get(k) || { monthly: Number(f.monthly_aed), month: d.slice(0, 7), days: 0 };
      x.days += 1; parts.set(k, x);
    }
  }
  const value = r2([...parts.values()].reduce((a, x) => a + r2((x.monthly * x.days) / daysIn(x.month)), 0));
  return { value: feeing.size ? value : null, investors: investors.size, with_fee: feeing.size, without_fee: without.size };
}

/** The investors' part of [from, to, platform, fleet], or null when nobody is
    an investor on any of those days. */
export async function investorBlock(q, netSplit, p, today = dubaiToday()) {
  const [from, wantTo, platform, fleet] = p;
  const to = wantTo < today ? wantTo : today;
  /* Everybody who was ever an investor, with their whole timeline. The table
     is small, and empty of investors today: one read and out. */
  const changes = await q(INVESTOR_CHANGES, [to]);
  if (!changes.length) return null;
  const who = investorDays(changes);
  if (!who.any(from, to)) return null;

  const s = await netSplit(p);
  const by = new Map();
  for (const a of s.atoms) {
    const key = a.acct ? s.keyOf(a.acct, a.person_key) : null;
    if (!key || !key.startsWith('p:') || !who.on(key.slice(2), a.day)) continue;
    const b = by.get(a.platform) || { gross: 0, fee: 0, vat: 0, tips: 0, tolls: 0, refunds: 0 };
    for (const k of LINES) b[k] += a[k];
    by.set(a.platform, b);
  }
  const platforms = [...by.entries()].map(([k, b]) => ({ platform: k, gross_revenue: aedOf(b.gross), platform_commission: s.unmeasured.has(k) ? null : aedOf(b.fee + b.vat),
    tips: aedOf(b.tips), tolls: aedOf(b.tolls), net_revenue: s.unmeasured.has(k) ? null : aedOf(LINES.reduce((x, l) => x + b[l], 0)) }));
  const short = platforms.find((x) => x.net_revenue == null);
  const net = short ? null : r2(platforms.reduce((x, b) => x + b.net_revenue, 0));

  const fees = (await q(`SELECT id, person_id::text AS person_id, monthly_aed::float AS monthly_aed, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
      to_char(ends_on, 'YYYY-MM-DD') AS ends_on, replaces_id FROM investor_fee WHERE ${FEE_COUNTS}`));
  const due = feesDue(who, fees, from, to);
  const none = `${due.without_fee} of ${due.investors} investor driver${due.investors === 1 ? '' : 's'} ${due.without_fee === 1 ? 'has' : 'have'} no monthly fee entered for some of these dates`;
  const feeLine = platform || fleet
    ? { value: null, absent_reason: 'an investor’s fee is for the person, not for one fleet or one platform, so it is not split here' }
    : due.value == null
      ? { value: null, absent_reason: 'no monthly fee has been entered for these investor drivers (Driver category page)' }
      : { value: due.value, at_least: due.without_fee > 0,
        note: `What ${due.with_fee} investor driver${due.with_fee === 1 ? ' owes' : 's owe'} for these dates, paid or not: a part month is counted by its days.${due.without_fee ? ` ${none}.` : ''}` };
  return { people: due.investors, ids: who.everyDay(from, to),
    on: who.on, by_platform: platforms, net_revenue: net, net_revenue_absent_reason: short ? s.unmeasured.get(short.platform) : null, fees: feeLine };
}

/* ── entering a fee ─────────────────────────────────────────────────────── */
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s) => typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** A fee from a POST body, or { error } in a sentence. */
export function validateFee(body) {
  const b = body || {};
  const id = (v) => (v == null || v === '' ? null : /^\d+$/.test(String(v)) ? Number(v) : NaN);
  const person = id(b.person_id), replaces = id(b.replaces_id);
  if (!person || Number.isNaN(person)) return { error: 'Choose the investor driver this fee is for.' };
  if (Number.isNaN(replaces)) return { error: 'The entry this one corrects is named by its number.' };
  const note = b.note == null ? null : String(b.note).trim() || null;
  if (note && note.length > 500) return { error: 'The note is longer than 500 characters.' };
  if (b.remove === true) {
    if (!replaces) return { error: 'Say which entry was a mistake.' };
    if (!note) return { error: 'Say what was wrong with the entry.' };
    return { row: { person_id: person, monthly_aed: null, starts_on: null, ends_on: null, replaces_id: replaces, note } };
  }
  const monthly = b.monthly_aed === '' || b.monthly_aed == null ? NaN : Number(b.monthly_aed);
  if (!Number.isFinite(monthly) || monthly <= 0) return { error: 'The monthly fee is an amount above zero, in AED.' };
  if (monthly > 100000) return { error: 'The monthly fee is more than AED 100,000: check the figure.' };
  if (Math.abs(monthly * 100 - Math.round(monthly * 100)) > 1e-6) return { error: 'The monthly fee has more than two decimals.' };
  if (!isDay(b.starts_on)) return { error: 'The fee needs its first day, as YYYY-MM-DD.' };
  const ends = b.ends_on == null || b.ends_on === '' ? null : b.ends_on;
  if (ends != null && !isDay(ends)) return { error: 'The last day is written YYYY-MM-DD, or left empty when there is none yet.' };
  if (ends != null && ends < b.starts_on) return { error: 'The last day is before the first day.' };
  return { row: { person_id: person, monthly_aed: r2(monthly), starts_on: b.starts_on, ends_on: ends, replaces_id: replaces, note } };
}
