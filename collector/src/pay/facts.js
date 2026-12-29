/* WHAT THE PAY RULES ARE APPLIED TO: every driver's facts for one month.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.5 and 5.12. The estimate the collector writes,
   the pay run and Profit per driver read these, so no figure of anybody's pay
   starts from a second reading. In fils (src/pay/engine.js).

   WHERE EACH PART COMES FROM, one source each:
     Net Revenue, tips, toll refunds   api/net_split.js for exactly this month:
                    the parts of the one fleet figure. Added over the drivers
                    and the "not placed" line they are that figure to the fils
                    (test/pay_facts.test.mjs), so the bases are parts of it too
     recovered trips    api/unbooked_sql.js recoveredByPerson, in the month the
                    money arrived; the rule `share_found` says whether a driver
                    earns his share on it
     charging       PowerDrive's sessions, through the wallets matched to him
                    (confirmed or automatic), by the Dubai day they began: the
                    Charging page's own rule. A charge is of the person whose
                    wallet was used, not of the car
     tolls          api/salik_sql.js, once a statement covers the whole month;
                    a refund that was over is kept through every month since,
                    also one he was not in a run for
     deductions     the standing lines of his account (never one that was
                    corrected), less what earlier runs took of them
     from his pay   money for an unauthorized trip that a person recorded as
                    "From his pay, with his agreement". It counts as received
                    from that day, so a run has to take it: until 2026-12-25
                    none did, and the company booked money it never kept
     not filed      the days he drove for Uber whose statement is not in, and
                    his trips Uber has priced and not yet filed its commission
                    for. His tips and the tax on the commission come from that
                    statement and from nowhere else: without this a finished
                    month with one day missing was "final" and could be paid,
                    AED 37.50 short on a made-up driver (2026-12-25). A day
                    Uber answered with nothing (payout_ask) is not waited for.
                    Production held every day of 1 October to 24 December
     given back     what an earlier run took for a line that was corrected or
                    waived after, less what a run already gave back (backOf)
     advances       his advance book, and what he agreed to pay back a month
     leave          the dated leave record, split into days with and without pay
                    (src/pay/service.js), with his basic wage and his average day
     category       the row in force on the last day of the month so far; for a
                    man who left in it, the one before he was cancelled

   A PERSON is a record of the person spine. Money of an account that is on no
   record is in `unplaced`, and never on anybody's pay. */
import { netOf } from '../../api/net_split.js';
import { recoveredReceived, recoveredByPerson } from '../../api/unbooked_sql.js';
import { LINK_SQL } from '../../api/charging_routes.js';
import { feesDue, investorDays, FEE_COUNTS } from '../../api/investor.js';
import { salikCover } from '../../api/cost_statement.js';
import { mergedIds } from '../../api/identity_map.js';
import { identityLinks, linkedIds } from '../../api/identity_links.js';
import { tollsByPerson } from '../../api/salik_sql.js';
import { uberTollRefunds } from './toll_refund.js';
import { loadRules as unbookedRules } from '../unbooked_cases.js';
import { planOf, toFils } from './engine.js';
import { versionFor, monthWords } from './rules.js';
import { readWork, averageDay } from './work.js';
import { leaveInMonth } from './service.js';
import { COMPLETED_SQL } from '../../api/income_sql.js';

const DAY_MS = 864e5;
export const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const monthEnd = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
export const monthStart = (d) => `${String(d).slice(0, 7)}-01`;
export const prevMonth = (m) => monthStart(addDays(m, -1));
const daysOf = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS) + 1;
/** Ten days at work in an electric car with no charge matched to him: his base
    is too high. */
export const CHARGE_EXPECTED_DAYS = 10;
/* THE CARS THAT ARE NEVER PLUGGED IN. The rule is about an electric car, and
   the first version counted any car: a man who drives a petrol one waited every
   month for a wallet he will never have. Measured on the live fleet,
   2026-12-25: 45 BYD Han EV, 80 Tesla, 11 Polestar, and 4 cars with an engine
   (2 Lexus ES 300h, 2 Toyota Highlander), 3 of them driven 30 trips or more in
   30 days. The charging sessions cannot say it: which car charged is mostly
   taken from the nearest booking, and one Highlander had 10 charges that way.
   A car with no make on record counts as electric, as nearly all of them are. */
export const plugsIn = (make) => !/^\s*(lexus|toyota)\b/i.test(String(make || ''));

/* The window every fleet figure is read through (api/server.js W and F). The
   collector has no server to take them from; test/pay_facts.test.mjs holds the
   two to one text. */
