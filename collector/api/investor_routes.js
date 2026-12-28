/* AN INVESTOR'S MONTHLY FEE — read it, enter it, correct it.
   ─────────────────────────────────────────────────────────────────────────
   api/investor.js says what the fee is for; sql/schema_v151.sql is the table.
   On the Driver category page. Nothing is overwritten: a wrong entry is
   replaced by a new one that names it, or marked a mistake, and both stay.

   WHO SETS IT (RUN, findings M14 and Mb3; sql/schema_v190.sql). It was set by
   whoever sets a driver's category. So Finance, who reads the amount and books
   the income, was refused; and Operations and HR, who are not shown it, changed
   3,600 to 3,700 on a practice copy without seeing either. It is money: Finance
   enters it (cost.record), another person approves it (cost.approve), and whoever
   is not shown cash can do neither. It counts from the approval. Until then the
   amount before it stays in force. What was entered before this rule stands.

   A CLOSED MONTH KEEPS ITS INCOME. The fee is a line above Gross Profit, so a
   change that would move a closed month is refused: it starts later, or the
   month is reopened. */
import { payForms, audit, no, missing, clash, reason, id, aed } from './pay_form.js';
import { validateFee, standingFees, investorDays, feesDue } from './investor.js';
import { closedMonths, holdOpen, monthEnd, monthName } from './period_lock.js';
import { dubaiToday } from '../src/card_notes.js';
import { refuseOwn } from './access/actor.js';

/* Signed in, with the right, and shown the amount. The gate asks the first two
   from the manifest; asked here as well, because an amount changed by somebody
   who is not shown it was the finding. */
const moneyHand = (cap, says) => (req, res, next) => {
  const fm = req.fm;
  if (fm?.kind !== 'user') return res.status(401).json({ error: 'signin', detail: 'Sign in to set what an investor pays: it is kept with the name of who entered it and who approved it.' });
  if (!(fm.access?.caps || []).includes(cap)) return res.status(403).json({ error: 'not_allowed', detail: says });
  if (fm.levels?.CASH !== 'F') return res.status(403).json({ error: 'withheld', class: 'CASH', detail: 'This amount is not shown to your role, so you cannot change it.' });
  return next();
};
/* What counts today, and what waits for a second person (FEE_COUNTS, in rows). */
const counts = (f) => (!f.needs_second || f.approved_by != null) && f.refused_by == null;
const waits = (f) => f.needs_second && f.approved_by == null && f.refused_by == null;

