/* THE DRIVER SHEET AGAINST WHAT IS ON RECORD: WHO EACH ROW IS, WHAT IT CHANGES,
   WHAT IS WRONG WITH IT, AND THE SAVE OF ALL OF IT AT ONCE.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; sql/schema_v181.sql. The addresses are
   api/people_routes.js; the cells are read by src/driver_sheet.js.

   ONE PLAN, MADE THREE TIMES. planRows() answers the check, the save and the
   approval. A sheet is approved hours or days after it was checked, and a wage
   typed by hand in between would make a stored plan wrong without anybody
   seeing it, so the approval works the same rows out again on what stands then
   and refuses the sheet if one no longer fits.

   THE RULES ARE THE ONES OF THE SINGLE FORMS (api/work_routes.js for the
   contract, api/pay_routes.js for a hotel driver's salary, src/driver_category.js
   for the category), with one difference that is the point of the sheet: a row
   is read whole, so leave days left can come with the joining date they need,
   where the single form refuses one until the other is approved.

   READ ONCE, NOT ONCE A ROW. The first shape asked readWork for each driver;
   315 rows took minutes. Everything is read in one pass (sheetGround) and the
   rows are worked out in memory; the approval writes one statement a table. */
import { readWork } from '../src/pay/work.js';
import { toAed } from '../src/pay/engine.js';
import { CURRENT_CTE, NEW_DAYS, validateChange } from '../src/driver_category.js';
import { loadPhoneBook, phoneFor } from '../src/driver_sms.js';
import { uaeMobile } from '../src/smsala.js';
import { sameBank } from '../src/pay/iban.js';
import { CATEGORY_WORDS } from '../src/driver_sheet.js';
import { personNames } from './person_names.js';
import { companyRecords } from './company_records.js';
import { fleetNames } from './cost_statement.js';
import { monthEnd, monthName, nextMonth } from './period_lock.js';
import { aed, clash } from './pay_form.js';

const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const monthOf = (d) => `${d.slice(0, 7)}-01`; const later = (a, b) => (a > b ? a : b);
const wordsOf = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
/** A name as its words in order of the alphabet: two spellings that differ by
    case, a comma or the order of the words are one. */
