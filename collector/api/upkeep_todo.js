/* What service, kilometers and spare parts put on the To do page.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars. The same reading as Service due (api/upkeep_service.js)
   so the two can never say two numbers; 40 ms on 138 cars. The kilometers are
   asked for once a month: from the 25th it is late. */
import { serviceState } from './upkeep_service.js';

const cars = (n) => `${n} ${n === 1 ? 'car' : 'cars'}`;
export async function todoItems(q, { today, fleet = null } = {}) {
  const [s, [p]] = await Promise.all([serviceState(q, { today, fleet }),
    q(`SELECT count(*)::int AS n FROM part p WHERE p.retired_at IS NULL AND p.keep_at_least > coalesce((SELECT sum(m.qty) FROM part_move m WHERE m.part_id = p.id AND m.undone_at IS NULL), 0)`)]);
  const t = s.totals; const late = s.due.filter((x) => x.state === 'late').map((x) => x.due_on).filter(Boolean).sort()[0] || null; const day = Number(today.slice(8, 10));
  return [
    t.late && { key: 'service-late', kind: 'late', text: `${cars(t.late)} ${t.late === 1 ? 'is' : 'are'} late for a service or other planned work.`, count: t.late, owners: ['OPS', 'TEC'], href: ['service-due'], due: late, oldest: late },
    t.soon && { key: 'service-soon', kind: 'expiring', text: `${cars(t.soon)} ${t.soon === 1 ? 'needs' : 'need'} planned work soon.`, count: t.soon, owners: ['OPS', 'TEC'], href: ['service-due'], due: s.due.filter((x) => x.state === 'soon').map((x) => x.due_on).filter(Boolean).sort()[0] || null, oldest: null },
    t.not_read && { key: 'km-not-read', kind: day >= 25 ? 'late' : 'waiting', text: `The kilometers of ${cars(t.not_read)} were not read this month.`, count: t.not_read, owners: ['OPS', 'TEC'], href: ['service-due', 'km'], due: null, oldest: null },
    p.n && { key: 'parts-to-buy', kind: 'waiting', text: `${p.n} spare ${p.n === 1 ? 'part is' : 'parts are'} to buy: fewer on the shelf than the lowest amount.`, count: p.n, owners: ['OPS', 'TEC'], href: ['parts'], due: null, oldest: null },
  ].filter(Boolean);
}
