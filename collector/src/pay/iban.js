/* AN ACCOUNT, A WORKER NUMBER AND A BANK CODE, CHECKED BEFORE THEY ARE KEPT.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md, salary bank file. Pure. Every answer is a reason
   in words and NEVER repeats the number: a reason is printed on a page, sent in
   a refusal and may reach a log, and an account must reach none of them.

   A UAE IBAN is AE, two check digits, a three-digit bank number and sixteen
   digits of the account: 23 characters. The check digits are ISO 13616's: the
   first four characters go to the end, each letter becomes two digits (A is 10),
   and the whole number leaves 1 when divided by 97. One wrong digit, or two
   neighbours the wrong way round, never does. */
export const tidyNumber = (v) => String(v ?? '').replace(/[\s-]/g, '').toUpperCase();
export function mod97(s) {
  let r = 0;
  for (const c of s) { const v = c >= '0' && c <= '9' ? c : String(c.charCodeAt(0) - 55); for (const d of v) r = (r * 10 + Number(d)) % 97; }
  return r;
}
/** Why an account cannot be used, or null. */
export function ibanProblem(v) {
  const s = tidyNumber(v);
  if (!s) return 'no account is typed';
  if (!/^[A-Z]{2}/.test(s)) return 'the account is not an IBAN: it starts with AE';
  if (s.slice(0, 2) !== 'AE') return 'the account is not in the UAE: its IBAN does not start with AE';
  if (!/^AE\d+$/.test(s)) return 'the account has a letter where a digit belongs';
  if (s.length !== 23) return `the account has ${s.length} characters and a UAE IBAN has 23`;
  /* The bank works them out as 98 less a remainder, so they are 02 to 98. 00, 01
     and 99 leave the same remainder as 97, 98 and 02, and are never right. */
  if (mod97(s.slice(4) + s.slice(0, 4)) !== 1 || /^AE(00|01|99)/.test(s)) return 'the account fails its check digits, so a digit is wrong or two are swapped';
  return null;
}
export function routeProblem(v) {
  const s = tidyNumber(v);
  return !s ? 'no bank code is typed' : /^\d{9}$/.test(s) ? null : 'the bank code is not 9 digits';
}
/** The bank's number is inside both: the code's second to fourth digits, the
    IBAN's fifth to seventh. Different is asked about, not refused: a payroll
    card can sit behind another bank's code. */
export const sameBank = (route, iban) => tidyNumber(route).slice(1, 4) === tidyNumber(iban).slice(4, 7);
export function workerProblem(v) {
  const s = tidyNumber(v);
  return !s ? 'no worker number is typed' : /^[0-9A-Z]{14,35}$/.test(s) ? null : 'the worker number has fewer than 14 characters, or a sign in it';
}
export const lastFour = (v) => tidyNumber(v).slice(-4);