export const W = (alias = '') => {
  const c = alias ? `${alias}.` : '';
  return `${c}local_day BETWEEN $1::date AND $2::date`
    + ` AND ${c}requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')`
    + ` AND ${c}requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`
    + ` AND ($3::text IS NULL OR ${c}platform=$3)`
    + ` AND ($4::text IS NULL OR ${c}fleet_id=$4)`;
};
export const F = W();

const D = (col) => `to_char(${col}, 'YYYY-MM-DD')`;
/** Every version of the rules, newest first. */
export const ruleVersions = (q) => q(`SELECT id::int AS id, ${D('effective_month')} AS effective_month, rules, what_changed, prepared_by, ${D(`(prepared_at AT TIME ZONE 'Asia/Dubai')`)} AS prepared_on,
    approved_by, ${D(`(approved_at AT TIME ZONE 'Asia/Dubai')`)} AS approved_on, refused_by, refused_why, would_have FROM pay_rule_version ORDER BY effective_month DESC, id DESC`);
/** The limits in force on a day: { all_deductions, damage_days, rows }. */
export async function limitsOn(q, day) {
  const rows = await q(`SELECT DISTINCT ON (code) code, value::float AS value, ${D('effective_from')} AS since, source, set_by FROM pay_limit WHERE effective_from <= $1::date ORDER BY code, effective_from DESC, id DESC`, [day]);
  return { ...Object.fromEntries(rows.map((r) => [r.code, r.value])), rows };
}

/** His plan over the month from the category timeline. Pure.

    WHEN HE JOINED, three ways to know it. The day typed as "new since"; the day
    of the row after he had left; and the day of his first row of all, when he
    completed no trip before it (`drove` says he did). Only the first was read,
    and only from the row in force on the last day: a hotel driver has no "new
    since" at all, so one who started on the 20th was paid a whole salary, and
    a man made Commissioned in the month he joined was with us from the 1st.
    A first row on a man who already drove is his category being typed late. */
export function planOver(changes, from, to, { drove = true } = {}) {
  const rows = [...(changes || [])].sort((a, b) => (a.effective_from < b.effective_from ? -1 : a.effective_from > b.effective_from ? 1 : Number(a.set_order) - Number(b.set_order)));
  const upTo = rows.filter((r) => r.effective_from <= to);
  let cur = upTo.at(-1) || null;
  let left = null;
  if (cur?.category === 'cancelled') {
    left = cur.last_working_day;
    if (left < from) return { category: 'cancelled', subcategory: null, plan: 'gone', left };
    cur = upTo.filter((r) => r.category !== 'cancelled').at(-1) || cur;
  }
  if (!cur) return { category: null, subcategory: null, plan: 'none' };
  /* Cancelled is the only category ever set: what applied before the last day
     is not on file, and that is what the reason says. */
  if (cur.category === 'cancelled') return { category: 'cancelled', subcategory: null, plan: 'none', left: left || null };
  const plan = planOf(cur.category, cur.subcategory);
  const changed = upTo.filter((r) => r.effective_from > from && r.category !== 'cancelled')
    .find((r) => { const before = upTo.filter((x) => x.effective_from < r.effective_from && x.category !== 'cancelled').at(-1); return before && planOf(before.category, before.subcategory) !== planOf(r.category, r.subcategory); });
  const inside = (d) => d && d > from && d <= to;
  const typed = upTo.filter((r) => r.category !== 'cancelled' && inside(r.new_since)).at(-1)?.new_since || null;
  const back = upTo.filter((r, i) => i && r.category !== 'cancelled' && upTo[i - 1].category === 'cancelled' && inside(r.effective_from)).at(-1)?.effective_from || null;
  const joined = typed || back || (!drove && inside(upTo[0].effective_from) ? upTo[0].effective_from : null);
  return { category: cur.category, subcategory: cur.subcategory, plan, left, joined, changed_on: changed?.effective_from || null };
}

/** The other record of one man: Map of person id -> [person ids]. Pure.
    `spine` is [{ external_id, person }]; `same(id)` every account one person.

    THE STEPS READ THE WHOLE MONTH OF ONE MAN. Two records that a person ruled
    to be one stay two while either has a line on its account
    (src/persons.js), and from the first pay run on everybody has one: each
    half was then paid on its own step. AED 6,000 and 6,000 paid 2,400; the
    AED 12,000 he brought in pays 3,000. */
export function otherRecords(spine, same) {
  const of = new Map(spine.map((x) => [x.external_id, x.person])); const out = new Map();
  for (const x of spine) for (const id of same(x.external_id) || []) {
    const other = of.get(id); if (!other || other === x.person) continue;
    if (!out.has(x.person)) out.set(x.person, new Set()); out.get(x.person).add(other);
  }
  return new Map([...out].map(([k, v]) => [k, [...v]]));
}

