/* DRIVER CATEGORY — the rules, the "category on a date" SQL and the 90-day move.
   ─────────────────────────────────────────────────────────────────────────
   docs/DRIVER-CATEGORY-PLAN.md, phase 1; FIX-STATUS DCT; sql/schema_v133.sql.

   A person (driver.id) is Company · New Driver, Company · Commissioned Driver,
   Company · Fixed Salary Driver, Investor, or Cancelled — set by a person from
   HR's information on the Driver category page — or NOT YET SET, which is a
   real state and never a default. Shared by the read API
   (api/driver_category_routes.js) and the collector's daily job
   (src/index.js), so the two cannot disagree about what "current" means.

   ── CURRENT, ON A DATE ─────────────────────────────────────────────────
   The category on day D is the latest row with effective_from <= D; two rows
   on the same effective day are ordered by when they were set, then by id. A
   row dated ahead (HR files a cancellation that takes effect on the 31st) is
   NEXT, not current, and the page shows it as scheduled.

   ── THE NEW-DRIVER PERIOD AND DAY 91 ───────────────────────────────────
   "For more than 90 days, move him to commissioned" (the operator,
   2026-12-17). A New Driver row STATES new_since, the day his 90 days count
   from; day 91 is new_since + 90. A re-save that gives none keeps his current
   start (the route fills it), so fixing a note does not restart his 90 days;
   a later start, a re-hire or "back to New for another 90 days" is one date
   HR types. The first build inferred the start from the dates of the rows and
   the review of 2026-12-17 reproduced three ways that went wrong (a start
   that could not be moved later, a re-hire "kept New" for ever by an old
   automatic move, and no way to say how long a driver put back stays New).

   The daily job writes ONE row per due person — Company · Commissioned,
   source 'auto_90_day', effective day 91, or the New row's own effective date
   when that is later (HR entered him New after day 91 had passed, so the
   move cannot be dated before the row it follows) — and it shows in his
   history like any other change. Once moved he is no longer New, so a second
   pass writes nothing. A driver HR sets back to New with a start already 90
   days gone is moved at the next pass: the POST answer says so before it
   happens (will_move). */

export const CATEGORIES = Object.freeze(['company', 'investor', 'cancelled']);
export const SUBCATEGORIES = Object.freeze(['new', 'commissioned', 'fixed_salary']);
export const CANCEL_REASONS = Object.freeze(['resigned', 'terminated', 'visa_cancelled', 'absconded', 'end_of_contract', 'other']);
export const CATEGORY_LABEL = Object.freeze({ company: 'Company', investor: 'Investor', cancelled: 'Cancelled' });
export const SUBCATEGORY_LABEL = Object.freeze({ new: 'New Driver', commissioned: 'Commissioned Driver', fixed_salary: 'Fixed Salary Driver' });
export const REASON_LABEL = Object.freeze({
  resigned: 'Resigned', terminated: 'Terminated', visa_cancelled: 'Visa cancelled',
  absconded: 'Absconded', end_of_contract: 'End of contract', other: 'Other',
});
/** Day 91 is the run's start + NEW_DAYS. */
export const NEW_DAYS = 90;
/** "Nearing 90 days": day 91 falls within this many days. */
export const NEARING_DAYS = 14;
/** "Not yet set" is flagged for a person with a booking in this many days. */
export const NOT_SET_DAYS = 60;
export const AUTO_BY = 'system: the 90-day rule';
/** One POST may set at most this many people. */
export const BULK_MAX = 500;
const NOTE_MAX = 500;

export const dubaiToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s) => typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Validate a POST body into the row to write, or { error }. Every rule the
    database CHECKs (sql/schema_v133.sql) is checked here first so the page
    gets a sentence, not a constraint name. `today` is a Dubai date. */
