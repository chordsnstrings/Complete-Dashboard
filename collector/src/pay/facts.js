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
     tolls          api/salik_sql.js, once a statement covers the whole month
     deductions     the standing lines of his account (never one that was
                    corrected), less what earlier runs took of them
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
import { feesDue, investorDays } from '../../api/investor.js';
import { salikCover } from '../../api/cost_statement.js';
import { tollsByPerson } from '../../api/salik_sql.js';
import { loadRules as unbookedRules } from '../unbooked_cases.js';
import { planOf, toFils } from './engine.js';
import { versionFor, monthWords } from './rules.js';
import { readWork, averageDay } from './work.js';
import { leaveInMonth } from './service.js';

const DAY_MS = 864e5;
export const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const monthEnd = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
export const monthStart = (d) => `${String(d).slice(0, 7)}-01`;
export const prevMonth = (m) => monthStart(addDays(m, -1));
const daysOf = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS) + 1;
/** Ten days at work with no charge matched to him: his base is too high. */
export const CHARGE_EXPECTED_DAYS = 10;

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

/** His plan over the month from the category timeline. Pure. */
export function planOver(changes, from, to) {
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
  const plan = planOf(cur.category, cur.subcategory);
  const changed = upTo.filter((r) => r.effective_from > from && r.category !== 'cancelled')
    .find((r) => { const before = upTo.filter((x) => x.effective_from < r.effective_from && x.category !== 'cancelled').at(-1); return before && planOf(before.category, before.subcategory) !== planOf(r.category, r.subcategory); });
  const joined = cur.new_since && cur.new_since > from && cur.new_since <= to ? cur.new_since : null;
  return { category: cur.category, subcategory: cur.subcategory, plan, left, joined, changed_on: changed?.effective_from || null };
}

/* The month's leave, with the paid days still to come kept apart from the ones
   that have been (`paid` is up to `now`, `ahead` the rest). */
const leaveSoFar = (o, now) => { const all = leaveInMonth(o); if (o.to <= now) return { ...all, ahead: 0 }; const paid = now < o.from ? 0 : leaveInMonth({ ...o, to: now }).paid; return { ...all, paid, ahead: all.paid - paid }; };

/** Everybody's facts for `month` (YYYY-MM-01) as they stand on `today`.
    `history` also reads the 8 weeks the projection draws from. */
