/* What complaints put on the To do page (the contract: one plain sentence, a
   count, who it is for, where it opens; no name and no phone). Overdue ones and
   those due today; an item that is with us and has not gone back. */
export async function todoItems(q, { today, fleet = null } = {}) {
  const [r] = await q(`SELECT count(*) FILTER (WHERE due_on < $1::date)::int AS late, to_char(min(due_on) FILTER (WHERE due_on < $1::date), 'YYYY-MM-DD') AS oldest,
        count(*) FILTER (WHERE due_on = $1::date)::int AS today, count(*) FILTER (WHERE kind = 'lost_item' AND item_where IN ('in_car', 'with_driver', 'office'))::int AS held, to_char(min(entered_at AT TIME ZONE 'Asia/Dubai') FILTER (WHERE kind = 'lost_item' AND item_where IN ('in_car', 'with_driver', 'office')), 'YYYY-MM-DD') AS held_since
      FROM complaint WHERE closed_at IS NULL AND undone_at IS NULL AND ($2::text IS NULL OR fleet_id = $2)`, [today, fleet]);
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`; const owners = ['OPS', 'DSP', 'SAF'];
  return [
    r.late && { key: 'desk-late', kind: 'late', count: r.late, text: `${n(r.late, 'complaint is', 'complaints are')} late.`, owners, href: ['complaints'], due: r.oldest, oldest: r.oldest },
    r.today && { key: 'desk-today', kind: 'today', count: r.today, text: `${n(r.today, 'complaint has', 'complaints have')} to be done today.`, owners, href: ['complaints'], due: today, oldest: null },
    r.held && { key: 'desk-item', kind: 'waiting', count: r.held, text: `${n(r.held, 'lost item is', 'lost items are')} found and not given back yet.`, owners, href: ['complaints'], due: null, oldest: r.held_since },
  ].filter(Boolean);
}