export function validateChange(body, today = dubaiToday()) {
  const b = body || {};
  const ids = Array.isArray(b.person_ids) ? b.person_ids : (b.person_id != null ? [b.person_id] : []);
  /* A person number is a number or its digits — never `true`, which Number()
     would turn into person 1 (the review of 2026-12-17). */
  const okId = (v) => (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v)));
  const personIds = [...new Set(ids.map(Number))];
  if (!ids.length || !ids.every(okId) || personIds.some((n) => !Number.isSafeInteger(n) || n <= 0)) {
    return { error: 'person_id (or person_ids[]) is required: the people to set, by their person number.' };
  }
  if (personIds.length > BULK_MAX) return { error: `At most ${BULK_MAX} people in one change.` };
  const category = String(b.category ?? '');
  if (!CATEGORIES.includes(category)) return { error: `category must be one of: ${CATEGORIES.join(', ')}.` };
  const sub = b.subcategory == null || b.subcategory === '' ? null : String(b.subcategory);
  if (category === 'company' && !SUBCATEGORIES.includes(sub ?? '')) {
    return { error: 'A Company driver needs a subcategory: New Driver, Commissioned Driver or Fixed Salary Driver.' };
  }
  if (category !== 'company' && sub != null) return { error: 'Only a Company driver has a subcategory.' };
  const note = b.note == null ? null : String(b.note).trim() || null;
  if (note && note.length > NOTE_MAX) return { error: `The note is longer than ${NOTE_MAX} characters.` };
  const day = (k) => (b[k] == null || b[k] === '' ? null : String(b[k]));
  let lwd = day('last_working_day');
  let cancelledOn = day('cancelled_on');
  let reason = b.cancel_reason == null || b.cancel_reason === '' ? null : String(b.cancel_reason);
  if (category === 'cancelled') {
    if (!lwd || !cancelledOn || !reason) {
      return { error: 'A cancellation needs the last working day, the cancellation date and a reason.' };
    }
    if (!isDay(lwd) || !isDay(cancelledOn)) return { error: 'Dates are written YYYY-MM-DD.' };
    if (lwd > cancelledOn) return { error: 'The last working day cannot be after the cancellation date.' };
    if (!CANCEL_REASONS.includes(reason)) return { error: `The reason must be one of: ${CANCEL_REASONS.join(', ')}.` };
    if (reason === 'other' && !note) return { error: 'A reason of "Other" needs a note saying what it was.' };
  } else if (lwd || cancelledOn || reason) {
    return { error: 'Only a cancellation carries a last working day, a cancellation date or a reason.' };
  } else { lwd = null; cancelledOn = null; reason = null; }
  /* A cancellation takes effect on its cancellation date unless HR says
     otherwise; anything else from today. */
  const eff = day('effective_from') ?? (category === 'cancelled' ? cancelledOn : today);
  if (!isDay(eff)) return { error: 'The effective date is written YYYY-MM-DD.' };
  if (eff < '2015-01-01') return { error: 'The effective date is before 2015.' };
  if (eff > addDays(today, 366)) return { error: 'The effective date is more than a year ahead.' };
  /* New since: only for a New Driver. Left out, the route keeps his current
     start if he is New already, and otherwise takes the effective date. */
  const ns = day('new_since');
  if (ns != null && sub !== 'new') return { error: 'Only a New Driver has a "New since" date.' };
  if (ns != null && !isDay(ns)) return { error: 'New since is written YYYY-MM-DD.' };
  if (ns != null && ns < '2015-01-01') return { error: 'New since is before 2015.' };
  if (ns != null && ns > addDays(today, 366)) return { error: 'New since is more than a year ahead.' };
  return { personIds, row: { category, subcategory: category === 'company' ? sub : null, effective_from: eff,
    last_working_day: lwd, cancelled_on: cancelledOn, cancel_reason: reason, note, new_since: ns } };
}

/* The SQL pieces, as CTE bodies over a CTE `t(today)`. Each reads only
   driver_category_change, so the list, the history and the job share them.
   `cur` is the row in force today; `nxt` the first one dated ahead; `canc`
   the cancellation the cancelled-flags judge — the one in force, or else the
   first cancellation dated ahead, even behind another scheduled change (the
   review of 2026-12-17: reading it from `nxt` alone missed that one). */
export const CURRENT_CTE = `
  cur AS (
    SELECT DISTINCT ON (c.person_id) c.*
      FROM driver_category_change c, t
     WHERE c.effective_from <= t.today
     ORDER BY c.person_id, c.effective_from DESC, c.set_at DESC, c.id DESC),
  nxt AS (
    SELECT DISTINCT ON (c.person_id) c.*
      FROM driver_category_change c, t
     WHERE c.effective_from > t.today
     ORDER BY c.person_id, c.effective_from, c.set_at DESC, c.id DESC),
  canc AS (
    SELECT DISTINCT ON (person_id) person_id, last_working_day FROM (
      SELECT person_id, last_working_day, 0 AS pri, effective_from FROM cur WHERE category = 'cancelled'
      UNION ALL
      SELECT c.person_id, c.last_working_day, 1, c.effective_from
        FROM driver_category_change c, t
       WHERE c.effective_from > t.today AND c.category = 'cancelled') x
     ORDER BY person_id, pri, effective_from)`;

/** Move every Company · New Driver past day 90 to Commissioned. Idempotent:
    a person it has moved is no longer New, so a second pass writes nothing.
    Returns the rows it wrote. `today` (YYYY-MM-DD, Dubai) for tests. */
export async function autoCommission(q, { today = dubaiToday() } = {}) {
  return q(`
    WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE}
    INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, note, source, set_by)
    SELECT cur.person_id, 'company', 'commissioned',
           greatest(cur.new_since + ${NEW_DAYS}, cur.effective_from),
           'Day 91 as a New Driver (New since ' || to_char(cur.new_since, 'YYYY-MM-DD') || ').',
           'auto_90_day', $2
      FROM cur CROSS JOIN t
     WHERE cur.category = 'company' AND cur.subcategory = 'new'
       AND cur.new_since + ${NEW_DAYS} <= t.today
    RETURNING person_id, to_char(effective_from, 'YYYY-MM-DD') AS effective_from`, [today, AUTO_BY]);
}
