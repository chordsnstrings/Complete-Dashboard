/* A MONTH THAT IS CLOSED STAYS AS IT WAS.
   ─────────────────────────────────────────────────────────────────────────
   COMPANY-SYSTEM-PLAN 4.10: once Finance has closed November, no entry dated
   in November may be added, or the figures the owner read change under him.
   Before this file nothing stopped it: a cash hand-in typed in January with a
   November date moved November's statement, silently.

   ONE CHECK, CALLED INSIDE EVERY WRITE THAT CARRIES A DATE, in that write's
   own transaction: the driver account (advances, cash hand-ins, pay), an
   imported sheet, a hotel's payment, the garage's bills, and every cost and
   statement in the cost book. A check made before the transaction begins would
   let a month be closed between the check and the save, so the writer takes a
   shared lock and the person closing the month takes the exclusive one: they
   wait for each other, and one of them sees what the other did.

   WHAT IT DOES NOT STOP. A platform can still send a corrected figure for a
   closed month: those come from Uber, Bolt and Yango and are not typed here.
   The page that closes a month says so.

   A month is `YYYY-MM-01`. sql/schema_v157.sql period_lock_event holds every
   closing and every reopening; the last row about a month says what it is. */
export const monthOf = (day) => `${String(day).slice(0, 7)}-01`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m) => `${MONTHS[Number(String(m).slice(5, 7)) - 1]} ${String(m).slice(0, 4)}`;
export const nextMonth = (m) => {
  const y = Number(m.slice(0, 4)); const k = Number(m.slice(5, 7));
  return k === 12 ? `${y + 1}-01-01` : `${y}-${String(k + 1).padStart(2, '0')}-01`;
};
export const monthEnd = (m) => new Date(Date.parse(`${nextMonth(m)}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);

const KEY = `hashtext('period_lock')`;

/** Every closed month, oldest first: [{ month, by, on }]. */
export async function closedMonths(q) {
  return q(`SELECT to_char(month, 'YYYY-MM-DD') AS month, by_whom AS by, to_char(at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on
      FROM (SELECT DISTINCT ON (month) month, action, by_whom, at FROM period_lock_event ORDER BY month, id DESC) x
     WHERE action = 'closed' ORDER BY month`);
}

/** The writer's half of the lock, then the closed months. Call it first in
    the transaction that writes. */
export async function holdOpen(tq) {
  await tq(`SELECT pg_advisory_xact_lock_shared(${KEY})`);
  return closedMonths(tq);
}
/** The half the person closing or reopening a month takes. */
export const holdToClose = (tq) => tq(`SELECT pg_advisory_xact_lock(${KEY})`);

/** The sentence that refuses a write, or null when every day is in an open
    month. `days`: YYYY-MM-DD, or [from, to] for a span. */
export async function closedMonthRefusal(tq, days) {
  const closed = await holdOpen(tq);
  if (!closed.length) return null;
  for (const d of days.filter(Boolean)) {
    const [a, b] = Array.isArray(d) ? d : [d, d];
    const hit = closed.find((c) => c.month >= monthOf(a) && c.month <= monthOf(b));
    if (hit) return closedSentence(hit);
  }
  return null;
}
/* "haseeb" is stored and "Haseeb" is said, as sayWho() in cost_statement.js,
   which imports this file. */
const who = (w) => (/^[a-z]+$/.test(w || '') ? `${w[0].toUpperCase()}${w.slice(1)}` : w);
export const closedSentence = (c) => `${monthName(c.month)} is closed, so nothing dated in it can be added. ${who(c.by)} closed it on ${c.on}. `
  + 'Use a date in an open month, or reopen the month on What is missing.';