export async function readFacts({ q, netSplit, month, today, history = false }) {
  const end = monthEnd(month); const to = end < today ? end : today; const over = end < today;
  const versions = await ruleVersions(q);
  const version = versionFor(versions, month);
  const rules = version?.rules || null;
  const span = [month, to];
  const inDubai = (col) => `(${col} AT TIME ZONE 'Asia/Dubai')::date`;
  const [split, cats, names, sessions, unlinked, linked, ledger, takes, terms, absences, rec, recBy, found, carry, fees, walletDays, cover] = await Promise.all([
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
         FROM driver_ledger_standing l LEFT JOIN ledger_type t ON t.code = l.type_code WHERE l.book IN ('deduction', 'advance') AND l.effective_on <= $1::date ORDER BY l.effective_on, l.id`, [end]),
    q(`SELECT k.ledger_entry_id::text AS id, sum(k.amount)::text AS amount FROM pay_run_take k JOIN pay_run_person rp ON rp.id = k.run_person_id
         JOIN driver_ledger_standing s ON s.id = rp.salary_entry_id GROUP BY 1`),
    q(`SELECT DISTINCT ON (person_id, kind) person_id::text AS person_id, kind, amount::text AS amount FROM pay_person_term
        WHERE approved_by IS NOT NULL AND from_month <= $1::date ORDER BY person_id, kind, from_month DESC, id DESC`, [month]),
    q(`SELECT person_id::text AS person_id, kind, ${D('from_day')} AS a, ${D('to_day')} AS b FROM person_absence WHERE undone_at IS NULL AND to_day >= $1::date - 63 AND from_day <= $2::date`, [month, end]),
    recoveredReceived(q, { from: month, to }), recoveredByPerson(q, { from: month, to }), unbookedRules(q, to),
    q(`SELECT DISTINCT ON (rp.person_id) rp.person_id::text AS person_id, rp.toll_carry_out::text AS carry FROM pay_run_person rp JOIN pay_run r ON r.id = rp.run_id
         JOIN driver_ledger_standing s ON s.id = rp.salary_entry_id WHERE r.month = $1::date ORDER BY rp.person_id, rp.id DESC`, [prevMonth(month)]),
    q(`SELECT id, person_id::text AS person_id, monthly_aed::float AS monthly_aed, ${D('starts_on')} AS starts_on, ${D('ends_on')} AS ends_on, replaces_id FROM investor_fee`),
    q(`SELECT yc_user_id, ${D('day')} AS day, first_balance::text AS first, last_balance::text AS last, using_fleet_wallet FROM charging_wallet_day WHERE day IN ($1::date, $2::date)`, [month, to]),
    salikCover(q, [{ month, from: month, to: end }]),
  ]);
  const tolls = await tollsByPerson(q, { from: month, to, noRefund: rules?.tolls_no_refund || 'company' });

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
  const catBy = group(cats); const sesBy = group(sessions); const ledBy = group(ledger); const absBy = group(absences);
  const walletsOf = new Map(linked.map((l) => [l.person_id, l.wallets]));
  const walletBy = new Map(walletDays.map((w) => [`${w.yc_user_id}|${w.day}`, w]));
  const takenOf = new Map(takes.map((t) => [t.id, toFils(t.amount)]));
  const termOf = new Map(terms.map((t) => [`${t.person_id}|${t.kind}`, toFils(t.amount)]));
  const recOf = new Map(recBy.map((r) => [String(r.person_id), r])); const carryOf = new Map(carry.map((c) => [c.person_id, toFils(c.carry)]));
  const investors = investorDays(cats.map((c) => ({ ...c, id: c.set_order, set_at: 0 })));

  /* ── each driver's month, from the one split ── */
  const month_ = new Map();
  for (const a of split.atoms) {
    const key = a.acct ? split.keyOf(a.acct, a.person_key) : null;
    if (!key?.startsWith('p:')) continue;
    const id = key.slice(2);
    const x = month_.get(id) || { net: 0, tips: 0, tolls: 0, hotel: 0, trips: 0, no_fare: 0, days: new Set(), platforms: new Set(), fleets: new Map(), acct: new Map() };
    month_.set(id, x);
    x.net += netOf(a); x.tips += a.tips; x.tolls += a.tolls; x.trips += a.trips || 0; x.no_fare += a.no_fare || 0;
    if (a.platform === 'hotel') x.hotel += netOf(a) - a.tips - a.tolls;
    if (a.trips) { x.days.add(a.day); x.fleets.set(a.fleet, (x.fleets.get(a.fleet) || 0) + a.trips); x.acct.set(a.acct, (x.acct.get(a.acct) || 0) + a.trips); }
    x.platforms.add(a.platform);
  }
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
  const ids = new Set([...month_.keys()]);
  for (const id of catBy.keys()) { const p = planOver(catBy.get(id), month, to); if (p.plan !== 'none' && p.plan !== 'gone') ids.add(id); }

  const people = [];
  for (const id of ids) {
    const x = month_.get(id); const p = planOver(catBy.get(id), month, to);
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
    let waived = led.filter((l) => l.type_code === 'deduction_waived').reduce((a, l) => a - toFils(l.amount), 0);
    const deductions = led.filter((l) => l.book === 'deduction' && Number(l.amount) > 0).map((l) => {
      let left = toFils(l.amount) - (takenOf.get(l.id) || 0);
      const w = Math.min(left, waived); left -= w; waived -= w;
      return { id: Number(l.id), type: l.type_code, label: l.label || l.type_code, left, on: l.day, note: l.note };
    }).filter((d) => d.left > 0);
    const typed = led.find((l) => l.type_code === 'salik' && l.day >= month && !String(l.source_ref || '').startsWith('pay_run:'));
    const advance = led.filter((l) => l.book === 'advance').reduce((a, l) => a + toFils(l.amount), 0);
    /* Tolls. Known when a statement covers the whole month for every fleet he
       drove for: half a statement would charge him half his tolls. */
    const t = tolls.get(Number(id)); const fleets = x ? [...x.fleets.keys()].filter(Boolean) : [];
    const short = fleets.find((f) => !cover.better.has(`${month}|${f}`));
    const toll = { known: fleets.length > 0 && !short, cost: t?.cost || 0, crossings: t?.crossings || 0, waiting: t?.waiting || 0, refund: x?.tolls || 0, carry_in: carryOf.get(id) || 0,
      why: !fleets.length ? 'He completed no trip this month' : short ? (cover.partly.get(`${month}|${short}`) ? `Salik for ${monthWords(month)} is not all in: ${cover.partly.get(`${month}|${short}`)}` : `The Salik statement for ${monthWords(month)} is not in`) : null };
    if (!fleets.length) { toll.known = true; toll.why = null; }
    const abs = (absBy.get(id) || []).map((a) => ({ kind: a.kind, a: a.a, b: a.b }));
    const from = p.joined || month; const until = p.left && p.left < end ? p.left : end;
    const wd = (d) => wallets.map((w) => walletBy.get(`${w}|${d}`)).filter(Boolean);
    const startW = wd(month); const endW = wd(to); const w = contract.get(id);
    const plan = p.plan === 'gone' ? 'none' : p.plan;
    const unmeasured = x ? [...x.platforms].filter((f) => split.unmeasured.has(f)).map((f) => split.unmeasured.get(f)) : [];
    people.push({ person_id: Number(id), name: byId.get(id) || null, ext_id: x ? top(x.acct) : null, fleet_id: x ? top(x.fleets) : null, category: p.category, subcategory: p.subcategory, plan, gone_on: p.plan === 'gone' ? p.left : null, changed_on: p.changed_on || null,
      over, unmeasured, net: { net: x?.net || 0, tips: x?.tips || 0, tolls: x?.tolls || 0, hotel: x?.hotel || 0 }, trips: x?.trips || 0, no_fare: x?.no_fare || 0, days_worked: x?.days.size || 0,
      recovered: found.share_found === false ? { amount: 0, trips: 0, note: 'The rule for unauthorized trips says a driver earns no share on them' }
        : { amount: rec.amount == null ? null : toFils(recOf.get(id)?.amount), trips: recOf.get(id)?.trips || 0 },
      kwh, charges: now.reduce((a, r) => a + r.n, 0), charging_cost: now.reduce((a, r) => a + toFils(r.cost), 0), charging_known: wallets.length > 0, should_charge: (x?.days.size || 0) >= CHARGE_EXPECTED_DAYS,
      usual_charge: usual,
      wallet: wallets.length ? { fleet_wallet: endW.length > 0 && endW.every((w) => w.using_fleet_wallet), start: startW.length === wallets.length ? startW.reduce((a, w) => a + toFils(w.first), 0) : null, end: endW.length === wallets.length ? endW.reduce((a, w) => a + toFils(w.last), 0) : null } : null,
      tolls: toll, typed_tolls: typed ? toFils(typed.amount) : null, deductions, advance: { left: Math.max(0, advance), a_month: termOf.get(`${id}|advance_a_month`) ?? null }, salary: termOf.get(`${id}|basic_salary`) ?? null,
      investor_fee: plan === 'investor' ? ((v) => (v == null ? null : toFils(v)))(feesDue({ people: [id], on: investors.on }, fees.filter((f) => f.person_id === id), month, end).value) : null,
      employed: from > month || until < end ? { from, to: until, days: Math.max(0, daysOf(from, until)), of: daysOf(month, end) } : null,
      absences: abs,
      leave: away.has(id) ? { ...leaveSoFar({ joined: w?.joined || null, absences: w?.absences || abs, from, to: until, rules: work.rules }, to), of: daysOf(month, end), basic: w?.basic?.fils ?? null, average: averages.get(Number(id))?.a_day ?? null, month_days: work.rules.month_days } : null,
      ...(history ? { history: { fares: past.get(id) || new Map(), kwh: new Map(s.map((r) => [r.day, r.kwh])) } } : {}) });
  }
  people.sort((a, b) => (a.name || '').localeCompare(b.name || '') || a.person_id - b.person_id);
  const un = split.drivers.not_placed;
  return { month, to, end, today, over, version, rules, people, fleetDays,
    company: { /* toll refunds on accounts of no known driver */ refunds_unplaced: split.atoms.reduce((a, x) => a + x.tolls, 0) - people.reduce((a, p) => a + p.net.tolls, 0), net_revenue: split.fleet.fils, net_revenue_absent_reason: split.fleet.absent_reason,
      unplaced: { net: split.fleet.fils == null ? null : split.fleet.fils - people.reduce((a, p) => a + p.net.net, 0), parts: un?.parts?.length || 0 },
      charging_unmatched: { sessions: unlinked[0].n, kwh: unlinked[0].kwh, cost: toFils(unlinked[0].cost), wallets: unlinked[0].wallets },
      salik_missing: [...cover.partly.values()], salik_in: [...cover.better.keys()].map((k) => k.slice(11)) } };
}
