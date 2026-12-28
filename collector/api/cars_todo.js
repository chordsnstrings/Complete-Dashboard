/* What cars, their papers and their fines put on the To do page.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars. Each line is one plain sentence with a count and the
   page that settles it, never a plate, a name or an amount. A line that cannot
   be read throws, and the page says so (api/todo_routes.js). */
import { garageWaiting } from './garage_sql.js';

const cars = (n) => `${n} ${n === 1 ? 'car' : 'cars'}`; const fines = (n) => `${n} ${n === 1 ? 'fine' : 'fines'}`;
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;

export async function todoItems(q, { today, fleet = null } = {}) {
  const paper = (kind) => `EXISTS (SELECT 1 FROM car_paper p WHERE p.car_id = a.car_id AND p.undone_at IS NULL AND p.kind = '${kind}')`;
  const [[added], [f], bills] = await Promise.all([
    /* A platform's own registration date is read on Papers due; a car added by hand has none until somebody types it. */
    q(`SELECT count(*) FILTER (WHERE NOT x.papered)::int AS papers, ${ymd('min(x.first_day) FILTER (WHERE NOT x.papered)')} AS papers_since, count(*) FILTER (WHERE NOT x.held)::int AS held, ${ymd('min(x.first_day) FILTER (WHERE NOT x.held)')} AS held_since
         FROM (SELECT a.first_day, ${paper('registration')} AND ${paper('insurance')} AS papered, EXISTS (SELECT 1 FROM car_holding h WHERE h.car_id = a.car_id AND h.undone_at IS NULL) AS held FROM car_added a
                WHERE a.undone_at IS NULL AND ($1::text IS NULL OR a.fleet_id = $1) AND NOT EXISTS (SELECT 1 FROM car_end e WHERE e.car_id = a.car_id AND e.undone_at IS NULL)) x`, [fleet]),
    q(`SELECT count(*) FILTER (WHERE person_id IS NULL)::int AS nobody, ${ymd('min(pay_before) FILTER (WHERE person_id IS NULL)')} AS nobody_due, ${ymd(`min(entered_at AT TIME ZONE 'Asia/Dubai') FILTER (WHERE person_id IS NULL)`)} AS nobody_since,
              count(*) FILTER (WHERE person_id IS NOT NULL)::int AS decide, ${ymd('min(pay_before) FILTER (WHERE person_id IS NOT NULL)')} AS decide_due, ${ymd(`min(entered_at AT TIME ZONE 'Asia/Dubai') FILTER (WHERE person_id IS NOT NULL)`)} AS decide_since
         FROM fine_notice WHERE decision IS NULL AND withdrawn_at IS NULL AND ($1::text IS NULL OR fleet_id = $1)`, [fleet]),
    garageWaiting(q, { fleet })]);
  const kind = (due) => (due && due < today ? 'late' : 'waiting'); const past = (due) => (due && due < today ? ' The day to pay has passed for at least one.' : '');
  return [
    added.papers && { key: 'cars-new-papers', kind: 'late', text: `${cars(added.papers)} added by hand ${added.papers === 1 ? 'has' : 'have'} no registration or no insurance recorded.`, count: added.papers, owners: ['OPS'], href: ['add-car'], due: null, oldest: added.papers_since },
    added.held && { key: 'cars-new-price', kind: 'waiting', text: `${cars(added.held)} added by hand: nobody has said whether we own or lease ${added.held === 1 ? 'it' : 'them'}, or at what price.`, count: added.held, owners: ['FIN'], href: ['add-car'], due: null, oldest: added.held_since },
    f.nobody && { key: 'fines-no-driver', kind: kind(f.nobody_due), text: `${fines(f.nobody)} ${f.nobody === 1 ? 'has' : 'have'} no driver. Say who had the car.${past(f.nobody_due)}`, count: f.nobody, owners: ['OPS'], href: ['fine'], due: f.nobody_due, oldest: f.nobody_since },
    f.decide && { key: 'fines-to-decide', kind: kind(f.decide_due), text: `${fines(f.decide)} with a driver: decide who pays.${past(f.decide_due)}`, count: f.decide, owners: ['FIN'], href: ['fine'], due: f.decide_due, oldest: f.decide_since },
    bills.length && { key: 'garage-bills-second', kind: 'waiting', text: `${bills.length} garage ${bills.length === 1 ? 'bill' : 'bills'} above the limit ${bills.length === 1 ? 'waits' : 'wait'} for a second person.`, count: bills.length, owners: ['FIN', 'MGT', 'OWN'], href: ['record-cost'], due: null, oldest: bills.map((b) => b.entered_on).filter(Boolean).sort()[0] || null },
  ].filter(Boolean);
}
