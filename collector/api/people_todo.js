/* What this part puts on the To do page (docs/RUN-PLAN.md): the driver sheet,
   contract facts and accounts that wait for a second person, and the drivers HR
   still has something to type for. Counts only: no name, no number of a person. */
import { readWork } from '../src/pay/work.js';
import { addedDrivers, withoutMobile } from './people_routes.js';

const many = (n, one, more) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
const ON = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`;
/** How long an account may take to come before somebody should ask. */
const SOON_DAYS = 14;

export async function todoItems(q, { today }) {
  const [[sheet], [facts], [splits], added, silent, work] = await Promise.all([
    q(`SELECT rows_held::int AS n, ${ON('entered_at')} AS oldest FROM driver_sheet WHERE approved_by IS NULL AND refused_by IS NULL`),
    q(`SELECT count(*)::int AS n, ${ON('min(entered_at)')} AS oldest FROM work_fact WHERE approved_by IS NULL AND refused_by IS NULL`),
    q(`SELECT count(*)::int AS n, ${ON('min(entered_at)')} AS oldest, min(from_person)::int AS person FROM driver_account_split WHERE approved_by IS NULL AND refused_by IS NULL`),
    addedDrivers(q), withoutMobile(q, { today }), readWork(q, { on: today })]);
  const old = new Date(Date.parse(`${today}T12:00:00Z`) - SOON_DAYS * 864e5).toISOString().slice(0, 10);
  /* A driver who left is asked about no more: no account is coming for him, and
     the line stood as late for ever (review, 2026-12-28). */
  const gone = (p) => p.cat?.category === 'cancelled' && p.cat.since <= today;
  const none = added.filter((p) => !p.accounts && p.entered_on <= old && !gone(p));
  const bare = work.people.filter((p) => !p.left && (p.missing.includes('joined') || p.missing.includes('basic_wage')));
  const item = (key, kind, count, text, owners, href, oldest = null) => ({ key, kind, text, count, owners, href, due: null, oldest });
  return [
    sheet && item('driver-sheet', 'waiting', 1, `A driver sheet with ${many(sheet.n, 'driver', 'drivers')} waits for one second person.`, ['FIN', 'MGT'], ['driver-sheet'], sheet.oldest),
    facts.n > 0 && item('contract-facts', 'waiting', facts.n, `${many(facts.n, 'contract line waits', 'contract lines wait')} for a second person.`, ['FIN', 'MGT'], ['contracts'], facts.oldest),
    splits.n > 0 && item('account-splits', 'waiting', splits.n, `${many(splits.n, 'platform account is', 'platform accounts are')} said to be on the wrong driver and ${splits.n === 1 ? 'waits' : 'wait'} for a second person.`, ['MGT', 'HRO'], splits.n === 1 ? ['driver-sheet', 'one', String(splits.person)] : ['driver-sheet', 'add'], splits.oldest),
    none.length > 0 && item('added-no-account', 'late', none.length, `${many(none.length, 'driver added here has', 'drivers added here have')} had no platform account for ${SOON_DAYS} days or more.`, ['HRO'], ['driver-sheet', 'add'], none.reduce((a, p) => (p.entered_on < a ? p.entered_on : a), today)),
    bare.length > 0 && item('contract-missing', 'late', bare.length, `${many(bare.length, 'driver we pay has', 'drivers we pay have')} no joining date or no basic wage on file.`, ['HRO'], ['driver-sheet']),
    silent.length > 0 && item('driver-no-mobile', 'late', silent.length, `${many(silent.length, 'driver has', 'drivers have')} no mobile, so no text and no sign-in code can reach them.`, ['HRO'], silent.length === 1 ? ['driver-sheet', 'one', String(silent[0].person_id)] : ['driver-sheet', 'one']),
  ].filter(Boolean);
}