/** What came off his pay for deductions that do not stand any more, and is not
    given back yet: { back, waived }. Pure; in fils.

    THE FAULT IT ANSWERS (review of 2026-12-25): a fine of AED 300 came off
    November's pay and was corrected on his account in December. His deductions
    then stood at minus 300, the company owed him 300, and no run ever paid it.

    `lines`  the standing lines of his deduction book, to the end of the month,
             and what was given back, of every day
    `taken`  what standing runs took: [{ id, amount, of, trip }]. `of` is what
             that line is worth now, 0 once it was corrected. It is asked of
             the line itself and not of `lines`: a line of a later month is not
             in `lines`, and read from there a fine taken by January's run came
             back in a December run worked out after it. `trip`: money for an
             unauthorized trip, which is in a book of its own and never a
             deduction he owes
    `waived` is what is left of the waivers for deductions not taken yet
    `trips`  the part of `back` that was for unauthorized trips. */
export function backOf(lines, taken) {
  const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
  const all = -sum(lines.filter((l) => l.type === 'given_back_in_pay'), (l) => l.amount);
  const given = sum(lines.filter((l) => l.type === 'deduction_given_back'), (l) => l.amount);
  const waivedAll = -sum(lines.filter((l) => l.type === 'deduction_waived'), (l) => l.amount);
  const past = (t) => Math.max(0, t.amount - t.of); const own = taken.filter((t) => !t.trip);
  const over = sum(own, past);
  const held = sum(own, (t) => Math.min(t.amount, t.of));
  const givenOver = Math.min(given, over); const givenWaived = given - givenOver;
  const waived = Math.max(0, waivedAll - givenWaived);
  /* A waiver first meets what was not taken yet. Only what is left of it can
     have been taken already, and never more than was. */
  const took = new Map(own.map((t) => [t.id, t.amount]));
  const open = sum(lines.filter((l) => l.amount > 0 && l.type !== 'deduction_given_back'), (l) => Math.max(0, l.amount - (took.get(l.id) || 0)));
  const trips = Math.max(0, sum(taken.filter((t) => t.trip), past) - (all - given));
  return { back: trips + over - givenOver + Math.max(0, Math.min(waived - Math.min(waived, open), held - givenWaived)), trips, waived };
}

/* The month's leave, with the paid days still to come kept apart from the ones
   that have been (`paid` is up to `now`, `ahead` the rest). */
const leaveSoFar = (o, now) => { const all = leaveInMonth(o); if (o.to <= now) return { ...all, ahead: 0 }; const paid = now < o.from ? 0 : leaveInMonth({ ...o, to: now }).paid; return { ...all, paid, ahead: all.paid - paid }; };

/** What was already taken of each charge, and still stands: by a pay run, by a
    leaver's last money, or by an end of service paid on its own page. The one
    answer: until 2026-12-28 only a run's takes were read, so what was kept back
    from a leaver could have been taken again. `month` is the run's. */
export const OPEN_TAKES = `SELECT k.ledger_entry_id AS entry, k.amount, rp.person_id, r.month FROM pay_run_take k JOIN pay_run_person rp ON rp.id = k.run_person_id JOIN pay_run r ON r.id = rp.run_id JOIN driver_ledger_standing s ON s.id = rp.salary_entry_id
    UNION ALL SELECT t.ledger_entry_id, t.amount, s.person_id, NULL::date FROM account_take t JOIN driver_ledger_standing s ON s.id = t.taken_entry_id`;

/** THE REFUND KEPT OVER IS A BALANCE: all the runs put in, less all they used.
    Read from last month's run alone, a man who was in no run that month (on
    leave, or his salary typed by hand) lost it, although his payslip said "kept
    for next month"; and two months paid out of order could have used it twice.
    A LAST MONEY CLOSES IT for the months after: it used the balance, or said that
    it is not paid out. A driver who came back was given the same AED 30 again by
    his next run (2026-12-29). `month` is the month asked about: the ones his last
    money covers read as they did. */
export const KEPT_OVER = (where, month) => `SELECT rp.person_id::text AS person_id, (sum(rp.toll_carry_out) - sum(coalesce((rp.result->'tolls'->>'carry_in')::numeric, 0)) / 100)::text AS carry FROM pay_run_person rp JOIN pay_run r ON r.id = rp.run_id
         JOIN driver_ledger_standing s ON s.id = rp.salary_entry_id WHERE ${where}
         AND NOT EXISTS (SELECT 1 FROM last_money lm WHERE lm.person_id = rp.person_id AND lm.approved_by IS NOT NULL AND lm.undone_by IS NULL AND lm.last_day < ${month} AND r.month <= lm.last_day) GROUP BY 1`;

