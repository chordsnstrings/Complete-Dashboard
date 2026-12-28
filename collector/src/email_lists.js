/* THE THREE OTHER E-MAIL LISTS: the 08:00 cash e-mail, the 08:00 low-trips
   e-mail and the monthly report.
   ─────────────────────────────────────────────────────────────────────────
   Who got them was typed into the hosting settings (CASH_REPORT_RECIPIENTS,
   LOW_TRIPS_RECIPIENTS, MONTHLY_REPORT_RECIPIENTS): no Owner could see it on
   a screen, and a person whose account was stopped went on getting drivers'
   names, mobiles and cash by e-mail every morning (measured 2026-12-28:
   suspending somebody touched none of the four lists).

   One table now (email_list_member, v193), one row per list and address. The
   hosting setting starts each list ONCE, the first time it is read, exactly as
   REPORT_RECIPIENTS starts the daily one (src/daily_report.js recipients), so
   nobody on a list loses it by the move. "Once" is asked of every row the list
   ever had, removed ones too: a list the Owner has emptied stays empty.
   The setting is read by whichever of the two programs asks first; an empty
   setting writes nothing, so the other one can still start the list.

   Stopping a person (suspended, or left the company) takes their address off
   all four lists: takeOffLists, called by api/access/routes.js, which says so. */
import { get } from './settings.js';
import { EMAIL, recipients } from './daily_report.js';

export const LISTS = Object.freeze({
  cash: { setting: 'CASH_REPORT_RECIPIENTS', name: 'Cash e-mail' },
  low_trips: { setting: 'LOW_TRIPS_RECIPIENTS', name: 'Low-trips e-mail' },
  monthly: { setting: 'MONTHLY_REPORT_RECIPIENTS', name: 'Monthly report' },
});
export const DAILY = 'Daily report';
export const NOBODY = 'nobody is on this list (Access, Settings)';

export const addresses = (raw) =>
  [...new Set(String(raw || '').split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => EMAIL.test(s)))];

async function start(q, list) {
  const seed = addresses(get(LISTS[list].setting, ''));
  if (!seed.length) return;
  await q(`INSERT INTO email_list_member (list, email, added_by)
    SELECT $1, e, 'initial list' FROM unnest($2::text[]) WITH ORDINALITY AS s(e, n)
     WHERE NOT EXISTS (SELECT 1 FROM email_list_member WHERE list = $1) ORDER BY n
    ON CONFLICT DO NOTHING`, [list, seed]);
}

/** Who is on a list now: [{ id, email, added_by, added_at }]. */
export async function listMembers(q, list) {
  await start(q, list);
  return (await q(`SELECT id, email, added_by, added_at FROM email_list_member
     WHERE list = $1 AND removed_at IS NULL ORDER BY id`, [list])).map((r) => ({ ...r, id: Number(r.id) }));
}
/** The addresses the sending run writes to; `only` is one address sent by hand. */
export const listAddresses = async (q, list, only = null) =>
  (only ? addresses(only) : (await listMembers(q, list)).map((r) => r.email));

export async function addToList(q, list, email, by) {
  await start(q, list);
  const [r] = await q(`INSERT INTO email_list_member (list, email, added_by) VALUES ($1, lower($2), $3)
    ON CONFLICT DO NOTHING RETURNING id`, [list, email, by]);
  return r ? Number(r.id) : null;
}
export async function removeFromList(q, list, id, by) {
  const [r] = await q(`UPDATE email_list_member SET removed_at = now(), removed_by = $3
     WHERE list = $1 AND id = $2 AND removed_at IS NULL RETURNING email`, [list, id, by]);
  return r?.email || null;
}
/** Takes one address off every list; answers the names of the lists it was on. */
export async function takeOffLists(q, email, by) {
  await recipients(q);
  for (const l of Object.keys(LISTS)) await start(q, l);
  const daily = await q(`UPDATE report_recipient SET removed_at = now(), removed_by = $2
     WHERE lower(email) = lower($1) AND removed_at IS NULL RETURNING id`, [email, by]);
  const rest = await q(`UPDATE email_list_member SET removed_at = now(), removed_by = $2
     WHERE lower(email) = lower($1) AND removed_at IS NULL RETURNING list`, [email, by]);
  const off = new Set(rest.map((r) => r.list));
  return [...(daily.length ? [DAILY] : []), ...Object.keys(LISTS).filter((l) => off.has(l)).map((l) => LISTS[l].name)];
}
