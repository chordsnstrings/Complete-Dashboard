/* What cars, their papers and their fines put on the To do page.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars. Each line is one plain sentence with a count and the
   page that settles it, never a plate, a name or an amount. A line that cannot
   be read throws, and the page says so (api/todo_routes.js). */
import { garageWaiting } from './garage_sql.js';
import { papersDue } from './papers.js';
import { carQuestions } from '../src/car_questions.js';

const cars = (n) => `${n} ${n === 1 ? 'car' : 'cars'}`; const fines = (n) => `${n} ${n === 1 ? 'fine' : 'fines'}`;
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;

export async function todoItems(q, { today, fleet = null } = {}) {
  const [added, [f], bills, asked] = await Promise.all([
    q(`SELECT a.car_id::int AS car_id, ${ymd('a.first_day')} AS first_day, EXISTS (SELECT 1 FROM car_holding h WHERE h.car_id = a.car_id AND h.undone_at IS NULL) AS held FROM car_added a
        WHERE a.undone_at IS NULL AND ($1::text IS NULL OR a.fleet_id = $1) AND NOT EXISTS (SELECT 1 FROM car_end e WHERE e.car_id = a.car_id AND e.undone_at IS NULL)`, [fleet]),
    q(`SELECT count(*) FILTER (WHERE person_id IS NULL)::int AS nobody, ${ymd('min(pay_before) FILTER (WHERE person_id IS NULL)')} AS nobody_due, ${ymd(`min(entered_at AT TIME ZONE 'Asia/Dubai') FILTER (WHERE person_id IS NULL)`)} AS nobody_since,
              count(*) FILTER (WHERE person_id IS NOT NULL)::int AS decide, ${ymd('min(pay_before) FILTER (WHERE person_id IS NOT NULL)')} AS decide_due, ${ymd(`min(entered_at AT TIME ZONE 'Asia/Dubai') FILTER (WHERE person_id IS NOT NULL)`)} AS decide_since
         FROM fine_notice WHERE decision IS NULL AND withdrawn_at IS NULL AND ($1::text IS NULL OR fleet_id = $1)`, [fleet]),
    garageWaiting(q, { fleet }), carQuestions(q, { fleet, today })]);
  /* WHICH PAPERS A CAR LACKS is the reading of Papers due (api/papers.js) and no
     other: typed on the car file, filed by a platform, or paid for in the cost
     book. This line counted what was typed only, so a car Uber had filed a
     registration for stood here as late for ever while Papers due said it was
     in order (review, 2026-12-28). */
  const papers = new Map(added.length ? (await papersDue(q, { fleet, today })).cars.map((c) => [c.id, c.papers]) : []);
  const bare = added.filter((r) => { const p = papers.get(r.car_id); return p && (p.registration.state === 'none' || p.insurance.state === 'none'); });
  const free = added.filter((r) => !r.held); const oldest = (l) => l.map((r) => r.first_day).sort()[0] || null;
  const kind = (due) => (due && due < today ? 'late' : 'waiting'); const past = (due) => (due && due < today ? ' The day to pay has passed for at least one.' : '');
  return [
    asked.length && { key: 'cars-questions', kind: 'waiting', text: `${asked.length} ${asked.length === 1 ? 'question' : 'questions'} about a car\u2019s plate or VIN: the platforms and our list do not agree.`, count: asked.length, owners: ['OPS'], href: ['add-car'], due: null, oldest: null },
    bare.length && { key: 'cars-new-papers', kind: 'late', text: `${cars(bare.length)} added by hand ${bare.length === 1 ? 'has' : 'have'} no registration or no insurance recorded.`, count: bare.length, owners: ['OPS'], href: ['add-car'], due: null, oldest: oldest(bare) },
    free.length && { key: 'cars-new-price', kind: 'waiting', text: `${cars(free.length)} added by hand: nobody has said whether we own or lease ${free.length === 1 ? 'it' : 'them'}, or at what price.`, count: free.length, owners: ['FIN'], href: ['add-car'], due: null, oldest: oldest(free) },
    f.nobody && { key: 'fines-no-driver', kind: kind(f.nobody_due), text: `${fines(f.nobody)} ${f.nobody === 1 ? 'has' : 'have'} no driver. Say who had the car.${past(f.nobody_due)}`, count: f.nobody, owners: ['OPS'], href: ['fine'], due: f.nobody_due, oldest: f.nobody_since },
    f.decide && { key: 'fines-to-decide', kind: kind(f.decide_due), text: `${fines(f.decide)} with a driver: decide who pays.${past(f.decide_due)}`, count: f.decide, owners: ['FIN'], href: ['fine'], due: f.decide_due, oldest: f.decide_since },
    bills.length && { key: 'garage-bills-second', kind: 'waiting', text: `${bills.length} garage ${bills.length === 1 ? 'bill' : 'bills'} above the limit ${bills.length === 1 ? 'waits' : 'wait'} for a second person.`, count: bills.length, owners: ['FIN', 'MGT', 'OWN'], href: ['record-cost'], due: null, oldest: bills.map((b) => b.entered_on).filter(Boolean).sort()[0] || null },
  ].filter(Boolean);
}
