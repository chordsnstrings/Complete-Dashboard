/* WHO THERE IS, for a form that must name a driver; and people as records of
   their own, before any platform knows them.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. The defect that opened this file: every
   form in the product picked its driver from GET /api/ledger/people, which is
   about driver CASH. Tried as each role on a practice copy, the Leave form was
   empty for the HR officer, the Handover form for Operations and the Technician,
   and "It was another driver" for Operations and Safety. Each of them may SAVE
   that form and none of them could, because a list of names asked for the right
   to see money. The accounts page keeps its own list (it carries the cash rule);
   a form that needs a name reads this one, which carries a name and a number.

   THE REST OF THE FILE is people as records of our own (sql/schema_v181.sql):

     GET  /api/people/added            drivers somebody typed, and whether an
                                       account has come for them
     POST /api/people/driver           a driver before the first trip
     GET  /api/people/one?person=      the mobile, the fleet and the accounts of
                                       one driver, each with its history
     POST /api/people/phone            the mobile HR sets, or takes back
     POST /api/people/fleet            the fleet from a day; /undo takes one back
     POST /api/people/account          "this account is not theirs"
     POST /api/people/account/answer   a second person agrees or not
     GET  /api/export/driver-sheet.xlsx  every current driver, what is known
     POST /api/people/sheet            that file, filled: columns, check, save
     GET  /api/people/sheet            the sheets, and the rows of one   GATED
     POST /api/people/sheet/answer     one second person, for all of it

   WHO MUST BE SIGNED IN. A category, a wage and an account number are kept under
   the name of a person who signed in, today as before (api/driver_category_routes.js,
   api/pay_gate.js), so the sheet asks for it whole and the add form asks for it
   when a category is given. A name, a mobile and a fleet can still be typed by a
   visitor who chooses his name while signing in is optional.

   The answers never repeat an account or a worker number. */
import express from 'express';
import { dubaiIso } from '../src/util.js';
import { uaeMobile } from '../src/smsala.js';
import { loadPhoneBook, phoneFor, HOLD_WHY } from '../src/driver_sms.js';
import { validateChange } from '../src/driver_category.js';
import { readTable, fingerprint, MAX_STATEMENT } from '../src/salik_statement.js';
import { SHEET_FIELDS, CATEGORY_WORDS, proposeColumns, readDriverRows } from '../src/driver_sheet.js';
import { workRules, readWork } from '../src/pay/work.js';
import { lastFour } from '../src/pay/iban.js';
import { Workbook } from '../src/xlsx_write.js';
import { seal } from './access/crypto.js';
import { stampWorkbook, exportStamp } from './access/watermark.js';
import { payForms, personOf, audit, no, shut, missing, clash, blank, text, reason, day, id, LONG_NUMBER, isDay } from './pay_form.js';
import { payGate, bankGate, practice, BANK_WHY, BANK_WHEN } from './pay_gate.js';
import { categoriserOf } from './driver_category_routes.js';
import { printOf } from './work_routes.js';
import { fleetNames } from './cost_statement.js';
import { mergedIds } from './identity_map.js';
import { maskValue } from './public/access_model.js';
import { clearIdentityLinkCache } from './identity_links.js';
import { personNames } from './person_names.js';
import { personMap, clearPersonMapCache } from './person_map.js';
import { sheetGround, planRows, sheetRows, sealRows, holdSheet, applySheet, currentDrivers, hrNumbers, makeDrivers, setPhones, setFleets, setCategories, lockPeople, nameKey, saysCategory, catKey, AHEAD_DAYS } from './people_sheet.js';
import { refuseOwn } from './access/actor.js';
import { inFleetSql } from '../src/person_fleet.js';

const one = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Everybody with a name, for choosing one: { person_id, name }. With a fleet,
    the drivers of that fleet: the one HR set for them, else their accounts
    (src/person_fleet.js). */
