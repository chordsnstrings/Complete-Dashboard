/* BLOCK UBER CASH TRIPS: /api/cash-stop (api/public/cashstop.js is the page,
   api/cash_stop.js the four lists, sql/schema_v196.sql the table).
   ─────────────────────────────────────────────────────────────────────────
   CASHSTOP, 2026-12-29. A person blocks the driver's cash trips in Uber's portal
   and presses it here; nothing is ever sent to Uber from the app.

   WHO MAY WRITE. The complaints page's door, and no new right: finding.own
   (Operations, Safety, Management), drivers.categorise (Operations, HR) or export
   (the Dispatcher). Operations sees no driver's cash (class CASH), so `held`, the
   last hand-in and the amounts of a block stay out of their answer; that a driver
   is above the limit is what they are asked to act on, and is said.

   PRESSED FOR A DRIVER WHO IS UNDER THE LIMIT BY NOW is taken all the same: the
   block is on in Uber, and dropping it here would leave it on with nobody asked to
   take it off. The answer says so, and the driver goes to "allow again". */
import { payForms, no, missing, clash, reason, id as anId } from './pay_form.js';
import { cashStops, heldNow, limitOf } from './cash_stop.js';
import { dubaiIso } from '../src/util.js';

const at = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI')`;
const MANY = 200;
const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const names = (l) => (l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more` : l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);

export function cashStopRoutes(app, { q, wrap, tx }) {
  const { read, write } = payForms({ q, wrap, tx, unique: { cash_stop_open_one: 'Somebody else said just now that Uber cash is blocked for this driver.' } });

  app.get('/api/cash-stop', read(async () => {
    const today = dubaiIso();
    const [d, lately] = await Promise.all([cashStops(q, { today }),
      q(`SELECT s.id::int AS id, s.person_id::int AS person_id, d.full_name AS name, s.fleet_id, s.blocked_by, ${at('s.blocked_at')} AS blocked_at, s.allowed_by, ${at('s.allowed_at')} AS allowed_at, s.undone_by, ${at('s.undone_at')} AS undone_at, s.undone_why
          FROM cash_stop s LEFT JOIN driver d ON d.id = s.person_id WHERE coalesce(s.allowed_at, s.undone_at) > now() - interval '30 days' ORDER BY coalesce(s.allowed_at, s.undone_at) DESC LIMIT 200`)]);
    return { ...d, lately };
  }));

  /* One driver or many: { what: blocked | looked | allowed, person_ids: [] }. */
  app.post('/api/cash-stop', write(async (tq, b, by, { fleet }) => {
    const what = String(b.what || ''); if (!['blocked', 'looked', 'allowed'].includes(what)) no('Say what was done in Uber.');
    const ids = [...new Set((Array.isArray(b.person_ids) ? b.person_ids : []).map((v) => Number(anId(v, 'That driver'))))].sort((x, y) => x - y);
    if (!ids.length) no('Tick at least one driver.'); if (ids.length > MANY) no(`At most ${MANY} drivers at once.`);
    const now = what === 'blocked' ? await heldNow(tq, dubaiIso()) : null; /* read before anybody is held up */
    /* Held one after the other: two people pressing the same driver meet here. */
    const people = await tq(`SELECT id::int AS id, full_name AS name FROM driver WHERE id = ANY($1::bigint[]) ORDER BY id FOR NO KEY UPDATE`, [ids]);
    if (people.length !== ids.length) missing('One of these drivers is not on our records. Open the page again.');
    const open = new Map((await tq(`SELECT id, person_id::int AS person_id, fleet_id, blocked_by, ${at('blocked_at')} AS on FROM cash_stop WHERE person_id = ANY($1::bigint[]) AND allowed_at IS NULL AND undone_at IS NULL FOR UPDATE`, [ids])).map((s) => [s.person_id, s]));
    const nameOf = (id) => people.find((p) => p.id === id)?.name || `driver ${id}`;
    if (what === 'blocked') {
      const todo = ids.filter((id) => !open.has(id)); const limit = limitOf();
      if (!todo.length) { const s = open.get(ids[0]); clash(ids.length === 1 ? `${nameOf(ids[0])} is blocked already, by ${s.blocked_by} on ${s.on}.` : 'All of them are blocked already.'); }
      if (fleet && todo.some((id) => now.get(id)?.fleet_id !== fleet)) no('One of these drivers is not on the list of your fleet.');
      for (const id of todo) await tq(`INSERT INTO cash_stop (person_id, fleet_id, limit_aed, held_aed, blocked_by) VALUES ($1, $2, $3, $4, $5)`, [id, now.get(id)?.fleet_id || null, limit, Math.max(0, now.get(id)?.held || 0), by]);
      const under = todo.filter((id) => (now.get(id)?.held || 0) <= limit).map(nameOf); const had = ids.length - todo.length;
      return { done: todo.length, sentence: `Uber cash is marked as blocked for ${todo.length === 1 ? nameOf(todo[0]) : n(todo.length, 'driver')}.${had ? ` ${n(had, 'was', 'were')} marked already.` : ''}${under.length ? ` ${names(under)} ${under.length === 1 ? 'is' : 'are'} at the limit or under it by now: allow cash again in Uber.` : ''}` };
    }
    const none = ids.filter((id) => !open.has(id)); if (none.length) clash(`Uber cash is not marked as blocked for ${names(none.map(nameOf))}. Open the page again.`);
    if (fleet && [...open.values()].some((s) => s.fleet_id && s.fleet_id !== fleet)) no('One of these drivers belongs to the other fleet.');
    const rows = [...open.values()].map((s) => s.id);
    await tq(what === 'looked' ? `UPDATE cash_stop SET checked_by = $2, checked_at = now() WHERE id = ANY($1::bigint[])` : `UPDATE cash_stop SET allowed_by = $2, allowed_at = now() WHERE id = ANY($1::bigint[])`, [rows, by]);
    const who = ids.length === 1 ? nameOf(ids[0]) : n(ids.length, 'driver');
    return { done: ids.length, sentence: what === 'looked' ? `The block is on in Uber for ${who}. If another cash trip is booked more than half an hour from now, it is shown here.` : `Uber cash is marked as allowed again for ${who}. A driver who is still above the limit is on the list to block.` };
  }));

  /* Pressed by mistake: the row stays, with who took it back and why. */
  app.post('/api/cash-stop/undo', write(async (tq, b, by, { fleet }) => {
    const id = anId(b.id, 'That block'); const why = reason(b.why);
    const [s] = await tq(`SELECT s.*, d.full_name AS name FROM cash_stop s LEFT JOIN driver d ON d.id = s.person_id WHERE s.id = $1::bigint FOR UPDATE OF s`, [id]);
    if (!s || (fleet && s.fleet_id && s.fleet_id !== fleet)) missing('There is no such block.');
    if (s.allowed_at || s.undone_at) clash('That block is over already.');
    await tq(`UPDATE cash_stop SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1::bigint`, [id, by, why]);
    return { sentence: `The mark on ${s.name || 'this driver'} is taken back: Uber cash is not blocked for them.` };
  }));
}
