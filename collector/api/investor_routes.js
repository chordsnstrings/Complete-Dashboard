/* AN INVESTOR'S MONTHLY FEE — read it, enter it, correct it.
   ─────────────────────────────────────────────────────────────────────────
   api/investor.js says what the fee is for; sql/schema_v151.sql is the table.
   Set by whoever may set a driver's category (categoriserOf: signed in, with
   that right), on the Driver category page. Nothing is overwritten: a wrong
   entry is replaced by a new one that names it, or marked a mistake, and both
   stay on the page. */
import { categoriserOf } from './driver_category_routes.js';
import { validateFee, standingFees, investorDays } from './investor.js';
import { dubaiToday } from '../src/card_notes.js';

export function investorRoutes(app, { q, wrap, tx }) {
  const read = (person = null, q1 = q) => q1(`SELECT f.id, f.person_id::text AS person_id, d.full_name AS name, f.monthly_aed::float AS monthly_aed,
        to_char(f.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(f.ends_on, 'YYYY-MM-DD') AS ends_on, f.replaces_id, f.note, f.set_by, f.set_at
      FROM investor_fee f JOIN driver d ON d.id = f.person_id
     WHERE $1::bigint IS NULL OR f.person_id = $1 ORDER BY f.set_at DESC, f.id DESC`, [person]);
  const timeline = (person = null, q1 = q) => q1(`SELECT c.id, c.person_id::text AS person_id, d.full_name AS name, c.category,
        to_char(c.effective_from, 'YYYY-MM-DD') AS effective_from, c.set_at
      FROM driver_category_change c JOIN driver d ON d.id = c.person_id
     WHERE c.person_id IN (SELECT person_id FROM driver_category_change WHERE category = 'investor')
       AND ($1::bigint IS NULL OR c.person_id = $1)`, [person]);

  /* GET /api/driver-category/investor-fees — everybody who was ever an
     Investor, with every fee ever entered for them. */
  app.get('/api/driver-category/investor-fees', wrap(async (req, res) => {
    const today = dubaiToday();
    const [changes, fees] = await Promise.all([timeline(), read()]);
    const on = investorDays(changes).on;
    const stands = new Set(standingFees(fees).map((f) => String(f.id)));
    const by = new Map(changes.map((c) => [c.person_id, { person_id: Number(c.person_id), name: c.name, is_investor: on(c.person_id, today), monthly_aed: null, fees: [] }]));
    for (const f of fees) {
      const p = by.get(f.person_id) || { person_id: Number(f.person_id), name: f.name, is_investor: false, monthly_aed: null, fees: [] };
      by.set(f.person_id, p);
      const st = stands.has(String(f.id));
      if (st && f.starts_on <= today && (f.ends_on == null || f.ends_on >= today)) p.monthly_aed = Number(f.monthly_aed);
      const next = fees.find((x) => x.replaces_id != null && String(x.replaces_id) === String(f.id));
      p.fees.push({ id: Number(f.id), monthly_aed: f.monthly_aed == null ? null : Number(f.monthly_aed), starts_on: f.starts_on, ends_on: f.ends_on,
        stands: st, replaces_id: f.replaces_id == null ? null : Number(f.replaces_id), replaced_by: next ? Number(next.id) : null, note: f.note, set_by: f.set_by,
        set_at: new Date(f.set_at).toISOString() });
    }
    res.json({ today, people: [...by.values()].sort((a, b) => Number(b.is_investor) - Number(a.is_investor) || String(a.name).localeCompare(String(b.name))) });
  }));

  app.post('/api/driver-category/investor-fees', wrap(async (req, res) => {
    const who = categoriserOf(req);
    if (who.status) return res.status(who.status).json({ error: who.error, detail: who.detail });
    const v = validateFee(req.body);
    const no = (detail, status = 400) => res.status(status).json({ error: 'invalid', detail });
    if (v.error) return no(v.error);
    const f = v.row;
    const [person] = await q(`SELECT full_name FROM driver WHERE id = $1`, [f.person_id]);
    if (!person) return no(`There is no person record ${f.person_id}.`, 404);
    /* ONE FEE AT A TIME FOR ONE PERSON. The checks below read what is there and
       the insert follows; without a lock two people saving together (or one
       double click) both read "no fee yet". The review of 2026-12-25 sent four
       first fees at once and three stood, and four corrections of one entry
       gave one of the four a database error instead of a sentence. The lock is
       held to the end of the transaction, so the second reads the first. */
    const out = await tx(async (tq) => {
      await tq(`SELECT pg_advisory_xact_lock(hashtext('investor_fee'), $1::int)`, [f.person_id % 2147483647]);
      const changes = await timeline(f.person_id, tq), fees = await read(f.person_id, tq);
      if (f.replaces_id) {
        const old = fees.find((x) => Number(x.id) === f.replaces_id);
        if (!old) return { no: `Entry ${f.replaces_id} is not one of their fees.` };
        if (fees.some((x) => Number(x.replaces_id) === f.replaces_id)) return { no: `Entry ${f.replaces_id} is already corrected. Correct the newer entry.` };
        if (old.monthly_aed == null) return { no: `Entry ${f.replaces_id} only marks a mistake: there is nothing in it to correct.` };
        if (f.monthly_aed == null) f.starts_on = old.starts_on;
      }
      if (f.monthly_aed != null) {
        if (!investorDays(changes).on(f.person_id, f.starts_on)) return { no: `Their category is not Investor on ${f.starts_on}. Set the category from that day first.` };
        const clash = standingFees(fees).find((x) => Number(x.id) !== f.replaces_id
          && (f.ends_on == null || x.starts_on <= f.ends_on) && (x.ends_on == null || x.ends_on >= f.starts_on));
        if (clash) return { no: `They already have a fee for some of those days (entry ${clash.id}, from ${clash.starts_on} ${clash.ends_on ? `to ${clash.ends_on}` : 'with no last day'}). Correct that entry, or give it a last day, first.` };
      }
      const [made] = await tq(`INSERT INTO investor_fee (person_id, monthly_aed, starts_on, ends_on, replaces_id, note, set_by)
         VALUES ($1, $2, $3::date, $4::date, $5, $6, $7) RETURNING id`, [f.person_id, f.monthly_aed, f.starts_on, f.ends_on, f.replaces_id, f.note, who.by || 'signed in']);
      return { row: made };
    });
    if (out.no) return no(out.no);
    const row = out.row;
    res.json({ ok: true, id: Number(row.id), person_id: f.person_id, name: person.full_name, fee: { ...f, set_by: who.by } });
  }));
}