export function investorRoutes(app, { q, wrap, tx }) {
  const read = (person = null, q1 = q) => q1(`SELECT f.id, f.person_id::text AS person_id, d.full_name AS name, f.monthly_aed::float AS monthly_aed,
        to_char(f.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(f.ends_on, 'YYYY-MM-DD') AS ends_on, f.replaces_id, f.note, f.set_by, f.set_at, f.needs_second, f.approved_by, to_char(f.approved_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS approved_on, f.refused_by, f.refused_why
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
    const stands = new Set(standingFees(fees.filter(counts)).map((f) => String(f.id)));
    const by = new Map(changes.map((c) => [c.person_id, { person_id: Number(c.person_id), name: c.name, is_investor: on(c.person_id, today), monthly_aed: null, has_fee: false, fees: [] }]));
    for (const f of fees) {
      const p = by.get(f.person_id) || { person_id: Number(f.person_id), name: f.name, is_investor: false, monthly_aed: null, has_fee: false, fees: [] };
      by.set(f.person_id, p);
      const st = stands.has(String(f.id));
      if (st && f.starts_on <= today && (f.ends_on == null || f.ends_on >= today)) { p.monthly_aed = Number(f.monthly_aed); p.has_fee = true; }
      const next = fees.find((x) => counts(x) && x.replaces_id != null && String(x.replaces_id) === String(f.id));
      /* `mistake` and `has_fee` say it without the amount: a role that is not
         shown amounts read an emptied one as "marks a mistake". */
      p.fees.push({ id: Number(f.id), mistake: f.monthly_aed == null, monthly_aed: f.monthly_aed == null ? null : Number(f.monthly_aed), starts_on: f.starts_on, ends_on: f.ends_on,
        stands: st, replaces_id: f.replaces_id == null ? null : Number(f.replaces_id), replaced_by: next ? Number(next.id) : null, note: f.note, set_by: f.set_by, waits: waits(f), approved_by: f.approved_by, approved_on: f.approved_on, refused_by: f.refused_by, refused_why: f.refused_why,
        set_at: new Date(f.set_at).toISOString() });
    }
    res.json({ today, people: [...by.values()].sort((a, b) => Number(b.is_investor) - Number(a.is_investor) || String(a.name).localeCompare(String(b.name))) });
  }));

  /* Every rule about one entry, asked when it is entered and again when it is
     approved: the category, another fee and the month may have moved since. */
  const holds = async (tq, f, fees) => {
    const kept = fees.filter((x) => counts(x) && Number(x.id) !== Number(f.id)); const changes = await timeline(f.person_id, tq); const days = investorDays(changes);
    if (f.replaces_id) {
      const old = fees.find((x) => Number(x.id) === Number(f.replaces_id));
      if (!old) no(`Entry ${f.replaces_id} is not one of their fees.`);
      if (kept.some((x) => Number(x.replaces_id) === Number(f.replaces_id))) no(`Entry ${f.replaces_id} is already corrected. Correct the newer entry.`);
      if (old.monthly_aed == null) no(`Entry ${f.replaces_id} only marks a mistake: there is nothing in it to correct.`);
      if (!counts(old)) no(`Entry ${f.replaces_id} never counted, so there is nothing to correct in it.`);
      if (f.monthly_aed == null) f.starts_on = old.starts_on;
    }
    if (f.monthly_aed != null) {
      if (!days.on(f.person_id, f.starts_on)) no(`Their category is not Investor on ${f.starts_on}. Set the category from that day first.`);
      const other = standingFees(kept).find((x) => Number(x.id) !== Number(f.replaces_id)
        && (f.ends_on == null || x.starts_on <= f.ends_on) && (x.ends_on == null || x.ends_on >= f.starts_on));
      if (other) no(`They already have a fee for some of those days (entry ${other.id}, from ${other.starts_on} ${other.ends_on ? `to ${other.ends_on}` : 'with no last day'}). Correct that entry, or give it a last day, first.`);
    }
    await holdOpen(tq); const after = [...kept, { ...f, id: f.id ?? 1e15 }];
    for (const c of await closedMonths(tq)) {
      const due = (list) => feesDue(days, list, c.month, monthEnd(c.month)).value ?? 0;
      if (Math.abs(due(kept) - due(after)) >= 0.005) clash(`${monthName(c.month)} is closed, and this would change its income by ${aed(Math.abs(due(after) - due(kept)))}. Start it in an open month, or reopen that month on Month close first.`);
    }
  };
  const { write } = payForms({ q, wrap, tx, unique: { investor_fee_replaces_live_uq: 'That entry is already corrected. Correct the newer entry.' } });
  /* ONE FEE AT A TIME FOR ONE PERSON. The checks read what is there and the
     insert follows; without a lock two people saving together (or one double
     click) both read "no fee yet". The review of 2026-12-25 sent four first
     fees at once and three stood, and four corrections of one entry gave one of
     the four a database error instead of a sentence. The lock is held to the end
     of the transaction, so the second reads the first. */
  const lock = (tq, person) => tq(`SELECT pg_advisory_xact_lock(hashtext('investor_fee'), $1::int)`, [Number(person) % 2147483647]);
  const span = (f) => `from ${f.starts_on}${f.ends_on ? ` to ${f.ends_on}` : ''}`;

  app.post('/api/driver-category/investor-fees', moneyHand('cost.record', 'Finance enters what an investor pays.'), write(async (tq, b, by, { ip }) => {
    const v = validateFee(b); if (v.error) no(v.error); const f = v.row;
    await lock(tq, f.person_id);
    const [person] = await tq(`SELECT full_name FROM driver WHERE id = $1`, [f.person_id]); if (!person) missing(`There is no person record ${f.person_id}.`);
    const fees = await read(f.person_id, tq); const open = fees.find(waits);
    if (open) clash(`Entry ${open.id} of ${person.full_name} waits for a second person. Approve it or turn it down first.`);
    await holds(tq, f, fees);
    const [made] = await tq(`INSERT INTO investor_fee (person_id, monthly_aed, starts_on, ends_on, replaces_id, note, set_by, needs_second)
       VALUES ($1, $2, $3::date, $4::date, $5, $6, $7, true) RETURNING id`, [f.person_id, f.monthly_aed, f.starts_on, f.ends_on, f.replaces_id, f.note, by]);
    await audit(tq, { by, ip, action: 'investor_fee', person: f.person_id, why: f.note, payload: { id: Number(made.id), ...f } });
    return { id: Number(made.id), person_id: f.person_id, name: person.full_name, fee: { ...f, set_by: by }, needs_second: true,
      sentence: `${f.monthly_aed == null ? `Entry ${f.replaces_id} of ${person.full_name} is a mistake and stops counting` : `${person.full_name} pays ${aed(f.monthly_aed)} a month ${span(f)}`}, once a second person approves it.${f.replaces_id ? ' Until then the entry before it stays in force.' : ''}` };
  }));

  /* The second person: approved, it counts; turned down, it never did. */
  app.post('/api/driver-category/investor-fees/answer', moneyHand('cost.approve', 'A second person who approves costs answers this.'), write(async (tq, b, by, { ip }) => {
    const [at] = await tq(`SELECT person_id::int AS person_id FROM investor_fee WHERE id = $1::bigint`, [id(b.id, 'That entry')]); if (!at) missing('There is no such entry.');
    await lock(tq, at.person_id); const fees = await read(at.person_id, tq); const f = fees.find((x) => String(x.id) === String(b.id));
    if (!waits(f)) clash(`Entry ${f.id} was already answered.`);
    const yes = b.answer === 'approve'; if (!yes && b.answer !== 'refuse') no('Say if it is approved or turned down.');
    if (yes) refuseOwn(clash, by, f.set_by, 'You entered this amount, so another person must approve it.');
    const why = yes ? null : reason(b.why, 'Say why it is turned down.');
    if (yes) { await holds(tq, { ...f, person_id: at.person_id }, fees); await tq(`UPDATE investor_fee SET approved_by = $2, approved_at = now() WHERE id = $1`, [f.id, by]); }
    else await tq(`UPDATE investor_fee SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [f.id, by, why]);
    await audit(tq, { by, ip, action: 'investor_fee', person: at.person_id, why, payload: { id: Number(f.id), answer: yes ? 'approved' : 'refused' } });
    return { id: Number(f.id), person_id: at.person_id, name: f.name, sentence: yes ? (f.monthly_aed == null ? `Entry ${f.replaces_id} of ${f.name} counts no more.` : `${f.name} pays ${aed(f.monthly_aed)} a month ${span(f)}. It counts from now on.`) : `Turned down. Nothing changes for ${f.name}.` };
  }));
}
