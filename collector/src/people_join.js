/* A DRIVER WHO WAS HERE BEFORE HIS FIRST ACCOUNT, AND AN ACCOUNT THAT WAS NOT
   HIS.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; sql/schema_v181.sql. The person spine
   (src/persons.js) mints a person for every account it meets. HR can now write a
   driver down on the day he is hired, so the account that comes a week later
   must find that record, or the driver is here twice: once with a contract and
   once with trips.

   What joins them is what already joins two accounts, and nothing weaker:
     · the platform's own id for him, typed by a person or filed for him in the
       HR export (the row with the mobile HR set for him);
     · the mobile. A number held by three or more accounts names an office or a
       shared handset, not a person, and is refused at the same place the rule
       for two accounts refuses it (src/identity_link.js, src/persons.js).
   A DRIVER WHO LEFT CLAIMS NO NUMBER. HR keeps his mobile, because the last pay
   still has to be talked about, but a number is given to somebody else: from
   the day after his last working day an account that comes with it is not his
   (review, 2026-12-28: it was joined to his record, with its trips and its cash).

   A name joins nobody. Two records that both claim one account are left alone:
   the spine makes a third and Same person asks.

   Only an account NOBODY has placed yet is joined this way. One that is already
   on a person's record is never moved by a sweep: that is "Join these records",
   which says what money moves. */
import { dubaiIso } from './util.js';

const tailOf = (c) => `right(regexp_replace(${c}, '[^0-9]', '', 'g'), 9)`;

/** { personFor(accounts) } over [{ platform, ext_id }]: the one person HR's
    records claim these accounts for, or null. */
export async function handClaims(q, { today = dubaiIso() } = {}) {
  const none = { personFor: () => null, size: 0 };
  const phones = await q(`SELECT f.person_id::text AS p, right(f.phone, 9) AS tail FROM driver_phone f
      LEFT JOIN LATERAL (SELECT c.category, c.last_working_day FROM driver_category_change c WHERE c.person_id = f.person_id AND c.effective_from <= $1::date ORDER BY c.effective_from DESC, c.set_at DESC, c.id DESC LIMIT 1) n ON true
     WHERE f.ended_at IS NULL AND NOT coalesce(n.category = 'cancelled' AND coalesce(n.last_working_day, '-infinity'::date) < $1::date, false)`, [today]);
  const expected = await q(`SELECT person_id::text AS p, platform, lower(external_id) AS ext FROM driver_expected_account`);
  if (!phones.length && !expected.length) return none;
  const byTail = new Map(phones.map((r) => [r.tail, r.p]));
  const byId = new Map(expected.map((r) => [`${r.platform}:${r.ext}`, r.p]));
  if (phones.length) {
    const hr = await q(`SELECT ${tailOf('phone')} AS tail, uber_id, bolt_id, yango_id FROM hr_roster_row
        WHERE upload_id = (SELECT id FROM hr_roster_upload ORDER BY export_date DESC, id DESC LIMIT 1) AND ${tailOf('phone')} = ANY($1::text[])`, [[...byTail.keys()]]);
    const seen = new Map(); for (const r of hr) seen.set(r.tail, (seen.get(r.tail) || 0) + 1);
    /* Two employees with one number: HR's own list does not say whose it is. */
    for (const r of hr) if (seen.get(r.tail) === 1) for (const [platform, v] of [['uber', r.uber_id], ['bolt', r.bolt_id], ['yango', r.yango_id]]) if (v) { const k = `${platform}:${String(v).toLowerCase()}`; if (!byId.has(k)) byId.set(k, byTail.get(r.tail)); }
  }
  const held = new Map();
  if (byTail.size) {
    for (const r of await q(`SELECT driver_ext_id AS ext, ${tailOf('phone')} AS tail FROM driver_compliance WHERE ${tailOf('phone')} = ANY($1::text[]) GROUP BY 1, 2`, [[...byTail.keys()]])) held.set(r.tail, [...(held.get(r.tail) || []), r.ext]);
  }
  const byPhone = new Map();
  for (const [tail, exts] of held) if (exts.length <= 2) for (const e of exts) byPhone.set(e, byTail.get(tail));
  return { size: byId.size + byPhone.size,
    personFor(accounts) {
      const list = accounts.filter(Boolean); const one = (xs) => { const s = [...new Set(xs.filter(Boolean))]; return s.length === 1 ? Number(s[0]) : s.length ? 0 : null; };
      const id = one(list.map((a) => byId.get(`${a.platform}:${String(a.ext_id).toLowerCase()}`)));
      return (id ?? one(list.map((a) => byPhone.get(a.ext_id)))) || null;
    } };
}

/** Every account taken off a person with a second person agreeing:
    [{ external_id, from, to, stayed: [ext_id] }]. */
export async function splitsMade(q) {
  return (await q(`SELECT external_id, from_person::text AS from_person, to_person::text AS to_person, stayed FROM driver_account_split WHERE approved_by IS NOT NULL`))
    .map((r) => ({ external_id: r.external_id, from: Number(r.from_person), to: Number(r.to_person), stayed: r.stayed || [] }));
}
/** True when these accounts sit on two of these persons because somebody took
    one of them off the other. */
export const keptApart = (splits, accounts, persons) => splits.some((s) => s.from !== s.to && accounts.includes(s.external_id) && persons.includes(s.from) && persons.includes(s.to));