export async function peopleNames(q, { fleet = null, today = dubaiIso() } = {}) {
  const map = await personMap(q);
  if (!map.ok) return null;
  const keep = fleet ? new Set((await q(`SELECT d.id::int AS id FROM driver d WHERE ${inFleetSql('d.id', '$2', '$1')}`, [fleet, today])).map((r) => r.id)) : null;
  return [...map.person.values()].filter((p) => p.name && (!keep || keep.has(p.person_id)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map((p) => ({ person_id: p.person_id, name: p.name }));
}

const SHEET_BODY = express.raw({ type: ['text/csv', 'application/vnd.ms-excel', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], limit: MAX_STATEMENT });
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`; const onDay = (c) => ymd(`(${c} AT TIME ZONE 'Asia/Dubai')`);
const some = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' }; const platformName = (p) => PLATFORM[p] || String(p)[0].toUpperCase() + String(p).slice(1);
const plainNote = (v, ask) => { const s = reason(v, ask); if (LONG_NUMBER.test(s)) no('The note holds a long number. A note is shown whole to everybody who can open the page.'); return s; };

/** Drivers we have now, with no mobile a text or a sign-in code could go to. */
export async function withoutMobile(q, { today }) {
  const rows = await q(`SELECT person_id::text AS id FROM (SELECT DISTINCT ON (person_id) person_id, category FROM driver_category_change WHERE effective_from <= $1::date ORDER BY person_id, effective_from DESC, set_at DESC, id DESC) c WHERE category <> 'cancelled'`, [today]);
  if (!rows.length) return []; const book = await loadPhoneBook(q);
  return rows.map((r) => ({ person_id: Number(r.id), hold: phoneFor(book, r.id).hold || null })).filter((r) => ['no_number', 'no_account'].includes(r.hold));
}
/** Drivers somebody typed: whether an account has come for each. */
export const addedDrivers = (q) => q(`SELECT DISTINCT ON (a.person_id) a.person_id::int AS person_id, d.full_name AS name, a.how, a.entered_by, ${onDay('a.entered_at')} AS entered_on,
      (SELECT count(*)::int FROM driver_platform_id p WHERE p.driver_id = a.person_id AND p.detached_at IS NULL) AS accounts,
      (SELECT min(p.external_id) FROM driver_platform_id p WHERE p.driver_id = a.person_id AND p.detached_at IS NULL) AS ext_id,
      (SELECT f.phone FROM driver_phone f WHERE f.person_id = a.person_id AND f.ended_at IS NULL) AS phone,
      (SELECT f.fleet_id FROM driver_fleet f WHERE f.person_id = a.person_id AND f.undone_at IS NULL ORDER BY f.from_day DESC, f.id DESC LIMIT 1) AS fleet_id,
      (SELECT jsonb_build_object('category', c.category, 'subcategory', c.subcategory, 'since', ${ymd('c.effective_from')}) FROM driver_category_change c WHERE c.person_id = a.person_id ORDER BY c.effective_from DESC, c.set_at DESC, c.id DESC LIMIT 1) AS cat,
      (SELECT array_agg(e.platform ORDER BY e.platform) FROM driver_expected_account e WHERE e.person_id = a.person_id) AS expected
    FROM driver_added a JOIN driver d ON d.id = a.person_id WHERE a.how <> 'account' ORDER BY a.person_id, a.id DESC`);

export function peopleRoutes(app, { q, wrap, tx }) {
  app.get('/api/people/names', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const people = await peopleNames(q, { fleet: one(req.query.fleet) });
    /* A list that could not be read is not a company with nobody in it. */
    if (!people) return res.status(503).json({ people: [], error: 'The list of drivers could not be read just now. Try again in a minute.' });
    return res.json({ people });
  }));
  if (!tx) return;
  const { read, gated, write } = payForms({ q, wrap, tx, unique: {
    driver_phone_one_number: 'Somebody saved that mobile for another driver a moment ago.', driver_phone_one_person: 'Somebody set this driver\u2019s mobile a moment ago. Look again.',
    driver_sheet_one_waits: 'Another driver sheet already waits for a second person. Answer that one first.', driver_account_split_one_waits: 'That account already waits for a second person.',
    driver_expected_account_one: 'That account id was already typed for another driver.' } });
  const today = () => dubaiIso();
  const fleetsOf = async (rq) => { const f = await fleetNames(rq); return (await rq(`SELECT id FROM fleet ORDER BY id`)).map((r) => ({ id: r.id, name: f(r.id) })); };
  const aFleet = async (tq, v) => { const list = await fleetsOf(tq); const f = list.find((x) => x.id === String(v || '')); if (!f) no(`Choose the fleet: ${list.map((x) => x.name).join(' or ')}.`); return f; };
  const settled = (dry) => { if (!dry) { clearPersonMapCache(); clearIdentityLinkCache(); } };
  /* One save at a time where a name or a number must be new. */
  const alone = (tq) => tq(`SELECT pg_advisory_xact_lock(hashtext('people:one-at-a-time'))`);
  const signed = (req, what) => { if (req.fm?.kind === 'user' || practice()) return; shut(`Sign in to ${what}: it sets categories and wages, and each is kept under the name of the person who did it.`); };
  const mayCategorise = (req) => { if (practice() && req.fm?.kind !== 'user') return true; return !categoriserOf(req).status; };
  const holdersOf = (book, phone, me = null) => [...(book.owners.get(phone) || [])].filter((o) => o.startsWith('p:') && o !== `p:${me}`).map((o) => Number(o.slice(2)));
  const calledOf = async (rq, pid) => (await personNames(rq)).of(pid) || (await rq(`SELECT full_name FROM driver WHERE id = $1`, [pid]))[0]?.full_name || `driver ${pid}`;

  /* ── a driver before the first trip ────────────────────────────────── */
  app.get('/api/people/added', read(async (req) => {
    const fleetOf = await fleetNames(q); const rows = await addedDrivers(q); const now = today(); const called = (await personNames(q)).of;
    /* Who cannot be reached: "104 drivers have no mobile" on the to-do list opened one of them and named no other. */
    const mute = (await withoutMobile(q, { today: now })).map((r) => ({ person_id: r.person_id, name: called(r.person_id) || `driver ${r.person_id}`, why: HOLD_WHY[r.hold] })).sort((a, b) => a.name.localeCompare(b.name));
    return { today: now, ahead_days: AHEAD_DAYS, fleets: await fleetsOf(q), no_mobile: mute, may_categorise: mayCategorise(req), categories: Object.entries(CATEGORY_WORDS).map(([code, label]) => ({ code, label })),
      splits: await Promise.all((await q(`SELECT id::int AS id, platform, external_id, from_person::int AS from_person, to_person::int AS to_person, why, entered_by, ${onDay('entered_at')} AS entered_on FROM driver_account_split WHERE approved_by IS NULL AND refused_by IS NULL ORDER BY id`)).map(async (s) => ({ ...s, platform_name: platformName(s.platform), from_name: await calledOf(q, s.from_person), to_name: s.to_person ? await calledOf(q, s.to_person) : null, state: 'waiting' }))),
      people: rows.map((r) => ({ person_id: r.person_id, ext_id: r.ext_id, name: r.name, phone: r.phone, fleet_name: r.fleet_id ? fleetOf(r.fleet_id) : null, category: saysCategory(catKey(r.cat)), since: r.cat?.since || null, accounts: r.accounts, expected: (r.expected || []).map(platformName), how: r.how, entered_by: r.entered_by, entered_on: r.entered_on }))
        .sort((a, b) => (a.accounts > 0) - (b.accounts > 0) || (a.entered_on < b.entered_on ? 1 : -1) || a.name.localeCompare(b.name)) };
  }));

  app.post('/api/people/driver', write(async (tq, b, by, { dry, ip, req }) => {
    const name = text(b.name, 'The name', 120)?.replace(/\s+/g, ' '); if (!name || nameKey(name).length < 3) no('Type the full name, as on the Emirates ID.'); if (/\d/.test(name)) no('A name has no digits.');
    const phone = blank(b.phone) ? null : uaeMobile(b.phone); if (!blank(b.phone) && !phone) no('That is not a UAE mobile number. It looks like 050 000 0000.');
    const ids = ['uber', 'bolt', 'yango'].map((p) => [p, text(b[`${p}_id`], `The ${platformName(p)} id`, 80)]).filter(([, v]) => v);
    if (!phone && !ids.length) no('Type a mobile or a platform id. It is how the app knows the driver when the first trip comes.');
    const fleet = await aFleet(tq, b.fleet_id); const joined = day(b.joined, 'The joining date'); const now = today();
    if (joined > addDays(now, AHEAD_DAYS)) no(`That is more than ${AHEAD_DAYS} days ahead. Check the date.`); if (joined < '1990-01-01') no('That date is too long ago. Check the year.');
    let cat = null;
    if (!blank(b.category)) {
      if (!mayCategorise(req)) { const w = categoriserOf(req); shut(w.detail); }
      if (!Object.hasOwn(CATEGORY_WORDS, b.category)) no('Choose the category.'); const eff = joined < '2015-01-01' ? '2015-01-01' : joined;
      const v = validateChange({ person_id: 1, category: b.category === 'investor' ? 'investor' : 'company', subcategory: b.category === 'investor' ? null : b.category, effective_from: eff, new_since: b.category === 'new' ? eff : null }, now); if (v.error) no(v.error); cat = v.row;
    }
    await alone(tq); const book = await loadPhoneBook(tq); const checks = [];
    if (phone) {
      const has = holdersOf(book, phone); if (has.length) { const n = await calledOf(tq, has[0]); clash(`That mobile is on ${n}\u2019s record already. If this is the same driver, open that record. A second one would split the trips and the money.`, { person_id: has[0], name: n }); }
      const hrs = (await hrNumbers(tq)).other(phone, [name]);
      if (hrs && b.hr_ok !== true) clash(`HR\u2019s list has that mobile for ${hrs}. If that is the same person, or the number is ${name}\u2019s now, say so. The first account that comes with this mobile goes to this record.`, { hr_name: true, name: hrs });
      checks.push(hrs ? { ok: false, text: `HR\u2019s list has this mobile for ${hrs}.` } : { ok: true, text: 'No other driver has this mobile, here or on HR\u2019s list.' });
    }
    for (const [p, v] of ids) {
      const [m] = await tq(`SELECT driver_id::int AS id FROM driver_platform_id WHERE platform = $1 AND lower(external_id) = lower($2) AND detached_at IS NULL`, [p, v]);
      if (m) { const n = await calledOf(tq, m.id); clash(`That ${platformName(p)} account is on ${n}\u2019s record already. Open that record.`, { person_id: m.id, name: n }); }
    }
    const names = await personNames(tq); const twins = (await tq(`SELECT id::int AS id, full_name AS name FROM driver`)).filter((p) => nameKey(p.name) === nameKey(name) || nameKey(names.of(p.id)) === nameKey(name));
    if (twins.length && b.same_name !== true) clash(`${twins[0].name} is here already, as driver number ${twins[0].id}. If this is another person with the same name, say so.`, { same_name: true, person_id: twins[0].id, name: twins[0].name });
    checks.push(twins.length ? { ok: false, text: `Another driver has the same name: number ${twins.map((t) => t.id).join(', ')}.` } : { ok: true, text: 'Nobody here has this name.' });
    const why = b.note ? plainNote(b.note, 'The note') : null; const from = why || 'Added before the first trip';
    const [pid] = await makeDrivers(tq, [{ name, note: from }], { by, how: 'form' });
    if (phone) await setPhones(tq, [{ person_id: pid, phone, note: from }], { by }); await setFleets(tq, [{ person_id: pid, fleet_id: fleet.id, from_day: joined, note: from }], { by });
    for (const [p, v] of ids) await tq(`INSERT INTO driver_expected_account (person_id, platform, external_id, entered_by) VALUES ($1, $2, $3, $4)`, [pid, p, v, by]);
    if (cat) await setCategories(tq, [{ person_id: pid, ...cat, note: from }], { by });
    const gate = await payGate(tq, req); let contract = false;
    if (cat?.category === 'company' && gate.shown && (req.fm?.kind === 'user' || practice())) { await tq(`INSERT INTO work_fact (person_id, kind, from_day, note, entered_by) VALUES ($1, 'joined', $2::date, $3, $4)`, [pid, joined, from, by]); contract = true; }
    checks.push(contract ? { ok: true, text: 'The joining date goes to Contracts and counts there once a second person approves it.' } : { ok: false, text: cat?.category === 'investor' ? 'An investor has no contract here, so the joining date is kept as the day the fleet starts.' : 'The joining date is kept as the day the fleet starts. It is not on Contracts yet.' });
    if (!cat) checks.push({ ok: false, text: 'There is no category, so pay and leave do not count this driver yet. Set it on Driver category.' });
    await audit(tq, { by, ip, action: 'driver_added', person: pid, why: from, payload: { fleet: fleet.id, joined, category: cat ? catKey(cat) : null, platforms: ids.map(([p]) => p) } }); settled(dry);
    return { person_id: dry ? null : pid, checks, sentence: `${name}: ${cat ? `${saysCategory(catKey(cat))}, ` : ''}${fleet.name}, from ${joined}. ${phone ? 'When the first account comes in with this mobile, the app joins it to this record.' : `When ${ids.map(([p]) => platformName(p)).join(' or ')} sends that account, the app joins it to this record.`}` };
  }));

  /* ── the mobile, the fleet and the accounts of one driver ──────────── */
  app.get('/api/people/one', read(async (req) => {
    const p = await personOf(q, req.query.person); const now = today(); const fleetOf = await fleetNames(q);
    const [book, name, phones, fleets, accounts, splits, seen] = await Promise.all([loadPhoneBook(q), calledOf(q, p.id),
      q(`SELECT id::int AS id, phone, note, shared_ok, entered_by, ${onDay('entered_at')} AS entered_on, ended_by, ${onDay('ended_at')} AS ended_on, ended_why FROM driver_phone WHERE person_id = $1 ORDER BY id DESC`, [p.id]),
      q(`SELECT id::int AS id, fleet_id, ${ymd('from_day')} AS from_day, note, entered_by, ${onDay('entered_at')} AS entered_on, undone_by, ${onDay('undone_at')} AS undone_on, undone_why FROM driver_fleet WHERE person_id = $1 ORDER BY undone_at IS NOT NULL, from_day DESC, id DESC`, [p.id]),
      q(`SELECT m.platform, m.external_id, coalesce(m.display_name, l.driver_name) AS name, m.basis, ${onDay('m.linked_at')} AS joined_on, l.lifetime::int AS trips, ${onDay('l.last_ever')} AS last_trip FROM driver_platform_id m LEFT JOIN driver_lifetime l ON l.driver_ext_id = m.external_id WHERE m.driver_id = $1 AND m.detached_at IS NULL ORDER BY m.platform, m.external_id`, [p.id]),
      q(`SELECT s.id::int AS id, s.platform, s.external_id, s.from_person::int AS from_person, s.to_person::int AS to_person, s.why, s.entered_by, ${onDay('s.entered_at')} AS entered_on, s.approved_by, ${onDay('s.approved_at')} AS approved_on, s.refused_by, s.refused_why FROM driver_account_split s WHERE s.from_person = $1 OR s.to_person = $1 ORDER BY s.id DESC`, [p.id]),
      q(`SELECT fleet_id FROM pay_estimate_day WHERE person_id = $1 AND fleet_id IS NOT NULL ORDER BY month DESC, day DESC LIMIT 1`, [p.id])]);
    const ph = phoneFor(book, p.id); const set = phones.find((x) => !x.ended_by) || null; const cur = fleets.find((f) => !f.undone_by && f.from_day <= now) || null;
    const SOURCE = { set: 'set by HR', uber: 'from Uber', hr: 'from the HR export' };
    return { today: now, person_id: p.id, name, fleets_list: await fleetsOf(q),
      phone: { phone: ph.phone || null, source: ph.phone ? SOURCE[ph.source] : null, set: set?.id || null, why_not: ph.hold ? HOLD_WHY[ph.hold] || 'It is not certain whose number it is.' : null },
      phones: phones.map((x) => ({ ...x, state: x.ended_by ? 'ended' : 'in use' })),
      fleet: cur ? { name: fleetOf(cur.fleet_id), since: cur.from_day, by: 'set' } : seen.length ? { name: fleetOf(seen[0].fleet_id), since: null, by: 'accounts' } : null,
      fleets: fleets.map((f) => ({ ...f, name: fleetOf(f.fleet_id), state: f.undone_by ? 'taken back' : f.id === cur?.id ? 'in force' : f.from_day > now ? 'starts later' : 'earlier' })),
      accounts: accounts.map((a) => ({ ...a, platform_name: platformName(a.platform), trips: a.trips ?? 0, waiting: splits.some((s) => s.platform === a.platform && s.external_id === a.external_id && !s.approved_by && !s.refused_by) })),
      splits: await Promise.all(splits.map(async (s) => ({ ...s, platform_name: platformName(s.platform), from_name: s.from_person === p.id ? name : await calledOf(q, s.from_person), to_name: s.to_person ? (s.to_person === p.id ? name : await calledOf(q, s.to_person)) : null, state: s.refused_by ? 'turned down' : s.approved_by ? 'agreed' : 'waiting' }))) };
  }));

  app.post('/api/people/phone', write(async (tq, b, by, { dry, ip }) => {
    const p = await personOf(tq, b.person_id); const name = await calledOf(tq, p.id); await alone(tq);
    const [now] = await tq(`SELECT id::int AS id, phone FROM driver_phone WHERE person_id = $1 AND ended_at IS NULL FOR UPDATE`, [p.id]); const book = await loadPhoneBook(tq);
    if (b.remove === true) {
      if (!now) clash('No mobile was set here, so there is none to take back.'); const why = plainNote(b.note, 'Say why it is taken back.');
      await tq(`UPDATE driver_phone SET ended_by = $2, ended_at = now(), ended_why = $3 WHERE id = $1`, [now.id, by, why]); await audit(tq, { by, ip, action: 'driver_phone', person: p.id, why, payload: { taken_back: now.id } });
      const then = phoneFor(await loadPhoneBook(tq), p.id); return { sentence: `Taken back. Texts and the sign-in code for ${name} ${then.phone ? `go to the number ${then.source === 'uber' ? 'Uber has' : 'in the HR export'} again` : 'have no number to go to now'}.` };
    }
    const phone = uaeMobile(b.phone); if (!phone) no('That is not a UAE mobile number. It looks like 050 000 0000.');
    const note = plainNote(b.note, 'Say where the number comes from, such as a call or the driver\u2019s own message.');
    if (now?.phone === phone) clash('That is the number already set here.');
    const [taken] = await tq(`SELECT person_id::int AS id FROM driver_phone WHERE phone = $1 AND ended_at IS NULL AND person_id <> $2`, [phone, p.id]);
    if (taken) { const n = await calledOf(tq, taken.id); clash(`That mobile was set here for ${n}. Take it back there first, or join the two records if they are one driver.`, { person_id: taken.id, name: n }); }
    const other = holdersOf(book, phone, p.id); const checks = []; const was = phoneFor(book, p.id);
    if (other.length && b.shared_ok !== true) { const n = await calledOf(tq, other[0]); clash(`A platform has that mobile for ${n}. If they are one driver, join the records. If the number is ${name}\u2019s now, say so: texts for ${n} then stop until another number is set there.`, { same_number: true, person_id: other[0], name: n }); }
    const [d] = await tq(`SELECT full_name FROM driver WHERE id = $1`, [p.id]); const hrs = other.length ? null : (await hrNumbers(tq)).other(phone, [name, d?.full_name].filter(Boolean));
    if (hrs && b.hr_ok !== true) clash(`HR\u2019s list has that mobile for ${hrs}. If that is the same person, or the number is ${name}\u2019s now, say so.`, { hr_name: true, name: hrs });
    if (hrs) checks.push({ ok: false, text: `HR\u2019s list has this mobile for ${hrs}.` });
    if (other.length) checks.push({ ok: false, text: `${await calledOf(tq, other[0])} gets no text until another number is set for them.` });
    checks.push({ ok: true, text: was.phone && was.phone !== phone ? 'A driver signed in on the old number is signed out and asks for a new code.' : 'It is used before the numbers of Uber and the HR export.' });
    await setPhones(tq, [{ person_id: p.id, phone, note, shared_ok: other.length > 0 }], { by }); await audit(tq, { by, ip, action: 'driver_phone', person: p.id, why: note, payload: { ends: phone.slice(-2), shared: other.length > 0 } });
    return { checks, id: dry ? null : p.id, sentence: `${name}: texts and the sign-in code go to 0${phone.slice(3, 5)} ${phone.slice(5, 8)} ${phone.slice(8)} from now on.` };
  }));

  app.post('/api/people/fleet', write(async (tq, b, by, { dry, ip }) => {
    const p = await personOf(tq, b.person_id); const name = await calledOf(tq, p.id); const fleet = await aFleet(tq, b.fleet_id); const from = day(b.from_day, 'The day it starts'); const now = today();
    if (from > addDays(now, 366)) no('That is more than a year ahead. Check the year.'); if (from < '1990-01-01') no('That date is too long ago. Check the year.');
    const note = plainNote(b.note, 'Say where it is written, such as the contract.'); await lockPeople(tq, [p.id]);
    const [cur] = await tq(`SELECT fleet_id, ${ymd('from_day')} AS from_day FROM driver_fleet WHERE person_id = $1 AND undone_at IS NULL AND from_day <= $2::date ORDER BY from_day DESC, id DESC LIMIT 1`, [p.id, from]);
    if (cur?.fleet_id === fleet.id) clash(`${name} is with ${fleet.name} from ${cur.from_day} already.`);
    const [r] = await tq(`INSERT INTO driver_fleet (person_id, fleet_id, from_day, note, entered_by) VALUES ($1, $2, $3::date, $4, $5) RETURNING id::int AS id`, [p.id, fleet.id, from, note, by]);
    await audit(tq, { by, ip, action: 'driver_fleet', person: p.id, why: note, payload: { fleet: fleet.id, from } });
    return { id: dry ? null : r.id, checks: [{ ok: true, text: 'Trips and cars stay in the fleet that collected them. This is the fleet the driver works for.' }], sentence: `${name} works for ${fleet.name} from ${from}. Contracts, Leave, End of service and Driver category use it.` };
  }));
  app.post('/api/people/fleet/undo', write(async (tq, b, by, { ip }) => {
    const [r] = await tq(`SELECT id::int AS id, person_id::int AS person_id, undone_by FROM driver_fleet WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That line')]); if (!r) missing('There is no such line.'); if (r.undone_by) clash('That was already taken back.');
    const why = plainNote(b.why, 'Say why it is taken back.'); await tq(`UPDATE driver_fleet SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [r.id, by, why]); await audit(tq, { by, ip, action: 'driver_fleet', person: r.person_id, why, payload: { taken_back: r.id } });
    return { sentence: 'Taken back. It stays in the history with your name.' };
  }));

  /* ── this account is not theirs ────────────────────────────────────── */
  /* What goes and what stays, read the same way when it is asked and when it is
     approved. Nothing typed on the driver's account moves: which of two people a
     hand-in was from is not something the app can know. */
  const splitWords = async (tq, { platform, external_id, from }) => {
    const [t] = await tq(`SELECT coalesce(sum(completed), 0)::int AS trips, ${ymd('min(day) FILTER (WHERE completed > 0)')} AS first, ${ymd('max(day) FILTER (WHERE completed > 0)')} AS last FROM driver_day WHERE driver_ext_id = $1`, [external_id]);
    const [l] = await tq(`SELECT count(*)::int AS lines, coalesce(sum(amount), 0)::float AS total, count(*) FILTER (WHERE acct_ext_id = $2 AND coalesce(acct_platform, $3) = $3)::int AS through FROM driver_ledger_standing WHERE person_id = $1`, [from, external_id, platform]);
    const [c] = await tq(`SELECT count(*)::int AS n FROM cost_entry WHERE person_id = $1`, [from]);
    return { trips: t.trips, first: t.first, last: t.last, lines: l.lines, lines_total: l.lines ? l.total : null, through: l.through, costs: c.n };
  };
  const tellSplit = (m, { was, to }) => [
    { ok: true, text: m.trips ? `${some(m.trips, 'completed trip')}, ${m.first} to ${m.last}, go with the account to ${to}. Their fares and the cash of them are counted there from now on, for past months too.` : 'The account has no completed trip.' },
    m.lines ? { ok: false, text: `${some(m.lines, 'line')} on the driver\u2019s account ${m.lines === 1 ? 'stays' : 'stay'} with ${was}: hand-ins, advances and pay typed by a person. No money moves.` } : { ok: true, text: `No money is typed on ${was}\u2019s account, so none moves.` },
    ...(m.through ? [{ ok: false, text: `${some(m.through, 'of those lines was', 'of those lines were')} typed from this very account. If one belongs to the other person, undo it and type it again there.` }] : []),
    ...(m.costs ? [{ ok: true, text: `${some(m.costs, 'cost')} against ${was} ${m.costs === 1 ? 'stays' : 'stay'} there.` }] : []),
    { ok: true, text: 'The app does not join these two again by a phone number or a link. "Join these records" still can, on purpose.' }];
  const accountOf = async (tq, platform, ext) => {
    const [a] = await tq(`SELECT m.platform, m.external_id, m.driver_id::int AS person_id, m.display_name FROM driver_platform_id m WHERE m.platform = $1 AND m.external_id = $2 AND m.detached_at IS NULL FOR UPDATE`, [String(platform || ''), String(ext || '')]);
    if (!a || !a.person_id) missing('That account is on nobody\u2019s record.');
    const stay = (await tq(`SELECT external_id FROM driver_platform_id WHERE driver_id = $1 AND detached_at IS NULL AND NOT (platform = $2 AND external_id = $3) ORDER BY 1`, [a.person_id, a.platform, a.external_id])).map((r) => r.external_id);
    if (!stay.length) { const [x] = await tq(`SELECT EXISTS (SELECT 1 FROM driver_added WHERE person_id = $1) OR EXISTS (SELECT 1 FROM work_fact WHERE person_id = $1) OR EXISTS (SELECT 1 FROM driver_category_change WHERE person_id = $1) AS typed`, [a.person_id]); if (!x.typed) no('It is the only account on this record, so there is nobody else for it to be apart from.'); }
    /* The reviewed list is changed by the app's builder, with the evidence. */
    const tied = (mergedIds(a.external_id) || []).filter((x) => x !== a.external_id && stay.includes(x));
    if (tied.length) no('The app\u2019s reviewed list of drivers says this account and another one on this record are one person. That list is not changed from here: ask the app\u2019s builder, and say what shows they are two.');
    return { ...a, stay };
  };
  app.post('/api/people/account', write(async (tq, b, by, { dry, ip }) => {
    const a = await accountOf(tq, b.platform, b.external_id); const was = await calledOf(tq, a.person_id); const why = plainNote(b.why, 'Say what shows the account is somebody else\u2019s.');
    const to = blank(b.to_person) ? null : await personOf(tq, b.to_person); if (to?.id === a.person_id) no('That is the record the account is on now.');
    const [w] = await tq(`SELECT id FROM driver_account_split WHERE platform = $1 AND external_id = $2 AND approved_by IS NULL AND refused_by IS NULL`, [a.platform, a.external_id]); if (w) clash('That account already waits for a second person.');
    const money = await splitWords(tq, { ...a, from: a.person_id }); const toName = to ? await calledOf(tq, to.id) : null;
    const [r] = await tq(`INSERT INTO driver_account_split (platform, external_id, from_person, to_person, why, entered_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::int AS id`, [a.platform, a.external_id, a.person_id, to?.id || null, why, by]);
    await audit(tq, { by, ip, action: 'account_split', person: a.person_id, why, payload: { asked: r.id, platform: a.platform } });
    return { id: dry ? null : r.id, money, checks: tellSplit(money, { was, to: toName || 'a record of its own' }), sentence: `The ${platformName(a.platform)} account goes from ${was} to ${toName || `a record of its own${a.display_name ? `, named ${a.display_name}` : ''}`}. It moves once a second person agrees.` };
  }));
  app.post('/api/people/account/answer', write(async (tq, b, by, { dry, ip }) => {
    const [s] = await tq(`SELECT id::int AS id, platform, external_id, from_person::int AS from_person, to_person::int AS to_person, why, entered_by, approved_by, refused_by FROM driver_account_split WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That line')]);
    if (!s) missing('There is no such line.'); if (s.approved_by || s.refused_by) clash('That was already answered.'); const was = await calledOf(tq, s.from_person);
    if (b.answer === 'refuse') { const why = plainNote(b.why, 'Say why it is turned down.'); await tq(`UPDATE driver_account_split SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [s.id, by, why]); return { sentence: `Turned down. The account stays with ${was}.` }; }
    if (b.answer !== 'approve') no('Say whether you agree or not.'); refuseOwn(no, by, s.entered_by, 'A second person must agree: you asked for it yourself.');
    await alone(tq); const a = await accountOf(tq, s.platform, s.external_id); if (a.person_id !== s.from_person) clash(`The account is not on ${was}\u2019s record any more, so there is nothing to move.`);
    await lockPeople(tq, [s.from_person, s.to_person].filter(Boolean)); const money = await splitWords(tq, { ...a, from: a.person_id });
    const to = s.to_person || (await makeDrivers(tq, [{ name: a.display_name || `${platformName(a.platform)} driver`, note: `The ${platformName(a.platform)} account was taken off driver ${s.from_person}: ${s.why}` }], { by, how: 'account' }))[0];
    await tq(`UPDATE driver_platform_id SET driver_id = $3, basis = 'office', linked_by = $4, linked_at = now() WHERE platform = $1 AND external_id = $2`, [a.platform, a.external_id, to, by]);
    /* The links between them are answered "two people", the way Same person does. */
    await tq(`UPDATE driver_identity_link SET rejected = true, rejected_reason = $3, rejected_at = now(), rejected_by = $4, confirmed_at = NULL, confirmed_by = NULL WHERE (alias_ext_id = $1 AND canonical_ext_id = ANY($2::text[])) OR (canonical_ext_id = $1 AND alias_ext_id = ANY($2::text[]))`, [a.external_id, a.stay, s.why.slice(0, 300), by]);
    await tq(`UPDATE driver_account_split SET to_person = $2, approved_by = $3, approved_at = now(), stayed = $4::text[], said = $5::jsonb WHERE id = $1`, [s.id, to, by, a.stay, JSON.stringify(money)]);
    for (const person of [s.from_person, to]) await audit(tq, { by, ip, action: 'account_split', person, why: s.why, payload: { answered: s.id, platform: a.platform, external_id: a.external_id, from: s.from_person, to } }); settled(dry);
    const toName = await calledOf(tq, to); return { person_id: dry ? null : to, money, checks: tellSplit(money, { was, to: s.to_person ? toName : `${toName}, driver number ${to}` }), sentence: `The ${platformName(a.platform)} account is on ${toName}\u2019s record now${s.to_person ? '' : `, driver number ${to}`}. ${was} keeps the rest.` };
  }));

  /* ── the driver sheet ──────────────────────────────────────────────── */
  const leaveStart = async (rq) => addDays((await workRules(rq, today())).rules.record_from, -1);
  /* A change is one list of many kinds, so a mobile inside it is masked here for a
     reader who holds contact details masked, not by the gate. */
  const masked = (req) => req.fm?.kind === 'user' && (req.fmLevels || req.fm.levels || {}).CT !== 'F';
  const shownRow = (p, bank, mask = false) => ({ row: p.row, person_id: p.person_id, name: p.name, is_new: p.is_new, found_by: p.found_by, bad: p.bad, notes: p.notes, changes: p.changes.filter((c) => bank || !['worker_no', 'bank_account'].includes(c.kind)).map((c) => (mask && c.kind === 'phone' ? { ...c, from: maskValue(c.from, 'CT'), to: maskValue(c.to, 'CT') } : c)) });
  const SHEET_COLS = `id::int AS id, file_name, ${ymd('leave_day')} AS leave_day, rows_read, rows_held, rows_same, refused, entered_by, ${onDay('entered_at')} AS entered_on, entered_at, approved_by, ${onDay('approved_at')} AS approved_on, refused_by, ${onDay('refused_at')} AS refused_on, refused_why, CASE WHEN refused_by IS NOT NULL THEN 'turned down' WHEN approved_by IS NOT NULL THEN 'agreed' ELSE 'waiting' END AS state`;
  app.post('/api/people/sheet', SHEET_BODY, (req, res, next) => {
    req.fmFile = Buffer.isBuffer(req.body) ? req.body : null; try { req.body = JSON.parse(String(req.query.about || '{}')); } catch { req.body = {}; } next();
  }, write(async (tq, b, by, { dry, ip, req }) => {
    signed(req, 'load the driver sheet'); const bytes = req.fmFile; if (!bytes?.length) no('The file arrived empty. Choose a CSV or an Excel file.');
    let name = text(String(b.name || '').split(/[\\/]/).pop(), 'The file name', 200) || 'drivers'; if (LONG_NUMBER.test(name)) name = 'drivers';
    let table = readTable(bytes, { sheet: b.sheet || null }); if (table.refused) no(table.refused.replace('Download the statement as', 'Save the list as'));
    /* readTable takes the longest tab. Ours has a second one that explains the
       columns, longer than a list of a few drivers: the tab whose headings are
       ours is the list. */
    let guess = proposeColumns(table.rows); const found = (g) => Object.values(g.columns).filter((c) => c != null).length;
    if (!b.sheet) for (const other of table.sheets.filter((x) => x !== table.sheet)) { const t = readTable(bytes, { sheet: other }); const g = t.refused ? null : proposeColumns(t.rows); if (g && found(g) > found(guess)) { table = t; guess = g; } } const file = { name, sheet: table.sheet, sheets: table.sheets, rows: table.rows.slice(guess.header + 1).filter((r) => r.some((c) => c != null && String(c).trim() !== '')).length, guess };
    const bank = await bankGate(tq, req); if (!b.map) return { step: 'columns', file, leave_day: await leaveStart(tq), bank_shown: bank.shown };
    const map = { ...guess, ...b.map, columns: { ...guess.columns, ...(b.map.columns || {}) } }; const now = today();
    const got = readDriverRows(table.rows, map, { fleets: await fleetsOf(tq), leave: bank.shown ? [] : ['worker_no', 'iban', 'route_code'] }); if (got.refused) no(got.refused, { file, step: 'columns' });
    const leaveDay = blank(b.leave_day) ? await leaveStart(tq) : day(b.leave_day, 'The day the leave is counted to'); if (leaveDay > now) no('The day the leave is counted to has not come yet.');
    await alone(tq); const sha = fingerprint(bytes); const [open] = await tq(`SELECT id::int AS id, entered_by, ${onDay('entered_at')} AS on FROM driver_sheet WHERE approved_by IS NULL AND refused_by IS NULL`);
    if (open && !dry) clash(`A driver sheet by ${open.entered_by}, of ${open.on}, waits for a second person. Answer that one first.`);
    const [held] = await tq(`SELECT entered_by, ${onDay('entered_at')} AS on FROM driver_sheet WHERE file_sha = $1 AND approved_by IS NOT NULL ORDER BY id DESC LIMIT 1`, [sha]);
    const rows = sealRows(got.rows, { seal, printOf, lastFour }); const plan = planRows(rows, await sheetGround(tq, { today: now }), { leaveDay });
    const go = plan.filter((p) => p.changes.length); const bad = plan.filter((p) => p.bad.length); const fresh = go.filter((p) => p.is_new).length; const missed = !bank.shown && ['worker_no', 'iban', 'route_code'].some((k) => map.columns[k] != null);
    if (!dry && !go.length) no(bad.length ? 'No row can go in as it is. The reasons are below.' : 'Every row is already as it is here, so there is nothing to approve.', { refused: bad.map((p) => ({ row: p.row, name: p.name, why: p.bad.join('; ') })) });
    let sheet = null; if (go.length) { sheet = open ? null : await holdSheet(tq, { name, sha, leaveDay, read: rows.length, plan, rows, by }); await audit(tq, { by, ip, action: 'driver_sheet', why: `Driver sheet loaded: ${some(go.length, 'row')}`, payload: { sheet, rows: go.length, new: fresh, refused: bad.length } }); }
    const noted = go.filter((p) => p.notes.length).length;
    return { step: 'read', id: dry ? null : sheet, file, map, read: rows.length, same: plan.length - go.length - bad.length, leave_day: leaveDay, rows: [...bad, ...go].map((p) => shownRow(p, true)), checks: [
      { ok: !bad.length, text: bad.length ? `${some(bad.length, 'row is', 'rows are')} refused, each with its reason below. The other rows can go on.` : 'Every row was understood.' },
      ...(fresh ? [{ ok: false, text: `${some(fresh, 'row is a driver', 'rows are drivers')} who ${fresh === 1 ? 'is' : 'are'} not here yet. Look at ${fresh === 1 ? 'the name' : 'the names'}: a spelling we do not know makes a second record.` }] : []),
      ...(noted ? [{ ok: false, text: `${some(noted, 'row has', 'rows have')} something to look at. It does not stop the sheet.` }] : []),
      ...(missed ? [{ ok: false, text: `The worker numbers, IBANs and bank codes were not read. ${BANK_WHY} ${BANK_WHEN}` }] : []),
      ...(open ? [{ ok: false, text: `A driver sheet by ${open.entered_by}, of ${open.on}, waits for a second person. This one cannot be saved before that is answered.` }] : []),
      ...(held ? [{ ok: false, text: `This same file was loaded by ${held.entered_by} on ${held.on} and approved.` }] : [])],
    sentence: `${some(go.length, 'driver')} ${dry ? 'would change' : go.length === 1 ? 'changes' : 'change'}${fresh ? `, ${fresh} of them new here` : ''}. ${plan.length - go.length - bad.length} already the same, ${bad.length} refused, of ${some(rows.length, 'row')}. Nothing counts until one second person approves the sheet.` };
  }, { gate: true }));

  app.get('/api/people/sheet', gated(async (req) => {
    const now = today(); const bank = await bankGate(q, req); const sheets = await q(`SELECT ${SHEET_COLS} FROM driver_sheet ORDER BY id DESC LIMIT 40`);
    const pick = blank(req.query.id) ? sheets.find((s) => s.state === 'waiting') : (await q(`SELECT ${SHEET_COLS} FROM driver_sheet WHERE id = $1::bigint`, [id(req.query.id, 'That sheet')]))[0]; if (!blank(req.query.id) && !pick) missing('There is no such sheet.');
    let sheet = null;
    if (pick) {
      const held = await sheetRows(q, pick.id); const names = await personNames(q); let rows;
      if (pick.state === 'waiting') rows = planRows(held, await sheetGround(q, { today: now }), { leaveDay: pick.leave_day });
      else rows = held.map((r) => ({ row: r.row, person_id: r.person_id, name: (r.person_id && names.of(r.person_id)) || r.name, is_new: r.is_new, found_by: null, bad: [], notes: [], changes: r.did || [] }));
      const { entered_at, ...s } = pick; sheet = { ...s, rows: rows.map((p) => shownRow(p, bank.shown, masked(req))) };
    }
    const here = (await readWork(q, { on: now })).people.filter((p) => !p.left); const lacks = (p) => p.missing.some((c) => bank.shown || !['worker_no', 'bank_account'].includes(c));
    return { today: now, leave_day: await leaveStart(q), people: { all: here.length, missing: here.filter(lacks).length }, bank_shown: bank.shown, bank_why: bank.shown ? null : BANK_WHY, bank_when: bank.shown ? null : BANK_WHEN, columns: SHEET_FIELDS.map((f) => ({ key: f.key, label: f.label, note: f.note })), sheets: sheets.map(({ refused, entered_at, ...s }) => ({ ...s, rows_refused: (refused || []).length })), sheet };
  }));

  app.post('/api/people/sheet/answer', write(async (tq, b, by, { dry, ip, req }) => {
    signed(req, 'answer the driver sheet'); const [s] = await tq(`SELECT ${SHEET_COLS} FROM driver_sheet WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That sheet')]);
    if (!s) missing('There is no such sheet.'); if (s.state !== 'waiting') clash('That was already answered.');
    if (b.answer === 'refuse') { const why = plainNote(b.why, 'Say why it is turned down.'); await tq(`UPDATE driver_sheet SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [s.id, by, why]); await audit(tq, { by, ip, action: 'driver_sheet', why, payload: { sheet: s.id, answer: 'turned down' } }); return { id: s.id, sentence: 'Turned down. Nothing of it was kept on any driver.' }; }
    if (b.answer !== 'approve') no('Say whether you approve it or not.'); refuseOwn(no, by, s.entered_by, 'A second person must approve it: you loaded it yourself.');
    await alone(tq); const did = await applySheet(tq, s, { by, today: today() }); await tq(`UPDATE driver_sheet SET approved_by = $2, approved_at = now() WHERE id = $1`, [s.id, by]);
    await audit(tq, { by, ip, action: 'driver_sheet', why: `Driver sheet approved: ${some(did.drivers, 'driver')}`, payload: { sheet: s.id, answer: 'approved', drivers: did.drivers, made: did.made, facts: did.facts } }); settled(dry);
    return { id: s.id, drivers: did.drivers, made: did.made, sentence: `${dry ? 'It would count' : 'Approved. It counts'} from now on for ${some(did.drivers, 'driver')}${did.made ? `, ${did.made} of them new here` : ''}. Contracts, Driver category, Leave and pay ${dry ? 'would use' : 'use'} the same facts.` };
  }, { gate: true }));

  app.get('/api/export/driver-sheet.xlsx', wrap(async (req, res) => {
    const levels = req.fm?.kind === 'user' ? (req.fmLevels || req.fm.levels || {}) : null; const may = (c) => !levels || levels[c] === 'F'; const gate = await payGate(q, req); const pay = gate.shown && may('SAL');
    const now = today(); const g = await sheetGround(q, { today: now }); const list = await currentDrivers(q, g); const KIND = { person: 'text', day: 'date', money: 'money' };
    const wb = new Workbook(); const s = wb.sheet('Drivers', { widths: SHEET_FIELDS.map((f) => (f.key === 'name' ? 34 : Math.max(14, f.label.length + 4))) }); s.header(SHEET_FIELDS.map((f) => f.label), SHEET_FIELDS.map((f) => KIND[f.kind] || 'text'));
    for (const d of list) {
      const v = { person_id: d.person_id == null ? '' : String(d.person_id), name: d.name, phone: !may('CT') ? 'not shown to your role' : d.phone ? (/^9715\d{8}$/.test(d.phone) ? `0${d.phone.slice(3)}` : d.phone) : '', fleet: d.fleet ? g.fleetOf(d.fleet) : '', category: d.category ? saysCategory(d.category) : '', joined: gate.shown ? d.joined || '' : '', basic_wage: pay ? d.basic_wage ?? '' : gate.shown && d.basic_wage != null ? 'not shown to your role' : '',
        worker_no: gate.shown && d.worker_last4 ? `on file, ends in ${d.worker_last4}` : '', iban: gate.shown && d.iban_last4 ? `on file, ends in ${d.iban_last4}` : '', route_code: gate.shown ? d.route_code || '' : '', leave_left: gate.shown && d.leave_left != null ? String(d.leave_left) : '', unpaid_before: gate.shown && d.unpaid_before != null ? String(d.unpaid_before) : '', starts_on: '' };
      s.row(SHEET_FIELDS.map((f) => (v[f.key] === '' ? null : v[f.key])), SHEET_FIELDS.map((f) => (f.kind === 'day' && isDay(String(v[f.key])) ? 'date' : f.kind === 'money' && typeof v[f.key] === 'number' ? 'money' : 'text')));
    }
    const n = wb.sheet('How to fill it in', { widths: [30, 34, 100] }); n.header(['Column', 'An example', 'What to write'], ['text', 'text', 'text']); for (const f of SHEET_FIELDS) n.row([f.label, f.eg === '' ? '' : String(f.eg), f.note || '']);
    n.row(['An empty cell', '', 'Says nothing and changes nothing. So does "on file, ends in 1234", which stands where a number is already kept.']);
    stampWorkbook(wb, exportStamp(req), { what: 'Every current driver, to fill in and load on Add drivers', asked: req.query }); const buf = wb.toBuffer();
    res.set('Cache-Control', 'private, no-store'); res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('content-disposition', `attachment; filename="drivers-${now}.xlsx"`); res.setHeader('content-length', String(buf.length)); return res.end(buf);
  }));
}
