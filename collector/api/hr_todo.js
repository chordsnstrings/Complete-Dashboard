/* WHAT PEOPLE AND THEIR PAPERS PUT ON THE TO DO PAGE.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Papers of drivers and of office people
   that ran out or run out in 45 days, for the HR officer; leave somebody asked
   for and nobody answered, for Management. 45 days is the warning Papers due
   gives for a driver.

   The dates come from the one rule (api/papers_of_people.js), so a paper
   renewed and typed here leaves this list the same minute. An answer carries
   counts and days, never a name. */
import { rosterView } from './hr_roster.js';
import { typedPapers } from './papers_of_people.js';
import { STAFF_NOW } from './hr_routes.js';
import { DOCS, docStatus } from '../src/hr_roster.js';

const WARN = 45;
const n = (c, w) => `${c} ${w}${c === 1 ? '' : 's'}`;

export async function todoItems(q, { today, fleet = null } = {}) {
  const out = [];
  const add = (item) => { if (item.count > 0) out.push({ due: null, oldest: null, ...item }); };
  const papers = (list, { key, whose, one, href }) => {
    const late = list.filter((d) => d.days_left < 0); const soon = list.filter((d) => d.days_left >= 0 && d.days_left <= WARN);
    const first = (l) => l.map((d) => d.expires).sort()[0] || null;
    add({ key: `${key}-late`, kind: 'late', count: late.length, owners: ['HRO'], href: href('expired'), oldest: first(late), text: `${n(late.length, 'paper')} of ${late.length === 1 ? one : whose} ${late.length === 1 ? 'is' : 'are'} past the last day.` });
    add({ key: `${key}-soon`, kind: 'expiring', count: soon.length, owners: ['HRO'], href: href('due'), due: first(soon), text: `${n(soon.length, 'paper')} of ${soon.length === 1 ? one : whose} ${soon.length === 1 ? 'runs' : 'run'} out in the next ${WARN} days.` });
  };

  const view = await rosterView(q, { today, fleet });
  papers(view.people.filter((p) => p.on_list).flatMap((p) => DOCS.map((d) => p.documents[d.key]).filter((d) => d.expires)), { key: 'driver-papers', whose: 'drivers', one: 'a driver', href: (which) => ['hr-roster', which] });

  if (!fleet) {
    /* The office belongs to no fleet, so a reader of one fleet is not told. */
    const staff = await q(`SELECT id FROM (${STAFF_NOW}) s WHERE last_day IS NULL OR last_day::date >= $1::date`, [today]);
    const typed = await typedPapers(q);
    papers(staff.flatMap((s) => Object.values(typed.of({ staff: s.id })).map((r) => ({ expires: r.expires, days_left: docStatus(r.expires, today).days_left }))), { key: 'staff-papers', whose: 'office staff', one: 'an office person', href: () => ['office-staff'] });
  }

  const [w] = await q(`SELECT count(*)::int AS n, to_char(min(from_day), 'YYYY-MM-DD') AS first, to_char(min(asked_at AT TIME ZONE 'Asia/Dubai'), 'YYYY-MM-DD') AS asked FROM leave_request r
      WHERE answer IS NULL AND taken_at IS NULL AND ($1::text IS NULL OR EXISTS (SELECT 1 FROM driver_platform_id m JOIN driver_platform_state s ON s.platform = m.platform AND s.driver_ext_id = m.external_id WHERE m.driver_id = r.person_id AND m.detached_at IS NULL AND s.fleet_id = $1))`, [fleet]);
  add({ key: 'leave-asked', kind: w.first && w.first <= today ? 'late' : 'waiting', count: w.n, owners: ['MGT'], href: ['leave', 'requests'], due: w.first, oldest: w.asked, text: `${n(w.n, 'request')} for leave ${w.n === 1 ? 'waits' : 'wait'} for an answer.` });
  return out;
}
