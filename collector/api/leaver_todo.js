/* WHAT DRIVERS WHO LEAVE PUT ON THE TO DO PAGE (RUN, docs/RUN-PLAN.md; finding
   P23). One line for each kind of step, for the role whose step it is, read from
   the same answer as the page (api/leaver_routes.js readLeavers), so a count here
   is a count of lines there. No name and no amount: the page has both, for the
   people who may see them. */
import { readLeavers, STEPS } from './leaver_routes.js';

const n = (c, one, many) => `${c} ${c === 1 ? one : many}`;
const drivers = (c) => n(c, 'driver who left', 'drivers who left');
const SAYS = {
  car: (c) => `${drivers(c)}: the car is not handed back yet.`,
  account: (c) => `${n(c, 'platform account', 'platform accounts')} of drivers who left ${c === 1 ? 'is' : 'are'} not closed yet.`,
  cash: (c) => `${drivers(c)}: the cash is not counted and handed in.`,
  papers: (c) => `${drivers(c)}: papers and company things are not back yet.`,
  pay: (c) => `${drivers(c)}: the last money is not paid.`,
};

export async function todoItems(q, { today, fleet = null }) {
  const rows = (await readLeavers(q, { today })).filter((r) => !fleet || r.fleet_id === fleet);
  const out = []; const put = (key, kind, text, count, owners, dues, to = null) => { if (count) out.push({ key, kind, text, count, owners, href: ['leavers', to], due: dues.sort()[0] || null, oldest: dues.sort()[0] || null }); };
  const left = rows.filter((r) => r.state === 'not_started' && r.last_day <= today);
  put('leaver_not_started', 'waiting', `${drivers(left.length)}: nobody has started the list of steps.`, left.length, ['HRO'], left.map((r) => r.last_day));
  /* The last day has come: a step of somebody who still drives is not to do. */
  const live = rows.filter((r) => r.state === 'open' && r.last_day <= today);
  for (const key of Object.keys(SAYS)) {
    /* Money that waits for a second person is that person's line, not Finance's. */
    const open = live.flatMap((r) => r.steps.filter((s) => s.key === key && s.state === 'open' && !(key === 'pay' && r.money?.state === 'waiting')));
    put(`leaver_${key}`, open.some((s) => s.due < today) ? 'late' : 'waiting', SAYS[key](open.length), open.length, [STEPS[key].owner], open.map((s) => s.due));
  }
  const wait = rows.filter((r) => r.money?.state === 'waiting');
  put('leaver_approve', 'waiting', `The last money of ${n(wait.length, 'driver', 'drivers')} who left waits for a second person.`, wait.length, ['MGT'], wait.map((r) => r.money.prepared_on));
  const still = rows.flatMap((r) => r.steps.filter((s) => s.still && s.state === 'done'));
  put('leaver_still_live', 'waiting', `${n(still.length, 'account', 'accounts')} ticked as closed ${still.length === 1 ? 'is' : 'are'} still active on the platform.`, still.length, ['HRO'], []);
  return out;
}