export const nameKey = (s) => [...new Set(wordsOf(s))].sort().join(' ');
const shareWord = (a, b) => { const x = new Set(wordsOf(a).filter((w) => w.length > 2)); return wordsOf(b).some((w) => x.has(w)); };
export const catKey = (c) => (c ? (c.category === 'company' ? c.subcategory : c.category) : null);
export const saysCategory = (k) => CATEGORY_WORDS[k] || (k === 'cancelled' ? 'Cancelled' : null);
const days = (n) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${Number(n) === 1 ? 'day' : 'days'}`;
/* As a person reads one: 050 000 0000. */
const asMobile = (p) => (/^9715\d{8}$/.test(p || '') ? `0${p.slice(3, 5)} ${p.slice(5, 8)} ${p.slice(8)}` : p);
const LABEL = { name: 'New driver', phone: 'Mobile', fleet: 'Fleet', category: 'Category', joined: 'Joining date', basic_wage: 'Basic wage', worker_no: 'Worker number', bank_account: 'Bank account', leave_left: 'Leave days left', unpaid_before: 'Unpaid days before' };
/** How far ahead a driver may be hired. */
export const AHEAD_DAYS = 60;

/** Everything the rows are read against, once. */
export async function sheetGround(q, { today }) {
  const people = await q(`SELECT id::int AS id, full_name AS name FROM driver ORDER BY id`);
  const [work, names, book, fleetOf, fleets, company, cats, prints, paid, first, waitTerms, added, hr] = await Promise.all([
    readWork(q, { on: today, also: people.map((p) => p.id) }), personNames(q), loadPhoneBook(q), fleetNames(q), q(`SELECT id FROM fleet ORDER BY id`), companyRecords(q),
    q(`WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE} SELECT person_id::int AS person_id, category, subcategory, to_char(effective_from, 'YYYY-MM-DD') AS since, to_char(last_working_day, 'YYYY-MM-DD') AS last_day FROM cur`, [today]),
    q(`SELECT id::int AS id, person_id::int AS person_id, kind, print, route_code FROM work_fact WHERE print IS NOT NULL AND refused_by IS NULL ORDER BY id`),
    q(`SELECT p.person_id::int AS person_id, to_char(max(r.month), 'YYYY-MM-DD') AS m FROM pay_run r JOIN pay_run_person p ON p.run_id = r.id JOIN driver_ledger_standing s ON s.id = p.salary_entry_id GROUP BY 1`),
    q(`SELECT a.driver_id::int AS person_id, to_char(min(d.day), 'YYYY-MM-DD') AS first, to_char(max(d.day), 'YYYY-MM-DD') AS last FROM driver_platform_id a JOIN driver_day d ON d.driver_ext_id = a.external_id AND d.completed > 0 WHERE a.detached_at IS NULL GROUP BY 1`),
    q(`SELECT person_id::int AS person_id FROM pay_person_term WHERE kind = 'basic_salary' AND approved_by IS NULL AND refused_by IS NULL`),
    q(`SELECT DISTINCT person_id::int AS person_id FROM driver_added`), hrNumbers(q)]);
  const byName = new Map(); const person = new Map();
  const cat = new Map(cats.map((c) => [c.person_id, c])); const contract = new Map(work.people.map((p) => [p.person_id, p]));
  for (const p of people) {
    const name = names.of(p.id) || p.name || `driver ${p.id}`; person.set(p.id, { id: p.id, name, names: [name, p.name].filter(Boolean), cat: cat.get(p.id) || null, work: contract.get(p.id), company: company.has(p.id) });
    if (!company.has(p.id)) for (const k of new Set([nameKey(name), nameKey(p.name)])) if (k) byName.set(k, [...(byName.get(k) || []), p.id]);
  }
  /* The last number each driver typed for himself that nobody turned down. */
  const last = new Map(); for (const f of prints) last.set(`${f.person_id}:${f.kind}`, f);
  const whose = new Map(); for (const f of last.values()) whose.set(`${f.kind}:${f.print}`, [...(whose.get(`${f.kind}:${f.print}`) || []), f.person_id]);
  return { today, rules: work.rules, person, byName, book, hr, last, whose, printById: new Map(prints.map((f) => [f.id, f])), fleets: fleets.map((f) => ({ id: f.id, name: fleetOf(f.id) })), fleetOf,
    paid: new Map(paid.map((r) => [r.person_id, r.m])), first: new Map(first.map((r) => [r.person_id, r])), waitTerm: new Set(waitTerms.map((r) => r.person_id)), added: new Set(added.map((r) => r.person_id)) };
}
/** HR'S OWN LIST ALSO SAYS WHOSE A NUMBER IS. A row of the export that no account
    is matched to yet stands in the phone book under its employee number and not
    under a person, so the three places that ask "is this number somebody
    else's?" looked past it: "No other driver has this mobile" was printed while
    HR's list had it for another name, and the first account that came with that
    mobile was joined to the wrong driver (review, 2026-12-28). It is a question
    and not a refusal: a name can be spelled two ways and a number can move.
    { other(phone, names, person) } gives that other name, or null. */
export async function hrNumbers(q) {
  const rows = await q(`SELECT r.full_name AS name, r.phone, ARRAY(SELECT DISTINCT p.driver_id::int FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.matched_accounts) = 'array' THEN r.matched_accounts ELSE '[]'::jsonb END) m
        JOIN driver_platform_id p ON p.platform = m->>'platform' AND p.external_id = m->>'ext_id' AND p.detached_at IS NULL WHERE p.driver_id IS NOT NULL) AS persons
      FROM hr_roster_row r WHERE coalesce(btrim(r.full_name), '') <> '' AND r.upload_id = (SELECT id FROM hr_roster_upload ORDER BY export_date DESC, id DESC LIMIT 1)`);
  const on = new Map(); for (const r of rows) { const n = uaeMobile(r.phone); if (n) on.set(n, [...(on.get(n) || []), r]); }
  /* A row matched to an account is that person's, and the phone book says so. */
  return { other: (phone, names) => (on.get(phone) || []).find((r) => !r.persons.length && !names.some((n) => nameKey(n) === nameKey(r.name)))?.name || null };
}
const holders = (g, phone) => [...(g.book.owners.get(phone) || [])].filter((o) => o.startsWith('p:')).map((o) => Number(o.slice(2)));
const nameOf = (g, id) => g.person.get(id)?.name || `driver ${id}`;

/* Is the name of the row this driver's? 'yes', 'other' when it is exactly the
   name of somebody else here, 'near' when it shares a word, 'no'. A shared word
   alone proves nothing: half of the drivers share Muhammad or Khan. One column
   sorted without the others puts OUR names on other numbers, and that is what
   'other' sees. */
function nameFits(g, me, name) {
  if (!name || me.names.some((n) => nameKey(n) === nameKey(name))) return 'yes';
  if ((g.byName.get(nameKey(name)) || []).some((x) => x !== me.id)) return 'other';
  return me.names.some((n) => shareWord(n, name)) ? 'near' : 'no';
}
/** Which of our drivers a row is: { id, by, near } , { fresh: true } or { bad }. */
function whoIs(g, r) {
  if (r.person_id) {
    const p = g.person.get(r.person_id); if (!p) return { bad: `driver number ${r.person_id} is not on our records` };
    const fit = nameFits(g, p, r.name);
    if (fit === 'other' || fit === 'no') return { bad: `driver number ${p.id} is ${p.name} here. One column was sorted without the others, or the number is wrong` };
    return { id: p.id, by: 'number', near: fit === 'near' };
  }
  const on = r.phone ? holders(g, r.phone) : [];
  if (on.length > 1) return { bad: 'the mobile is on two drivers\u2019 records. Type the driver number' };
  if (on.length === 1) {
    const fit = nameFits(g, g.person.get(on[0]), r.name);
    return fit === 'yes' || fit === 'near' ? { id: on[0], by: 'mobile', near: fit === 'near' } : { bad: `the mobile is ${nameOf(g, on[0])}\u2019s here, and the row has another name. If they are one driver, type the driver number` };
  }
  /* A NAME JOINS NOBODY, here as everywhere. A row with a name and no number was
     taken for the one driver who has that name, so the wage and the account of
     a new man with the name of an old one were put on the old one's record
     (review, 2026-12-28). The mobile above is what joins. */
  const same = g.byName.get(nameKey(r.name)) || [];
  if (same.length) return { bad: `${same.length > 1 ? `${same.length} drivers here have that name, numbers ${same.join(', ')}` : `a driver here has that name, number ${same[0]}`}. Type the driver number, or add the new one with the form` };
  return { fresh: true };
}

/** Each row: what it changes on what is on record, and what is wrong with it.
    { row, person_id, is_new, name, found_by, bad, notes, changes, write }. */
export function planRows(rows, g, { leaveDay }) {
  const { today, rules } = g; const used = new Map(); const phones = new Map(); const numbers = new Map(); const out = [];
  for (const r of rows) {
    const o = { row: r.row, person_id: null, is_new: false, name: r.name || null, found_by: null, bad: [...(r.bad || [])], notes: [], changes: [], write: { facts: [] } }; out.push(o);
    if (o.bad.length) { if (r.person_id && g.person.has(r.person_id)) { o.person_id = r.person_id; o.name = nameOf(g, r.person_id); } continue; }
    const bad = (s) => o.bad.push(s); const put = (kind, from, to) => o.changes.push({ kind, label: LABEL[kind], from, to });
    const who = whoIs(g, r); if (who.bad) { bad(who.bad); continue; }
    const me = who.id ? g.person.get(who.id) : null; const w = me?.work || null;
    if (me) {
      o.person_id = me.id; o.name = me.name; o.found_by = who.by;
      if (used.has(me.id)) { bad(`${me.name} is also on row ${used.get(me.id)}`); continue; } used.set(me.id, r.row);
      if (me.company) { bad('that is the company\u2019s own account on a platform, not a driver'); continue; }
      if (me.cat?.category === 'cancelled') { bad(`${me.name} is marked as left, with ${me.cat.last_day} as the last working day. Set the category on Driver category first`); continue; }
      if (who.near) o.notes.push(`The sheet says "${r.name}". The name here stays as it is.`);
    } else {
      const k = nameKey(r.name); if (used.has(k)) { bad(`${r.name} is also on row ${used.get(k)}`); continue; } used.set(k, r.row);
      o.is_new = true; const need = [['phone', 'a mobile'], ['fleet', 'a fleet'], ['category', 'a category'], ['joined', 'a joining date']].filter(([f]) => !r[f]).map(([, t]) => t);
      if (need.length) { bad(`nobody here has that number, mobile or name, and a new driver needs ${need.length > 1 ? `${need.slice(0, -1).join(', ')} and ${need.at(-1)}` : need[0]}`); continue; }
      put('name', null, r.name);
    }
    const joined = r.joined || w?.joined || null;
    /* One of the same kind already waits on Contracts: the very same value is
       left to be answered there, another one stops the row. */
    const waiting = (kind, equal) => {
      const f = w?.waiting.find((x) => x.kind === kind); if (!f) return false;
      if (equal(f)) o.notes.push(`The same ${LABEL[kind].toLowerCase()} already waits on Contracts for a second person.`); else bad(`a ${LABEL[kind].toLowerCase()} typed on Contracts still waits for a second person. Answer that one first`);
      return true;
    };

    /* mobile */
    if (r.phone) {
      if (phones.has(r.phone)) bad(`the mobile is also on row ${phones.get(r.phone)}`); phones.set(r.phone, r.row);
      const now = me ? g.book.setNums.get(String(me.id)) || phoneFor(g.book, me.id).phone || null : null;
      if (now !== r.phone) {
        const other = holders(g, r.phone).filter((x) => x !== me?.id);
        const hrs = other.length ? null : g.hr.other(r.phone, [r.name, ...(me?.names || [])]);
        if (other.length) bad(`the mobile is also on ${nameOf(g, other[0])}\u2019s record`); else if (hrs) bad(`HR\u2019s list has this mobile for ${hrs}. If it is this driver\u2019s now, set it on the form for one driver, which asks`); else { put('phone', asMobile(now), asMobile(r.phone)); o.write.phone = r.phone; }
      }
    }
    /* fleet */
    if (r.fleet) {
      const set = w?.fleet_from === 'set' ? w.fleet_id : null;
      if (set !== r.fleet) {
        const from = r.starts_on || (set ? today : joined || today);
        put('fleet', w?.fleet_id ? `${g.fleetOf(w.fleet_id)}${set ? '' : ', read off the accounts'}` : null, `${g.fleetOf(r.fleet)}, from ${from}`); o.write.fleet = { fleet_id: r.fleet, from_day: from };
      }
    }
    /* category */
    const had = catKey(me?.cat); const plan = r.category || had; let since = me?.cat?.since || null;
    if (r.category && r.category !== had) {
      const eff = later(r.starts_on || (had ? today : joined || today), '2015-01-01');
      const v = validateChange({ person_id: 1, category: r.category === 'investor' ? 'investor' : 'company', subcategory: r.category === 'investor' ? null : r.category, effective_from: eff, new_since: r.category === 'new' ? later(joined || eff, '2015-01-01') : null }, today);
      if (v.error) bad(v.error.replace(/\.$/, '')); else {
        since = eff; o.write.category = v.row; put('category', saysCategory(had), `${saysCategory(r.category)}, from ${eff}`);
        const day91 = v.row.new_since ? addDays(v.row.new_since, NEW_DAYS) : null; if (day91 && day91 <= today) o.notes.push(`New since ${v.row.new_since}, which is over ${NEW_DAYS} days: the app moves the driver to Commissioned Driver tonight.`);
      }
    }
    if (!plan) o.notes.push('There is no category, so pay, leave and end of service do not count this driver yet.');
    const hotel = plan === 'fixed_salary'; const ours = plan !== 'investor';
    /* joining date */
    const fact = (kind, f) => o.write.facts.push({ kind, from_day: null, amount: null, sealed: null, last4: null, print: null, route_code: null, ...f });
    if (r.joined && r.joined !== w?.joined) {
      if (r.joined > addDays(today, o.is_new ? AHEAD_DAYS : 0)) bad(o.is_new ? `the joining date is more than ${AHEAD_DAYS} days ahead` : 'the joining date has not come yet');
      else if (r.joined < '1990-01-01') bad('the joining date is too long ago');
      else if (w?.paid_to && r.joined <= w.paid_to) bad(`end of service was paid up to ${w.paid_to}. The joining date is the day the driver came back, after it`);
      else if (!waiting('joined', (f) => f.day === r.joined)) {
        if (w?.joined && r.joined > w.joined) o.notes.push(`Leave and end of service earned from ${w.joined} to ${r.joined} stop counting.`);
        const f = me ? g.first.get(me.id)?.first : null; if (f && f < r.joined) o.notes.push(`There is a trip on ${f}, before that day.`);
        put('joined', w?.joined || null, r.joined); fact('joined', { from_day: r.joined });
      }
    }
    /* basic wage, or the hotel plan's salary */
    if (r.basic_wage) {
      if (!ours) bad('an investor has no basic wage here');
      else if (hotel) {
        const own = w?.hotel && w.basic?.since ? toAed(w.basic.fils) : null;
        if (own !== r.basic_wage) {
          if (me && g.waitTerm.has(me.id)) bad('a basic salary typed on Pay rules still waits for a second person. Answer that one first');
          else {
            let from = monthOf(r.starts_on || (own == null ? joined || today : today)); const start = since && monthEnd(from) < since ? monthOf(since) : from; from = later(from, start);
            const upTo = me ? g.paid.get(me.id) : null; if (upTo && from <= upTo) { from = nextMonth(upTo); o.notes.push(`${monthName(upTo)} is paid already, so the salary counts from ${monthName(from)}.`); }
            put('basic_wage', w?.hotel && w.basic ? `${aed(toAed(w.basic.fils))}${own == null ? ', everybody\u2019s on Pay rules' : ''}` : null, `${aed(r.basic_wage)}, from ${monthName(from)}`); o.write.term = { amount: r.basic_wage, from_month: from };
          }
        }
      } else {
        const now = w && !w.hotel && w.basic ? toAed(w.basic.fils) : null;
        if (now !== r.basic_wage && !waiting('basic_wage', (f) => Number(f.amount) === r.basic_wage)) { const from = r.starts_on || (now == null ? joined || today : today); put('basic_wage', now == null ? null : aed(now), `${aed(r.basic_wage)}, from ${from}`); fact('basic_wage', { from_day: from, amount: r.basic_wage }); }
      }
    }
    /* worker number and account: compared by their prints, shown by their ends */
    const numberOf = (kind, n, extra = {}) => {
      const have = kind === 'worker_no' ? w?.worker_no : w?.bank; const old = have ? g.printById.get(have.id) : null;
      if (old && old.print === n.print && (old.route_code || null) === (extra.route_code || null)) return;
      const other = (g.whose.get(`${kind}:${n.print}`) || []).filter((x) => x !== me?.id); const what = kind === 'worker_no' ? 'worker number' : 'account';
      if (other.length) { bad(`the ${what} is ${nameOf(g, other[0])}\u2019s here${kind === 'bank_account' ? '. If two drivers do share one, record it on Contracts, where it is confirmed' : ''}`); return; }
      if (numbers.has(n.print)) { bad(`the ${what} is also on row ${numbers.get(n.print)}`); return; } numbers.set(n.print, r.row);
      if (waiting(kind, (f) => { const x = g.printById.get(f.id); return x?.print === n.print && (x.route_code || null) === (extra.route_code || null); })) return;
      put(kind, have ? `ends in ${have.last4}` : null, `ends in ${n.last4}${extra.route_code ? `, bank code ${extra.route_code}` : ''}`); fact(kind, { from_day: today, ...n, ...extra });
    };
    if (r.worker_no) { if (!ours) bad('an investor has no worker number here'); else numberOf('worker_no', r.worker_no); }
    if (r.iban) {
      if (!r.route_code) bad('there is an IBAN and no bank code'); else {
        numberOf('bank_account', r.iban, { route_code: r.route_code }); if (r.same_bank === false) o.notes.push('The bank code is of another bank than the IBAN. That can be right for a payroll card.');
      }
    } else if (r.route_code && r.route_code !== w?.bank?.route_code) bad('there is a bank code and no IBAN');
    /* leave before leave was recorded here */
    for (const kind of ['leave_left', 'unpaid_before']) {
      if (r[kind] == null) continue;
      const have = kind === 'leave_left' ? w?.opening : w?.before; if (have && Number(have.days) === Number(r[kind])) continue;
      if (!joined) { bad(`${LABEL[kind].toLowerCase()} needs a joining date`); continue; }
      if (joined >= rules.record_from) { if (Number(r[kind])) bad(`the driver joined after leave was first recorded here (${rules.record_from}), so the app counts it by itself. Leave ${LABEL[kind].toLowerCase()} empty`); continue; }
      if (joined > leaveDay) { bad(`the driver joined after ${leaveDay}, the day the leave is counted to`); continue; }
      if (kind === 'unpaid_before' && r[kind] > (Date.parse(leaveDay) - Date.parse(joined)) / 864e5 + 1) { bad('that is more unpaid days than the driver had been with us'); continue; }
      if (waiting(kind, (f) => Number(f.amount) === Number(r[kind]))) continue;
      const here = (w?.absences || []).filter((a) => a.a <= leaveDay).length; if (here && kind === 'leave_left') o.notes.push(`${here} ${here === 1 ? 'line' : 'lines'} of leave recorded here ${here === 1 ? 'starts' : 'start'} on or before ${leaveDay}, taken as already in the number.`);
      put(kind, have ? `${days(have.days)}, at the end of ${have.day}` : null, `${days(r[kind])}, at the end of ${leaveDay}`); fact(kind, { from_day: leaveDay, amount: Number(r[kind]) });
    }
    if (o.bad.length) { o.changes = []; o.write = { facts: [] }; }
  }
  return out;
}

const ROW_COLS = `row_no::int AS row, person_id::int AS person_id, is_new, name, phone, fleet_id AS fleet, category, subcategory, to_char(joined, 'YYYY-MM-DD') AS joined, basic_wage::float AS basic_wage, worker_sealed, worker_last4, worker_print, iban_sealed, iban_last4, iban_print, route_code, same_bank, leave_left::float AS leave_left, unpaid_before::float AS unpaid_before, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, did`;
/** The rows of a sheet as planRows() reads them. */
export async function sheetRows(q, sheet) {
  return (await q(`SELECT ${ROW_COLS} FROM driver_sheet_row WHERE sheet_id = $1 ORDER BY row_no`, [sheet])).map((r) => ({ ...r, bad: [], category: r.category === 'company' ? r.subcategory : r.category,
    worker_no: r.worker_print ? { sealed: r.worker_sealed, last4: r.worker_last4, print: r.worker_print } : null, iban: r.iban_print ? { sealed: r.iban_sealed, last4: r.iban_last4, print: r.iban_print } : null }));
}
/** Rows as read from the file, their numbers sealed and never plain again. */
export function sealRows(rows, { seal, printOf, lastFour }) {
  const shut = (kind, v) => ({ sealed: seal(v), last4: lastFour(v), print: printOf(kind, v) });
  return rows.map((r) => ({ ...r, worker_no: r.worker_no ? shut('worker_no', r.worker_no) : null, iban: r.iban ? shut('bank_account', r.iban) : null, same_bank: r.iban && r.route_code ? sameBank(r.route_code, r.iban) : null }));
}

/** Hold the rows that change something until a second person answers. */
export async function holdSheet(tq, { name, sha, leaveDay, read, plan, rows, by }) {
  const by_row = new Map(rows.map((r) => [r.row, r])); const go = plan.filter((p) => p.changes.length); const refused = plan.filter((p) => p.bad.length);
  const [s] = await tq(`INSERT INTO driver_sheet (file_name, file_sha, leave_day, rows_read, rows_held, rows_same, refused, entered_by) VALUES ($1, $2, $3::date, $4, $5, $6, $7::jsonb, $8) RETURNING id::int AS id`,
    [name, sha, leaveDay, read, go.length, plan.length - go.length - refused.length, JSON.stringify(refused.map((p) => ({ row: p.row, name: p.name, why: p.bad.join('; ') }))), by]);
  await tq(`INSERT INTO driver_sheet_row (sheet_id, row_no, person_id, is_new, name, phone, fleet_id, category, subcategory, joined, basic_wage, worker_sealed, worker_last4, worker_print, iban_sealed, iban_last4, iban_print, route_code, same_bank, leave_left, unpaid_before, starts_on)
      SELECT $2::bigint, x.* FROM jsonb_to_recordset($1::jsonb) AS x(row_no int, person_id bigint, is_new boolean, name text, phone text, fleet_id text, category text, subcategory text, joined date, basic_wage numeric, worker_sealed text, worker_last4 text, worker_print text, iban_sealed text, iban_last4 text, iban_print text, route_code text, same_bank boolean, leave_left numeric, unpaid_before numeric, starts_on date)`,
  [JSON.stringify(go.map((p) => { const r = by_row.get(p.row); return { row_no: p.row, person_id: p.person_id, is_new: p.is_new, name: p.name, phone: r.phone, fleet_id: r.fleet, category: r.category ? (r.category === 'investor' ? 'investor' : 'company') : null, subcategory: r.category === 'investor' ? null : r.category,
    joined: r.joined, basic_wage: r.basic_wage, worker_sealed: r.worker_no?.sealed, worker_last4: r.worker_no?.last4, worker_print: r.worker_no?.print, iban_sealed: r.iban?.sealed, iban_last4: r.iban?.last4, iban_print: r.iban?.print, route_code: r.route_code, same_bank: r.same_bank ?? null, leave_left: r.leave_left, unpaid_before: r.unpaid_before, starts_on: r.starts_on }; })), s.id]);
  return s.id;
}

/* ── the writes one approved row can make ──────────────────────────────── */
/** New records, in the order given: [person ids]. */
export async function makeDrivers(tq, people, { by, how, sheet = null }) {
  if (!people.length) return [];
  const ids = (await tq(`SELECT nextval(pg_get_serial_sequence('driver', 'id'))::int AS id FROM generate_series(1, $1::int)`, [people.length])).map((r) => r.id);
  const J = JSON.stringify(people.map((p, i) => ({ id: ids[i], name: p.name, note: p.note })));
  await tq(`INSERT INTO driver (id, full_name, created_by, created_note) SELECT x.id, x.name, $2, x.note FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, name text, note text)`, [J, by]);
  await tq(`INSERT INTO driver_added (person_id, how, sheet_id, note, entered_by) SELECT x.id, $2, $3::bigint, x.note, $4 FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, note text)`, [J, how, sheet, by]);
  return ids;
}
/** The mobile HR sets: the one before it ends. [{ person_id, phone, note, shared_ok }] */
export async function setPhones(tq, rows, { by, sheet = null }) {
  if (!rows.length) return;
  await tq(`UPDATE driver_phone SET ended_by = $2, ended_at = now(), ended_why = 'Another number was set.' WHERE ended_at IS NULL AND person_id = ANY($1::bigint[])`, [rows.map((r) => r.person_id), by]);
  await tq(`INSERT INTO driver_phone (person_id, phone, shared_ok, note, sheet_id, entered_by) SELECT x.person_id, x.phone, coalesce(x.shared_ok, false), x.note, $2::bigint, $3 FROM jsonb_to_recordset($1::jsonb) AS x(person_id bigint, phone text, shared_ok boolean, note text)`, [JSON.stringify(rows), sheet, by]);
}
export async function setFleets(tq, rows, { by, sheet = null }) {
  if (rows.length) await tq(`INSERT INTO driver_fleet (person_id, fleet_id, from_day, note, sheet_id, entered_by) SELECT x.person_id, x.fleet_id, x.from_day, x.note, $2::bigint, $3 FROM jsonb_to_recordset($1::jsonb) AS x(person_id bigint, fleet_id text, from_day date, note text)`, [JSON.stringify(rows), sheet, by]);
}
export async function setCategories(tq, rows, { by }) {
  if (rows.length) await tq(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, new_since, note, source, set_by) SELECT x.person_id, x.category, x.subcategory, x.effective_from, x.new_since, x.note, 'manual', $2 FROM jsonb_to_recordset($1::jsonb) AS x(person_id bigint, category text, subcategory text, effective_from date, new_since date, note text)`, [JSON.stringify(rows), by]);
}
/** Everybody who may be held by another form's save, held in one order. */
export const lockPeople = (tq, ids) => (ids.length ? tq(`SELECT pg_advisory_xact_lock(hashtext(k)) FROM (SELECT DISTINCT p || x::text AS k FROM unnest($1::bigint[]) AS x, unnest(ARRAY['driver_ledger:', 'work:']) AS p ORDER BY 1) s`, [ids]) : null);

