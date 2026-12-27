/* Closing a month in a test, the way it is closed on the page: two people, and
   a named reason for every check that is not a cost (api/month_close.js). A
   made-up month has no bank statement and no collector run, so without this
   every test that needs a closed month would write the same twelve lines.
   `post(path, body, by)` answers { status, body }. What it returns is the
   closing itself; a cost that is missing still refuses it. */
export async function readyToClose(post, get, month, { asker = 'haseeb' } = {}) {
  const m = await get(`/api/costs/month?month=${month}`);
  for (const c of m.checks.filter((x) => x.state === 'open' && x.may_leave)) await post('month/leave', { month, check: c.key, who: 'Test Person', why: 'made up', dry_run: false }, asker);
  return post('month/ask', { month, dry_run: false }, asker);
}
export async function closeMonth(post, get, month, { asker = 'haseeb', closer = 'ahsan' } = {}) {
  const asked = await readyToClose(post, get, month, { asker });
  if (asked.status !== 200) return asked;
  return post('month/close', { month, dry_run: false }, closer);
}
