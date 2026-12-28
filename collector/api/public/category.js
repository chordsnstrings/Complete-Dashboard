/* DRIVER CATEGORY — the words and the badge, shared by every place it shows.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS DCT, docs/DRIVER-CATEGORY-PLAN.md §5. The Driver category page,
   the badge on the driver page (desktop, and read-only on the phone driver
   screen) and the Category column on the Drivers list all say a category the
   same way, from here: "Company · Commissioned", "Investor",
   "Cancelled · 12 Dec · Resigned", "Not yet categorized".

   NOT YET CATEGORIZED IS A STATE, NOT A BLANK. A person with no row is shown as such,
   in amber, never as an empty cell that reads like "nothing to say".

   WHERE A BADGE CANNOT BE READ. The badge and the column are decorations of
   pages that are about something else. When the category read answers 404 —
   a server that has no categories, which is what the frozen classic and phone
   harnesses serve — they draw nothing at all. Any OTHER failure is said in
   plain words where the badge would be (catFailure), because a missing badge
   on a server that has categories reads as "not yet categorized", which is false. */
import { esc, pill } from './ui.js';
import { dayMonth } from './tz.js';
import { hides, NOT_SHOWN } from './access.js';

export const CAT_LABEL = Object.freeze({ company: 'Company', investor: 'Investor', cancelled: 'Cancelled' });
export const SUB_LABEL = Object.freeze({ new: 'New Driver', commissioned: 'Commissioned', fixed_salary: 'Fixed Salary' });
export const SUB_LONG = Object.freeze({ new: 'New Driver', commissioned: 'Commissioned Driver', fixed_salary: 'Fixed Salary Driver' });
export const REASON_LABEL = Object.freeze({
  resigned: 'Resigned', terminated: 'Terminated', visa_cancelled: 'Visa cancelled',
  absconded: 'Absconded', end_of_contract: 'End of contract', other: 'Other',
});
/* The filter keys, in the order the page and the Drivers list offer them. */
export const CAT_KEYS = Object.freeze(['company', 'company.new', 'company.commissioned', 'company.fixed_salary',
  'investor', 'cancelled', 'unset']);
export const CAT_KEY_LABEL = Object.freeze({
  company: 'Company (all)', 'company.new': 'Company · New Driver', 'company.commissioned': 'Company · Commissioned',
  'company.fixed_salary': 'Company · Fixed Salary', investor: 'Investor', cancelled: 'Cancelled', unset: 'Not yet categorized',
});
/* What each one means, and how the driver is paid: the operator, 2026-12-25
   (docs/COMPANY-SYSTEM-PLAN.md): "Hotel Drivers have basic salary, Investor
   Drivers need to pay the company one fixed monthly money, and company
   drivers are on commission." The badge says it on hover, and the Category
   page prints the list. Keys are catKey()'s. */
export const CAT_MEANS = Object.freeze({
  'company.new': 'The first 90 days. Moves to Commissioned on day 91 by itself.',
  'company.commissioned': 'Paid a commission on what they bring in.',
  'company.fixed_salary': 'Hotel drivers, on a basic salary.',
  investor: 'Keeps their own fares and pays the company a fixed amount a month.',
  cancelled: 'The contract has ended, with its date and reason.',
  unset: 'Nobody has set a category for this person yet.',
});

/** 'company.new' | 'investor' | 'cancelled' | 'unset' */
export const catKey = (r) => (!r?.category ? 'unset'
  : r.category === 'company' ? `company.${r.subcategory}` : r.category);
/** Does row r fall under filter key k? 'company' takes every subcategory. */
export const catMatches = (r, k) => !k || k === 'all' || catKey(r) === k || (k === 'company' && r?.category === 'company');

/** "12 Dec" — a Dubai calendar day, written short. */
export const shortDay = (d) => (d
  ? dayMonth(`${String(d).slice(0, 10)}T12:00:00Z`)
  : '');

/** Why a list has no category to print: null where it has one. On the money pages the
    category is an HR field, so Finance was sent null for 119 drivers who have one and
    read "Not yet categorized" on every row; Management was sent it masked. */