/** Every row of an approved sheet, written at once under both names. */
export async function applySheet(tq, sheet, { by, today }) {
  const rows = await sheetRows(tq, sheet.id); await lockPeople(tq, [...new Set(rows.map((r) => r.person_id).filter(Boolean))]);
  const g = await sheetGround(tq, { today }); const plan = planRows(rows, g, { leaveDay: sheet.leave_day });
  const wrong = plan.filter((p) => p.bad.length);
  if (wrong.length) clash(`${wrong.length === 1 ? 'One row no longer fits' : `${wrong.length} rows no longer fit`} what is on record, so nothing was approved. Row ${wrong[0].row}, ${wrong[0].name}: ${wrong[0].bad[0]}. Turn the sheet down and load it again.`, { refused: wrong.map((p) => ({ row: p.row, name: p.name, why: p.bad.join('; ') })) });
  const from = (p) => `From the driver sheet, row ${p.row}. Approved by ${by}.`; const typed = sheet.entered_by;
  const made = await makeDrivers(tq, plan.filter((p) => p.is_new).map((p) => ({ name: p.name, note: from(p) })), { by: typed, how: 'sheet', sheet: sheet.id });
  plan.filter((p) => p.is_new).forEach((p, i) => { p.person_id = made[i]; });
  const pick = (f) => plan.flatMap((p) => { const x = f(p); return x ? [{ person_id: p.person_id, note: from(p), ...x }] : []; });
  await setPhones(tq, pick((p) => (p.write.phone ? { phone: p.write.phone } : null)), { by: typed, sheet: sheet.id });
  await setFleets(tq, pick((p) => p.write.fleet), { by: typed, sheet: sheet.id });
  await setCategories(tq, pick((p) => (p.write.category ? { ...p.write.category, note: from(p) } : null)), { by: typed });
  const facts = plan.flatMap((p) => p.write.facts.map((f) => ({ person_id: p.person_id, note: from(p), ...f })));
  if (facts.length) await tq(`INSERT INTO work_fact (person_id, kind, from_day, amount, sealed, last4, print, route_code, note, entered_by, entered_at, approved_by, approved_at)
      SELECT x.person_id, x.kind, x.from_day, x.amount, x.sealed, x.last4, x.print, x.route_code, x.note, $2, $3::timestamptz, $4, now() FROM jsonb_to_recordset($1::jsonb) AS x(person_id bigint, kind text, from_day date, amount numeric, sealed text, last4 text, print text, route_code text, note text)`, [JSON.stringify(facts), typed, sheet.entered_at, by]);
  const terms = pick((p) => p.write.term);
  if (terms.length) await tq(`INSERT INTO pay_person_term (person_id, kind, amount, from_month, note, entered_by, entered_at, approved_by, approved_at)
      SELECT x.person_id, 'basic_salary', x.amount, x.from_month, x.note, $2, $3::timestamptz, $4, now() FROM jsonb_to_recordset($1::jsonb) AS x(person_id bigint, amount numeric, from_month date, note text)`, [JSON.stringify(terms), typed, sheet.entered_at, by]);
  await tq(`UPDATE driver_sheet_row r SET person_id = x.person_id, did = x.did FROM jsonb_to_recordset($1::jsonb) AS x(row_no int, person_id bigint, did jsonb) WHERE r.sheet_id = $2 AND r.row_no = x.row_no`,
    [JSON.stringify(plan.map((p) => ({ row_no: p.row, person_id: p.person_id, did: p.changes }))), sheet.id]);
  return { drivers: plan.length, made: made.length, facts: facts.length + terms.length, plan };
}