/** Everybody's facts for `month` (YYYY-MM-01) as they stand on `today`.
    `history` also reads the 8 weeks the projection draws from. `last` and
    `skip`: a month of a driver's last money (toll_refund.js). */
export async function readFacts({ q, netSplit, month, today, history = false, last = false, skip = null }) {
  const end = monthEnd(month); const to = end < today ? end : today; const over = end < today;
  const versions = await ruleVersions(q);
  const version = versionFor(versions, month);
  const rules = version?.rules || null;
  const span = [month, to];
  const inDubai = (col) => `(${col} AT TIME ZONE 'Asia/Dubai')::date`;
  /* WHAT THIS MONTH'S OWN RUN WROTE IS THE ANSWER, never a part of the
     question. Last month is worked out again until the 15th, and once it was
     approved its fine stood as already taken, by the very run being looked at:
     Driver pay then showed AED 832 more to transfer than the run had paid. */
  const OWN = `EXISTS (SELECT 1 FROM pay_run_person o JOIN pay_run ro ON ro.id = o.run_id WHERE ro.month = $2::date AND l.source_ref = 'pay_run:' || o.run_id || ':' || o.id)`;
  const [split, cats, names, sessions, unlinked, linked, ledger, takes, terms, absences, rec, recBy, found, carry, fees, walletDays, cover, fromPay, makes, filed, ran, spine, links] = await Promise.all([
    netSplit([month, to, null, null]),
    q(`SELECT person_id::text AS person_id, category, subcategory, ${D('effective_from')} AS effective_from, ${D('new_since')} AS new_since, ${D('last_working_day')} AS last_working_day,
         row_number() OVER (ORDER BY set_at, id)::int AS set_order FROM driver_category_change WHERE effective_from <= $1::date`, [to]),
    q(`SELECT id::text AS id, full_name AS name FROM driver`),
    q(`WITH link AS (${LINK_SQL}) SELECT l.person_id::text AS person_id, ${D(inDubai('s.started_at'))} AS day, sum(s.kwh)::float AS kwh, count(*)::int AS n, sum(s.cost_incl_vat)::text AS cost
         FROM charging_session s JOIN link l ON l.yc_user_id = s.yc_user_id
        WHERE s.kwh > 0 AND ${inDubai('s.started_at')} BETWEEN $1::date AND $2::date GROUP BY 1, 2`, [history ? addDays(today, -63) < month ? addDays(today, -63) : month : month, to]),
    q(`WITH link AS (${LINK_SQL}) SELECT count(*)::int AS n, coalesce(sum(s.kwh), 0)::float AS kwh, coalesce(sum(s.cost_incl_vat), 0)::text AS cost, count(DISTINCT s.yc_user_id)::int AS wallets
         FROM charging_session s WHERE s.kwh > 0 AND ${inDubai('s.started_at')} BETWEEN $1::date AND $2::date AND NOT EXISTS (SELECT 1 FROM link l WHERE l.yc_user_id = s.yc_user_id)`, span),
    q(`WITH link AS (${LINK_SQL}) SELECT person_id::text AS person_id, array_agg(yc_user_id) AS wallets FROM link GROUP BY 1`),
    q(`SELECT l.id::text AS id, l.person_id::text AS person_id, l.type_code, l.book, l.amount::text AS amount, l.source_ref, ${D('l.effective_on')} AS day, l.note, t.label
         FROM driver_ledger_standing l LEFT JOIN ledger_type t ON t.code = l.type_code WHERE (l.book IN ('deduction', 'advance') OR l.type_code = 'given_back_in_pay') AND (l.effective_on <= $1::date OR l.type_code IN ('deduction_given_back', 'given_back_in_pay'))
          AND (l.source_ref IS NULL OR l.source_ref NOT LIKE 'pay_run:%' OR NOT ${OWN}) ORDER BY l.effective_on, l.id`, [end, month]),
    q(`SELECT k.entry::text AS id, min(k.person_id)::text AS person_id, sum(k.amount)::text AS amount, max(abs(e.amount))::text AS of, bool_or(o.book = 'unbooked') AS trip FROM (${OPEN_TAKES}) k JOIN driver_ledger o ON o.id = k.entry
         LEFT JOIN driver_ledger_standing e ON e.id = k.entry WHERE k.month IS DISTINCT FROM $1::date GROUP BY 1`, [month]),
    q(`SELECT DISTINCT ON (person_id, kind) person_id::text AS person_id, kind, amount::text AS amount FROM pay_person_term
        WHERE approved_by IS NOT NULL AND from_month <= $1::date ORDER BY person_id, kind, from_month DESC, id DESC`, [month]),
    q(`SELECT person_id::text AS person_id, kind, ${D('from_day')} AS a, ${D('to_day')} AS b FROM person_absence WHERE undone_at IS NULL AND to_day >= $1::date - 63 AND from_day <= $2::date`, [month, end]),
    recoveredReceived(q, { from: month, to }), recoveredByPerson(q, { from: month, to }), unbookedRules(q, to),
    /* The month itself is left out: his run of it, when it stands, is the
       answer and not a part of the question. */
    q(KEPT_OVER('r.month <> $1::date', '$1::date'), [month]),
    q(`SELECT id, person_id::text AS person_id, monthly_aed::float AS monthly_aed, ${D('starts_on')} AS starts_on, ${D('ends_on')} AS ends_on, replaces_id FROM investor_fee WHERE ${FEE_COUNTS}`),
    q(`SELECT yc_user_id, ${D('day')} AS day, first_balance::text AS first, last_balance::text AS last, using_fleet_wallet FROM charging_wallet_day WHERE day IN ($1::date, $2::date)`, [month, to]),
    salikCover(q, [{ month, from: month, to: end }]),
    /* From the first month the rules pay: before it payroll took it by hand. */
    q(`SELECT l.id::text AS id, l.person_id::text AS person_id, abs(l.amount)::text AS amount, ${D('l.effective_on')} AS day, l.note FROM unbooked_money m JOIN unbooked_case c ON c.id = m.case_id JOIN driver_ledger_standing l ON l.id = m.ledger_id
        WHERE m.kind = 'received' AND m.way = 'from_pay' AND NOT c.choose_one AND m.received_on BETWEEN $1::date AND $2::date ORDER BY m.received_on, m.id`, [rules?.first_paid_month || month, end]),
    q(`SELECT plate, make FROM vehicle WHERE make IS NOT NULL`),
    /* The fleet's statement and, where it holds tips, the drivers' own beside it. */
    q(`SELECT a.fleet_id || '|' || ${D('a.day')} AS k FROM platform_account_day a WHERE a.platform = 'uber' AND a.basis = 'statement' AND a.day BETWEEN $1::date AND $2::date
          AND (coalesce(a.tips, 0) = 0 OR EXISTS (SELECT 1 FROM driver_statement_day s WHERE s.platform = 'uber' AND s.fleet_id = a.fleet_id AND s.day = a.day AND s.source <> 'ledger'))
       UNION SELECT fleet_id || '|' || ${D('day')} FROM payout_ask WHERE platform = 'uber' AND outcome = 'empty' AND day BETWEEN $1::date AND $2::date`, span),
    /* This month's own approved run: what it took of him is settled, so his sum
       shows that, not what the limit once asked (engine.js, `ran`). */
    q(`SELECT rp.person_id::text AS person_id, rp.tolls::text AS tolls, rp.advance::text AS advance, rp.deductions::text AS deductions, rp.take IS NOT NULL AS decided FROM pay_run_person rp JOIN pay_run r ON r.id = rp.run_id
         JOIN driver_ledger_standing s ON s.id = rp.salary_entry_id WHERE r.month = $1::date ORDER BY rp.id`, [month]),
    q(`SELECT external_id, driver_id::text AS person FROM driver_platform_id WHERE detached_at IS NULL`), identityLinks(q),
  ]);
  const tolls = await tollsByPerson(q, { from: month, to, noRefund: rules?.tolls_no_refund || 'company' });
  /* What Uber paid back, trip by trip: its statements of the drivers name a
     twentieth of it (toll_refund.js). Bolt's and Yango's stay as the split has them. */
  const back4 = await uberTollRefunds(q, { from: month, end, first: rules?.first_paid_month || null, last, skip, words: (d) => `${Number(d.slice(8))} ${monthWords(d).split(' ')[0]}` }); const backFor = new Map(); let backNobody = 0;
  for (const r of back4.rows) { const key = split.keyOf(r.acct, r.person_key); if (key?.startsWith('p:')) backFor.set(key.slice(2), (backFor.get(key.slice(2)) || 0) + r.fils); else backNobody += r.fils; }

  /* Leave in this month, and what the rules need to price it (src/pay/work.js).
     Most months ask nobody, and then nothing more is read. */
  const away = new Set(absences.filter((a) => a.b >= month && a.a <= end).map((a) => a.person_id));
  const work = away.size ? await readWork(q, { on: end, also: [...away] }) : null; const contract = new Map((work?.people || []).map((p) => [String(p.person_id), p]));
  const averages = away.size ? await averageDay(q, month) : new Map();

  /* ── the history the projection draws from ── */
  const past = new Map(); let fleetDays = [];
  if (history) {
    const h = await netSplit([addDays(today, -63), today, null, null]);
    for (const a of h.atoms) {
      const key = a.acct ? h.keyOf(a.acct, a.person_key) : null;
      if (!key?.startsWith('p:') || h.unmeasured.has(a.platform)) continue;
      const m = past.get(key.slice(2)) || new Map(); past.set(key.slice(2), m);
      m.set(a.day, (m.get(a.day) || 0) + netOf(a) - a.tips - a.tolls);
    }
    fleetDays = [...past.values()].flatMap((m) => [...m].map(([day, fares]) => ({ day, fares })));
  }

  const byId = new Map(names.map((n) => [n.id, n.name]));
  for (const r of split.drivers.rows) if (r.key.startsWith('p:') && !byId.get(r.key.slice(2))) byId.set(r.key.slice(2), r.name || null);
  const group = (rows, k = 'person_id') => { const m = new Map(); for (const r of rows) m.set(r[k], [...(m.get(r[k]) || []), r]); return m; };
  const catBy = group(cats); const sesBy = group(sessions); const ledBy = group(ledger); const absBy = group(absences); const payBy = group(fromPay);
  const walletsOf = new Map(linked.map((l) => [l.person_id, l.wallets]));
  const walletBy = new Map(walletDays.map((w) => [`${w.yc_user_id}|${w.day}`, w]));
  const ranOf = new Map(ran.map((r) => [r.person_id, { tolls: toFils(r.tolls), advance: toFils(r.advance), deductions: toFils(r.deductions), decided: r.decided === true }]));
  const takenOf = new Map(takes.map((t) => [t.id, toFils(t.amount)]));
  const takenBy = new Map(); for (const t of takes) takenBy.set(t.person_id, [...(takenBy.get(t.person_id) || []), { id: t.id, amount: toFils(t.amount), of: toFils(t.of), trip: t.trip === true }]);
  const termOf = new Map(terms.map((t) => [`${t.person_id}|${t.kind}`, toFils(t.amount)]));
  const recOf = new Map(recBy.map((r) => [String(r.person_id), r])); const carryOf = new Map(carry.map((c) => [c.person_id, toFils(c.carry)]));
  const investors = investorDays(cats.map((c) => ({ ...c, id: c.set_order, set_at: 0 })));
  /* What an investor owes by the days up to `until`: the whole month on his pay
     page, the days so far beside an Income Statement of the days so far. */
  const feeOf = (id, until) => { const v = feesDue({ people: [id], on: investors.on }, fees.filter((f) => f.person_id === id), month, until).value; return v == null ? null : toFils(v); };

  /* ── each driver's month, from the one split ── */
  const engine = new Set(makes.filter((v) => !plugsIn(v.make)).map((v) => v.plate));
  const month_ = new Map(); const isFiled = new Set(filed.map((r) => r.k));
  for (const a of split.atoms) {
    const key = a.acct ? split.keyOf(a.acct, a.person_key) : null;
    if (!key?.startsWith('p:')) continue;
    const id = key.slice(2);
    const x = month_.get(id) || { net: 0, tips: 0, tolls: 0, uber_tolls: 0, hotel: 0, trips: 0, no_fare: 0, no_fee: 0, open: new Set(), days: new Set(), electric: new Set(), platforms: new Set(), fleets: new Map(), acct: new Map() };
    month_.set(id, x);
    x.net += netOf(a); x.tips += a.tips; x.tolls += a.tolls; x.trips += a.trips || 0; x.no_fare += a.no_fare || 0; x.no_fee += a.no_fee || 0;
    if (a.platform === 'uber' && a.trips && !isFiled.has(`${a.fleet}|${a.day}`)) x.open.add(a.day);
    if (a.platform === 'hotel') x.hotel += netOf(a) - a.tips - a.tolls;
    if (a.trips) { x.days.add(a.day); if (!engine.has(a.plate)) x.electric.add(a.day); x.fleets.set(a.fleet, (x.fleets.get(a.fleet) || 0) + a.trips); x.acct.set(a.acct, (x.acct.get(a.acct) || 0) + a.trips); }
    x.platforms.add(a.platform); if (a.platform === 'uber') x.uber_tolls += a.tolls;
  }
  /* Whose first category row of all falls inside the month, and who of them
     completed a trip before that day: planOver() above. */
  const firsts = [...catBy].map(([id, rows]) => [id, rows.map((r) => r.effective_from).sort()[0]]).filter(([, d]) => d > month);
  const drove = new Set(firsts.length ? (await q(`SELECT f.id FROM unnest($1::text[], $2::date[]) AS f(id, day) WHERE EXISTS (
      SELECT 1 FROM driver_platform_id p JOIN trip t ON t.platform = p.platform AND t.driver_ext_id = p.external_id
       WHERE p.driver_id = f.id::bigint AND p.detached_at IS NULL AND ${COMPLETED_SQL('t.status')} AND t.requested_at < (f.day::timestamp AT TIME ZONE 'Asia/Dubai'))`,
  [firsts.map((f) => f[0]), firsts.map((f) => f[1])])).map((r) => r.id) : []);
  const planFor = (id) => planOver(catBy.get(id), month, to, { drove: drove.has(id) });
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
  const ids = new Set([...month_.keys(), ...backFor.keys()]);
  for (const id of catBy.keys()) { const p = planFor(id); if (p.plan !== 'none' && p.plan !== 'gone') ids.add(id); }

  const twins = otherRecords(spine, (a) => [...(mergedIds(a) || []), ...linkedIds(links, a)]);

  const people = [];
  for (const id of ids) {
    const x = month_.get(id); const p = planFor(id);
    const s = (sesBy.get(id) || []); const now = s.filter((r) => r.day >= month);
    const kwh = Math.round(now.reduce((a, r) => a + r.kwh, 0) * 1000) / 1000;
    const wallets = walletsOf.get(id) || [];
    const rate = rules?.charging_per_kwh || 0;
    const chargeDays = s.length; const usual = chargeDays ? Math.round((s.reduce((a, r) => a + r.kwh, 0) / chargeDays) * rate * 100) : 0;
    /* Deductions: what a named person charged him, less what was waived and what
       an earlier run already took. The waiver comes off the oldest first.
       What a run took is in pay_run_take, line by line; `deduction_taken` is
       the same money as one line on his account, so it is not read here. */
    const led = ledBy.get(id) || [];
    const { back, trips: backTrips, waived: free } = backOf(led.filter((l) => l.book !== 'advance').map((l) => ({ id: l.id, type: l.type_code, amount: toFils(l.amount) })), takenBy.get(id) || []);
    let waived = free;
    const deductions = led.filter((l) => l.book === 'deduction' && Number(l.amount) > 0 && l.type_code !== 'deduction_given_back').map((l) => {
      let left = toFils(l.amount) - (takenOf.get(l.id) || 0);
      const w = Math.min(left, waived); left -= w; waived -= w;
      return { id: Number(l.id), type: l.type_code, label: l.label || l.type_code, left, on: l.day, note: l.note };
    }).concat((payBy.get(id) || []).map((l) => ({ id: Number(l.id), type: 'from_pay', label: 'Unauthorized trip, from his pay', left: toFils(l.amount) - (takenOf.get(l.id) || 0), on: l.day, note: l.note }))).filter((d) => d.left > 0);
    const typed = led.find((l) => l.type_code === 'salik' && l.day >= month && !String(l.source_ref || '').startsWith('pay_run:'));
    const advance = led.filter((l) => l.book === 'advance').reduce((a, l) => a + toFils(l.amount), 0);
    /* Tolls. Known when a statement covers the whole month for every fleet he
       drove for or crossed a gate in: half a statement would charge him half his
       tolls. Only the fleets of his trips were asked, so a man who kept the car
       and completed no trip was charged from half a statement, and no later run
       could charge him the other half (found 2026-12-29). */
    const t = tolls.get(Number(id)); const crossed = !!(t?.cost || t?.waiting);
    const fleets = [...new Set([...(x ? x.fleets.keys() : []), ...(crossed ? t.fleets : [])])].filter(Boolean);
    const short = fleets.find((f) => !cover.better.has(`${month}|${f}`));
    /* A man who crossed nothing has nothing to be paid back: he waits for no
       report. Everybody who crossed does, with or without an Uber trip: nobody is
       charged while a week of the month is out, and the Salik page says so. */
    const unread = crossed ? fleets.map((f) => back4.missing.get(f)).find(Boolean) || null : null;
    const toll = { known: !short && !unread, waits_for: short ? 'statement' : unread ? 'refunds' : null, who: !short && unread ? 'nobody: Uber’s report brings it' : null, cost: t?.cost || 0, crossings: t?.crossings || 0, waiting: t?.waiting || 0, refund: (x ? x.tolls - x.uber_tolls : 0) + (backFor.get(id) || 0), carry_in: carryOf.get(id) || 0,
      why: short ? (cover.partly.get(`${month}|${short}`) ? `Salik for ${monthWords(month)} is not all in: ${cover.partly.get(`${month}|${short}`)}` : `The Salik statement for ${monthWords(month)} is not in`) : unread };
    const abs = (absBy.get(id) || []).map((a) => ({ kind: a.kind, a: a.a, b: a.b }));
    const from = p.joined || month; const until = p.left && p.left < end ? p.left : end;
    const wd = (d) => wallets.map((w) => walletBy.get(`${w}|${d}`)).filter(Boolean);
    const startW = wd(month); const endW = wd(to); const w = contract.get(id);
    const plan = p.plan === 'gone' ? 'none' : p.plan;
    const unmeasured = x ? [...x.platforms].filter((f) => split.unmeasured.has(f)).map((f) => split.unmeasured.get(f)) : [];
    people.push({ person_id: Number(id), name: byId.get(id) || null, ext_id: x ? top(x.acct) : null, fleet_id: x ? top(x.fleets) : null, category: p.category, subcategory: p.subcategory, plan, gone_on: p.plan === 'gone' ? p.left : null, left_on: p.category === 'cancelled' ? p.left || null : null, changed_on: p.changed_on || null,
      other_records: (twins.get(id) || []).filter((o) => ids.has(o)).length,
      over, unmeasured, net: { net: x?.net || 0, tips: x?.tips || 0, tolls: x?.tolls || 0, hotel: x?.hotel || 0 }, trips: x?.trips || 0, no_fare: x?.no_fare || 0, no_fee: x?.no_fee || 0, not_filed: x?.open.size || 0, days_worked: x?.days.size || 0,
      recovered: found.share_found === false ? { amount: 0, trips: 0, note: 'The rule for unauthorized trips says a driver earns no share on them' }
        : { amount: rec.amount == null ? null : toFils(recOf.get(id)?.amount), trips: recOf.get(id)?.trips || 0 },
      kwh, charges: now.reduce((a, r) => a + r.n, 0), charging_cost: now.reduce((a, r) => a + toFils(r.cost), 0), charging_known: wallets.length > 0, days_electric: x?.electric.size || 0, should_charge: (x?.electric.size || 0) >= CHARGE_EXPECTED_DAYS,
      usual_charge: usual,
      wallet: wallets.length ? { fleet_wallet: endW.length > 0 && endW.every((w) => w.using_fleet_wallet), start: startW.length === wallets.length ? startW.reduce((a, w) => a + toFils(w.first), 0) : null, end: endW.length === wallets.length ? endW.reduce((a, w) => a + toFils(w.last), 0) : null } : null,
      tolls: toll, typed_tolls: typed ? toFils(typed.amount) : null, deductions, given_back: back, given_back_trips: backTrips, ran: ranOf.get(id) || null, advance: { left: Math.max(0, advance), a_month: termOf.get(`${id}|advance_a_month`) ?? null }, salary: termOf.get(`${id}|basic_salary`) ?? null,
      investor_fee: plan === 'investor' ? feeOf(id, end) : null, investor_fee_so_far: plan === 'investor' ? feeOf(id, to) : null,
      employed: from > month || until < end ? { from, to: until, days: Math.max(0, daysOf(from, until)), of: daysOf(month, end) } : null,
      absences: abs,
      leave: away.has(id) ? { ...leaveSoFar({ joined: w?.joined || null, absences: w?.absences || abs, from, to: until, rules: work.rules }, to), of: daysOf(month, end), basic: w?.basic?.fils ?? null, average: averages.get(Number(id))?.a_day ?? null, month_days: work.rules.month_days } : null,
      ...(history ? { history: { fares: past.get(id) || new Map(), kwh: new Map(s.map((r) => [r.day, r.kwh])) } } : {}) });
  }
  people.sort((a, b) => (a.name || '').localeCompare(b.name || '') || a.person_id - b.person_id);
  const un = split.drivers.not_placed;
  return { month, to, end, today, over, version, rules, people, fleetDays,
    company: { /* toll refunds on accounts of no known driver */ refunds_unplaced: split.atoms.reduce((a, x) => a + (x.platform === 'uber' ? 0 : x.tolls), 0) - [...month_.values()].reduce((a, x) => a + x.tolls - x.uber_tolls, 0) + backNobody, refunds_missing: Object.fromEntries(back4.missing), net_revenue: split.fleet.fils, net_revenue_absent_reason: split.fleet.absent_reason,
      unplaced: { net: split.fleet.fils == null ? null : split.fleet.fils - people.reduce((a, p) => a + p.net.net, 0), parts: un?.parts?.length || 0 },
      charging_unmatched: { sessions: unlinked[0].n, kwh: unlinked[0].kwh, cost: toFils(unlinked[0].cost), wallets: unlinked[0].wallets },
      salik_missing: [...cover.partly.values()], salik_in: [...cover.better.keys()].map((k) => k.slice(11)) } };
}
