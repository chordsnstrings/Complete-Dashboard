/* WHO HAD A CARD MACHINE, FROM DAY TO DAY.
   ─────────────────────────────────────────────────────────────────────────
   THE DEFECT (RUN, M3). The Google Sheet names a driver on most card payments
   and nobody on the rest, and those rest are listed by machine. The office
   knows who had the machine in those days, and there was nowhere to say it: the
   list had no button, so the money stayed on nobody and the driver was asked for
   cash he had taken by card.

   WHAT SAVING DOES. One row: this machine was with this driver from that day to
   that day. Nothing is written on a payment, because the sheet is read again
   every hour. Every reader asks the machine only where the sheet names nobody
   (src/card_holder.js), so what the sheet says stands, and only this machine's
   payments of those days change hands. One machine is with one driver at a
   time: a second row over the same days is refused, and one that still runs is
   ended the day before the next driver gets the machine. */
import { no, missing, clash, text, reason, day, id, blank, r2, personOf } from './pay_form.js';
import { sayWho } from './cost_statement.js';
import { dubaiToday, daysBack } from '../src/card_notes.js';
import { HOLDER } from '../src/card_holder.js';

const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const holdsSql = (where) => `SELECT h.id, h.terminal_id, h.person_id, d.full_name AS name, to_char(h.from_day, 'YYYY-MM-DD') AS from_day, to_char(h.to_day, 'YYYY-MM-DD') AS to_day, h.note, h.set_by, to_char(h.set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS set_on
    FROM card_machine_hold h LEFT JOIN driver d ON d.id = h.person_id WHERE h.undone_at IS NULL AND ${where} ORDER BY h.terminal_id, h.from_day DESC`;
const holdOut = (h) => ({ ...h, id: Number(h.id), person_id: Number(h.person_id) });