/* ── the file HR fills in ──────────────────────────────────────────────── */
/** Everybody who drives for us now, with what is already known, and those only
    the HR export knows. [{ person_id, name, phone, fleet, category, … }] */
export async function currentDrivers(q, g) {
  const out = []; const since = addDays(g.today, -60);
  for (const p of g.person.values()) {
    if (p.company || p.cat?.category === 'cancelled') continue;
    if (!p.cat && !g.added.has(p.id) && !((g.first.get(p.id)?.last || '') >= since)) continue;
    const w = p.work; const own = w?.hotel ? (w.basic?.since ? w.basic : null) : w?.basic;
    out.push({ person_id: p.id, name: p.name, phone: phoneFor(g.book, p.id).phone || null, fleet: w?.fleet_id || null, category: catKey(p.cat), joined: w?.joined || null, basic_wage: own ? toAed(own.fils) : null, worker_last4: w?.worker_no?.last4 || null, iban_last4: w?.bank?.last4 || null, route_code: w?.bank?.route_code || null, leave_left: w?.opening?.days ?? null, unpaid_before: w?.before?.days ?? null });
  }
  /* On HR's list with no account and no record here: hired, not started. */
  for (const r of await q(`SELECT fleet_id, full_name AS name, phone FROM hr_roster_row WHERE match_basis = 'none' AND coalesce(btrim(full_name), '') <> '' AND upload_id = (SELECT id FROM hr_roster_upload ORDER BY export_date DESC, id DESC LIMIT 1) ORDER BY full_name`)) {
    const who = whoIs(g, { name: r.name, phone: uaeMobile(r.phone) }); if (who.fresh) out.push({ person_id: null, name: r.name, phone: r.phone, fleet: r.fleet_id, category: null });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
