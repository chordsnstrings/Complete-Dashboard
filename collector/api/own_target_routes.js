/* A TARGET FOR ONE DRIVER: read it, set it, take it back (api/own_target.js).
     GET  /api/target/driver?person=ID     what is asked of this driver this month,
                                           and every target set for them
     POST /api/target/driver               { person_id, from_month, amount|null, why }
     POST /api/target/driver/undo          { id, why }
   WHO. The people who keep the watch lists of Below target (watchlist.edit: the
   Owner and Operations managers). It is a measure, not pay: nothing a driver is
   paid reads it, so one person sets it.
   A TARGET STARTS NO EARLIER THAN LAST MONTH: an older month was judged on the
   target that stood then. An empty amount hands the driver back to the target
   the app works out. Nothing is edited: a wrong one is taken back with a reason.
   The month's figure is the Month target page's own (monthView), read for the
   one driver, so the two pages cannot say two sums. */
import { payForms, personOf, audit, no, missing, clash, reason, id, blank, money, aed } from './pay_form.js';
import { dubaiIso } from '../src/util.js';
import { monthName } from './period_lock.js';
import { monthView } from './target_month.js';

const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;

export function ownTargetRoutes(app, { q, wrap, tx }) {
  const { read, write } = payForms({ q, wrap, tx, unique: { driver_target_uq: 'A target from that month is already set for this driver. Take it back first.' } });
  const listOf = (tq, person) => tq(`SELECT id::int AS id, ${D('from_month')} AS from_month, amount::float AS amount, why, set_by AS by, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on,
      undone_by, undone_why, (SELECT max(o.from_month) FROM driver_target o WHERE o.person_id = t.person_id AND o.undone_at IS NULL AND o.from_month <= $2::date) = t.from_month AND undone_at IS NULL AS now
      FROM driver_target t WHERE person_id = $1::bigint ORDER BY from_month DESC, id DESC LIMIT 40`, [person, `${dubaiIso().slice(0, 7)}-01`]);

  app.get('/api/target/driver', read(async (req) => {
    const p = await personOf(q, req.query.person); const today = dubaiIso();
    const [list, v, accounts] = await Promise.all([listOf(q, p.id), monthView(q, { today }), q(`SELECT external_id AS id FROM driver_platform_id WHERE driver_id = $1::bigint AND detached_at IS NULL`, [p.id])]);
    const mine = new Set(accounts.map((a) => a.id)); const rows = v.drivers.rows.filter((r) => mine.has(r.driver_ext_id)); const r = rows.sort((a, b) => b.days_active - a.days_active)[0] || null;
    const now = list.find((x) => x.now); const { why } = v.drivers;
    return { person_id: p.id, name: p.name, today, month: `${v.month}-01`, month_name: v.month_name, now: now?.amount != null ? now : null, list,
      so_far: r && r.gross_target != null ? { target: r.gross_target, gross: r.gross, pct: r.gross_pct, days: r.days_active, through: v.drivers.through, own: !!r.own_target } : null,
      why_not: r && r.gross_target != null ? null : why || v.drivers.money_why || `No day of ${v.month_name} counts for this driver yet: a day counts when it has settled and the driver was active on it.` };
  }));

  app.post('/api/target/driver', write(async (tq, b, by, { ip }) => {
    const p = await personOf(tq, b.person_id); const m = String(b.from_month || '').slice(0, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) no('Choose the month it starts in.');
    const from = `${m}-01`; const now = `${dubaiIso().slice(0, 7)}-01`; const [{ first }] = await tq(`SELECT ${D(`$1::date - interval '1 month'`)} AS first`, [now]);
    if (from < first) no(`A target starts in ${monthName(first)} at the earliest. The months before it were judged on the target that stood then.`);
    const amount = blank(b.amount) ? null : money(b.amount, 'What the driver is asked for in a month'); const why = reason(b.why, 'Say why this driver has a target of their own.');
    const stands = (await listOf(tq, p.id)).filter((x) => !x.undone_by && x.from_month <= from); if (amount == null && !(stands[0]?.amount > 0)) clash(`${p.name} has no target of their own in ${monthName(from)}, so the app's is asked already.`);
    if (stands[0] && stands[0].from_month !== from && stands[0].amount === amount) clash(`${p.name} is already asked ${aed(amount)} a month.`);
    await tq(`INSERT INTO driver_target (person_id, from_month, amount, why, set_by) VALUES ($1, $2::date, $3, $4, $5)`, [p.id, from, amount, why, by]);
    await audit(tq, { by, ip, action: 'driver_target', person: p.id, why, payload: { from, amount } });
    return { person_id: p.id, sentence: amount == null ? `From ${monthName(from)} ${p.name} is asked what the app works out, like every other driver.`
      : `From ${monthName(from)} ${p.name} is asked ${aed(amount)} of Gross Revenue a month, in place of the target the app works out. Nobody else's target changes.` };
  }));

  app.post('/api/target/driver/undo', write(async (tq, b, by, { ip }) => {
    const why = reason(b.why, 'Say why it is taken back.');
    const [x] = await tq(`SELECT t.id, t.person_id, ${D('t.from_month')} AS from, t.undone_by, d.full_name AS name FROM driver_target t JOIN driver d ON d.id = t.person_id WHERE t.id = $1::bigint FOR UPDATE OF t`, [id(b.id, 'That target')]);
    if (!x) missing('That target is not on our records.'); if (x.undone_by) clash('It was already taken back.');
    await tq(`UPDATE driver_target SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [x.id, by, why]);
    await audit(tq, { by, ip, action: 'driver_target', person: x.person_id, why, payload: { undone: Number(x.id) } });
    const left = (await listOf(tq, x.person_id)).find((y) => y.now);
    return { sentence: `The target from ${monthName(x.from)} is taken back. ${left?.amount != null ? `${x.name} is asked ${aed(left.amount)} a month again.` : `${x.name} is asked what the app works out.`}` };
  }));
}