export function cardMachines(app, { q, read, write }) {
  app.get('/api/card/machines', read(async () => {
    /* A machine is on this list while the sheet names nobody on one of its
       payments, or the office has written down who had it. */
    const rows = await q(`WITH p AS (SELECT p.terminal_id, p.txn_day, p.amount, p.fleet_id, p.emirates_id, p.id_label, ${HOLDER('p')} AS holder FROM card_payment p)
        SELECT p.terminal_id, count(*) FILTER (WHERE p.emirates_id IS NULL)::int AS unnamed, count(*) FILTER (WHERE p.emirates_id IS NULL AND p.holder IS NULL)::int AS open, coalesce(sum(p.amount) FILTER (WHERE p.emirates_id IS NULL AND p.holder IS NULL), 0)::float AS open_net,
             to_char(min(p.txn_day) FILTER (WHERE p.emirates_id IS NULL AND p.holder IS NULL), 'YYYY-MM-DD') AS first_day, to_char(max(p.txn_day) FILTER (WHERE p.emirates_id IS NULL AND p.holder IS NULL), 'YYYY-MM-DD') AS last_day, array_remove(array_agg(DISTINCT p.fleet_id), NULL) AS fleets, array_remove(array_agg(DISTINCT p.id_label) FILTER (WHERE p.emirates_id IS NULL AND p.holder IS NULL), NULL) AS labels
          FROM p GROUP BY 1 HAVING count(*) FILTER (WHERE p.emirates_id IS NULL) > 0 ORDER BY 3 DESC, 1`);
    const holds = (await q(holdsSql('true'))).map(holdOut); const by = new Map(); for (const h of holds) by.set(h.terminal_id, [...(by.get(h.terminal_id) || []), h]);
    /* Whom the sheet itself names on the same machine, newest first: the
       driver before and after a row without a name is most likely the one. */
    const sheet = await q(`SELECT p.terminal_id, m.person_id, d.full_name AS name, to_char(min(p.txn_day), 'YYYY-MM-DD') AS first_day, to_char(max(p.txn_day), 'YYYY-MM-DD') AS last_day FROM card_payment p JOIN card_id_person m ON m.emirates_id = p.emirates_id JOIN driver d ON d.id = m.person_id
        WHERE p.terminal_id = ANY($1::text[]) GROUP BY 1, 2, 3 ORDER BY max(p.txn_day) DESC`, [rows.map((r) => r.terminal_id)]);
    const seen = new Map(); for (const s of sheet) { const l = seen.get(s.terminal_id) || []; if (l.length < 4) seen.set(s.terminal_id, [...l, { person_id: Number(s.person_id), name: s.name, first_day: s.first_day, last_day: s.last_day }]); }
    const machines = rows.map((r) => ({ ...r, net: r2(r.open_net), open_net: undefined, holds: by.get(r.terminal_id) || [], sheet: seen.get(r.terminal_id) || [] }));
    for (const [t, l] of by) if (!machines.some((m) => m.terminal_id === t)) machines.push({ terminal_id: t, unnamed: 0, open: 0, net: 0, first_day: null, last_day: null, fleets: [], labels: [], holds: l, sheet: [] });
    return { today: dubaiToday(), machines, open: machines.reduce((a, m) => a + m.open, 0), net: r2(machines.reduce((a, m) => a + m.net, 0)), with_open: machines.filter((m) => m.open).length };
  }));

  app.post('/api/card/machine', write(async (tq, b, by) => {
    await tq(`SELECT pg_advisory_xact_lock(hashtext('card_machine'))`);
    const moved = async (terminal, from, to) => (await tq(`SELECT count(*) FILTER (WHERE emirates_id IS NULL)::int AS moves, count(*) FILTER (WHERE emirates_id IS NOT NULL)::int AS stays, coalesce(sum(amount) FILTER (WHERE emirates_id IS NULL), 0)::float AS net FROM card_payment WHERE terminal_id = $1 AND txn_day >= $2::date AND ($3::date IS NULL OR txn_day <= $3::date)`, [terminal, from, to]))[0];
    if (!blank(b.undo)) {
      const [h] = (await tq(holdsSql('h.id = $1::bigint'), [id(b.undo, 'That row')])).map(holdOut); if (!h) missing('That row was already taken back, or never was.');
      const n = await moved(h.terminal_id, h.from_day, h.to_day);
      await tq(`UPDATE card_machine_hold SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [h.id, by, reason(b.why, 'Say why it is taken back.')]);
      return { id: h.id, moves: n.moves, net: r2(n.net), sentence: `Machine ${h.terminal_id} is no longer written down as with ${h.name || 'that driver'} from ${h.from_day}. ${n.moves ? `${some(n.moves, 'card payment')} ${n.moves === 1 ? 'has' : 'have'} no driver again.` : 'No card payment changes.'}` };
    }
    const terminal = text(b.terminal_id, 'The machine number', 60); const [known] = await tq(`SELECT 1 AS x FROM card_payment WHERE terminal_id = $1 LIMIT 1`, [terminal]); if (!known) missing('No card payment was made on that machine.');
    const p = await personOf(tq, b.person_id); const today = dubaiToday(); const from = day(b.from_day, 'The first day'); if (from > today) no('The first day has not come yet.');
    const to = blank(b.to_day) ? null : day(b.to_day, 'The last day'); if (to && to < from) no('The last day is before the first.'); if (to && to > today) no('The last day has not come yet. Leave it empty if the driver still has the machine.');
    const over = (await tq(holdsSql(`h.terminal_id = $1 AND (h.to_day IS NULL OR h.to_day >= $2::date) AND ($3::date IS NULL OR h.from_day <= $3::date)`), [terminal, from, to])).map(holdOut);
    const checks = []; const running = over.filter((h) => h.to_day == null && h.from_day < from); const bad = over.find((h) => !running.includes(h));
    if (bad) clash(`Machine ${terminal} is already written down as with ${bad.name || 'another driver'} from ${bad.from_day}${bad.to_day ? ` to ${bad.to_day}` : ', and still is'}, by ${sayWho(bad.set_by)}. Take that back first, or choose other days.`);
    for (const h of running) {
      const end = daysBack(from, 1); await tq(`UPDATE card_machine_hold SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [h.id, by, `It ended on ${end}: the machine went to another driver.`]);
      await tq(`INSERT INTO card_machine_hold (terminal_id, person_id, from_day, to_day, note, set_by) VALUES ($1, $2, $3::date, $4::date, $5, $6)`, [terminal, h.person_id, h.from_day, end, h.note, by]);
      checks.push({ ok: true, text: `${h.name || 'The driver before'} had it until ${end}.` });
    }
    const n = await moved(terminal, from, to);
    const [row] = await tq(`INSERT INTO card_machine_hold (terminal_id, person_id, from_day, to_day, note, set_by) VALUES ($1, $2, $3::date, $4::date, $5, $6) RETURNING id`, [terminal, p.id, from, to, text(b.note, 'The note', 200), by]);
    checks.push({ ok: n.moves > 0, text: n.moves ? `${some(n.moves, 'card payment')} with no name in the sheet ${n.moves === 1 ? 'goes' : 'go'} to ${p.name}.` : 'No card payment of these days is without a name, so nothing changes hands now.' });
    if (n.stays) checks.push({ ok: true, text: `${some(n.stays, 'payment')} of these days ${n.stays === 1 ? 'names its driver in the sheet and stays' : 'name their driver in the sheet and stay'} with that driver.` });
    return { id: Number(row.id), moves: n.moves, stays: n.stays, net: r2(n.net), checks, sentence: `Machine ${terminal} was with ${p.name} ${to ? `from ${from} to ${to}` : `from ${from}, and still is`}. The cash this driver holds falls by the card payments that paid cash fares.` };
  }));
}