const masked = (r) => /\u2022/.test(r?.category || '');
export const catWhyNot = (rows) => (rows.length && rows.every((r) => !r.category || masked(r))
  && (hides('HR') || rows.some(masked)) ? NOT_SHOWN : null);

/** The words: "Company · Commissioned", "Cancelled · 12 Dec · Resigned". */
export function catText(r) {
  if (!r?.category) return 'Not yet categorized';
  if (r.category === 'company') return `Company · ${SUB_LABEL[r.subcategory] || r.subcategory}`;
  if (r.category === 'cancelled') {
    return ['Cancelled', shortDay(r.cancelled_on), REASON_LABEL[r.cancel_reason] || ''].filter(Boolean).join(' · ');
  }
  return CAT_LABEL[r.category] || r.category;
}
export const catTone = (r) => (!r?.category ? 'warn' : r.category === 'cancelled' ? 'bad' : r.category === 'investor' ? 'plat' : 'ok');

/** The badge, with a title that says since when and who set it. */
export function catBadge(r, { next = null } = {}) {
  const bits = [];
  if (r?.category) {
    if (r.since || r.effective_from) bits.push(`since ${shortDay(r.since || r.effective_from)}`);
    if (r.set_by) bits.push(`set by ${r.set_by}`);
    if (r.source === 'auto_90_day') bits.push('moved by the 90-day rule');
    if (r.category === 'cancelled' && r.last_working_day) bits.push(`last working day ${shortDay(r.last_working_day)}`);
    if (CAT_MEANS[catKey(r)]) bits.unshift(CAT_MEANS[catKey(r)].replace(/\.$/, ''));
  } else bits.push('nobody has set this person\u2019s category yet');
  const n = next || r?.next;
  if (n?.category) bits.push(`from ${shortDay(n.effective_from)}: ${catText(n)}`);
  return pill(catText(r), catTone(r), bits.join(' \u00b7 '));
}

/** Is this failed read a server with no categories (404)? Then draw nothing. */
export const noCategories = (e) => /^404\b/.test(String(e?.message || ''));
/** A failed read in words, for where the badge would have been. */
export const catFailure = (e) => `<span class="ent-off" title="${esc(String(e?.message || e || ''))}">category could not be read</span>`;

/* ── TIERS (FIX-STATUS TIER) ─────────────────────────────────────────────
   Last month's tier, as the list, the history and the badges carry it:
   { month, tier, computed, status, final_from, reason, reason_text,
     overridden, override_reason }. Null means last month has not been worked
   out yet — said as that, never as "no tier". */
export const TIER_KEYS = Object.freeze(['A', 'B', 'C', 'none']);
export const TIER_KEY_LABEL = Object.freeze({ A: 'Tier A', B: 'Tier B', C: 'Tier C', none: 'No tier' });
const MONTH_LONG = (m) => (m ? new Date(`${String(m).slice(0, 7)}-15T12:00:00Z`)
  .toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
export const monthLong = MONTH_LONG;
export const tierKey = (t) => (t?.tier || 'none');
/** The tier badge. */
export function tierBadge(t) {
  if (!t) return '<span class="ent-off" title="last month\u2019s tiers have not been worked out yet">tier not worked out</span>';
  const when = MONTH_LONG(t.month);
  if (!t.tier) {
    return `<span class="ent-off" title="${esc(`${when}: ${t.reason_text || 'no tier'}`)}">no tier</span>`;
  }
  const bits = [when, t.status === 'final' ? 'final' : `provisional until ${shortDay(t.final_from)}`];
  if (t.overridden) bits.push(`overridden from ${t.computed ? `Tier ${t.computed}` : 'no tier'}: ${t.override_reason || ''}`);
  const tone = t.tier === 'A' ? 'ok' : t.tier === 'B' ? 'plat' : 'warn';
  return pill(`Tier ${t.tier}`, tone, bits.join(' \u00b7 '))
    + (t.status === 'final' ? '' : ' <small class="dim">provisional</small>')
    + (t.overridden ? ' <small class="dim">overridden</small>' : '');
}
