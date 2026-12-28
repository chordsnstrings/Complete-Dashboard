/* INVITING PEOPLE: ONE PERSON OR A HUNDRED, BY THE SAME RULES.
   ─────────────────────────────────────────────────────────────────────────
   People could only be invited one at a time, each with an e-mail address, and
   the link was copied by hand: thirty staff were thirty forms and thirty messages
   (the audit of 2026-12-28). A list is not a second way in with its own idea of
   who may be given what. POST /api/access/users and the list both call decide()
   and save() here, and decide() asks routes.js grantDecision for every role: the
   ceiling, the second Owner, the end date of an Auditor and what an Access admin
   may do are written there, once.

   A CHECK WRITES NOTHING. decide() only reads, names every problem of a row in
   words, and says when each role would start. save() decides again, on its own
   connection and before anything is written, because a page can be an hour old;
   one row that is no longer right stops the whole save, so an office never ends
   up with half a list and no way to tell which half. */
import * as svc from './service.js';
import { roleIsSensitive, ROLES } from '../public/access_model.js';
import { uaeMobile } from '../../src/smsala.js';
import { cellText } from '../../src/salik_statement.js';
import { MAX_ROWS, mobileWords, nameOfSignin } from '../public/golive_words.js';

/* What people write for a role. The name itself is taken as it is; any other
   word is a proposal the person who sends the list confirms once per word. */
const WORDS = [
  ['OWN', /^(co-?)?owners?$|^partner$|^director$|^(ceo|md)$|managing director/],
  ['MGT', /^manage(r|ment)$|general manager|^gm$|senior manager/],
  ['CLK', /cash ?(desk|ier|counter)|^cashiers?$|^clerk$|collector|teller|front desk/],
  ['FIN', /financ|account(s|ant|ing)?$|book ?keep|payroll/],
  ['HRO', /^hr\b|human res|personnel|^pro$/],
  ['OPS', /operation|^ops\b|supervis|fleet manager/],
  ['DSP', /dispatch|control room|scheduler|booking/],
  ['SAF', /safety|complian|^hse$/],
  ['TEC', /techn|garage|workshop|mechanic|maint/],
  ['ANL', /analy|report/],
  ['AUD', /audit/],
  ['CON', /connect|integration/],
  ['ACC', /access|^it\b|^admin(istrator)?$/],
];
const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** The role a word means: { code, sure } or null. */
export function roleFor(word, roles = ROLES) {
  const w = norm(word); if (!w) return null;
  const same = roles.find((r) => !r.device && (norm(r.name) === w || norm(r.code) === w));
  if (same) return { code: same.code, sure: true };
  const hit = WORDS.find(([, re]) => re.test(w));
  return hit && roles.some((r) => r.code === hit[0]) ? { code: hit[0], sure: false } : null;
}
/** The fleets a word means: null is every fleet, false is not understood. */
export function fleetsFor(word, fleets) {
  const w = norm(word);
  if (!w || /^(all|both|every|every fleet|all fleets|both fleets|any|-)$/.test(w)) return null;
  const ids = w.split(/\s*(?:,|\/|&|\+| and )\s*/).filter(Boolean).map((x) => fleets.find((f) => norm(f.id) === x || norm(f.name) === x)?.id);
  if (ids.some((x) => !x)) return false;
  return ids.length === fleets.length ? null : [...new Set(ids)];
}

/* ── a list, as it was pasted or as a file gives it ──────────────────────
   The columns, each with the headings people write. The car sheet reads its
   columns by heading alone; a list of people is often pasted with none, so a
   column with no heading is known by what is in it. */
export const FIELDS = Object.freeze([
  { key: 'email', label: 'E-mail', like: /e-?mail/i, is: (s) => svc.validEmail(s) },
  { key: 'mobile', label: 'Mobile', like: /mobile|phone|whats ?app|number|cell/i, is: (s) => Boolean(uaeMobile(s)) },
  { key: 'contact', label: 'E-mail or mobile', like: /contact|sign.?in|user ?name|login/i, is: (s) => svc.validEmail(s) || Boolean(uaeMobile(s)) },
  { key: 'role', label: 'Role', like: /role|job|position|title|department/i, is: (s) => Boolean(roleFor(s)) },
  { key: 'fleet', label: 'Fleet', like: /fleet|company|branch/i, is: () => false },
  { key: 'name', label: 'Name', like: /name|person|staff|employee/i, is: (s) => /^[^\d@]{2,}$/.test(s) },
]);
/** Which column is which: { header, columns, heads, body }. `header` is -1 when the first line is already a person. */
export function readPeople(rows, { fleets = [] } = {}) {
  const lines = rows.map((r) => (r || []).map(cellText)).filter((r) => r.some(Boolean));
  if (!lines.length) return { refused: 'There is nobody in it. Put one person on each line.' };
  const person = (r) => r.some((c) => svc.validEmail(c) || uaeMobile(c));
  const header = !person(lines[0]) && lines[0].filter((c) => FIELDS.some((f) => f.like.test(c))).length >= 1 ? 0 : -1;
  const body = lines.slice(header + 1); const width = Math.max(...lines.map((r) => r.length));
  if (!body.length) return { refused: 'There is no person under the headings.' };
  if (body.length > MAX_ROWS) return { refused: `The list holds ${body.length} people. Send at most ${MAX_ROWS} at a time.` };
  const columns = {}; const taken = new Set();
  const give = (key, i) => { if (i >= 0 && columns[key] == null) { columns[key] = i; taken.add(i); } };
  if (header === 0) for (const f of FIELDS) give(f.key, lines[0].findIndex((c, i) => !taken.has(i) && f.like.test(c)));
  /* By what the cells hold: more than half of the filled ones. */
  const share = (i, is) => { const v = body.map((r) => r[i]).filter(Boolean); return v.length ? v.filter(is).length / v.length : 0; };
  const isFleet = (s) => { const x = fleetsFor(s, fleets); return x !== false && Boolean(norm(s)); };
  if (columns.email == null && columns.mobile == null && columns.contact == null) {
    for (let i = 0; i < width; i += 1) {
      if (taken.has(i)) continue;
      const mail = share(i, FIELDS[0].is); const mob = share(i, FIELDS[1].is);
      if (mail > 0.9) give('email', i); else if (mob > 0.9) give('mobile', i); else if (mail + mob > 0.5) give('contact', i);
    }
  }
  for (const [key, is] of [['role', FIELDS[3].is], ['fleet', isFleet], ['name', FIELDS[5].is]]) {
    if (columns[key] != null) continue;
    let best = -1; let top = 0.5;
    for (let i = 0; i < width; i += 1) if (!taken.has(i) && share(i, is) > top) { top = share(i, is); best = i; }
    give(key, best);
  }
  return { header, columns, heads: Array.from({ length: width }, (_, i) => ({ i, label: (header === 0 && lines[0][i]) || `Column ${i + 1}` })),
    sample: body.slice(0, 5), body };
}
/** The people of the list, by the confirmed columns. A cell never decides anything here. */
export function peopleOf(body, columns, { roles = ROLES, fleets = [], words = {} } = {}) {
  const cell = (r, k) => (Number.isInteger(columns[k]) ? cellText(r[columns[k]]) : '');
  return body.map((r, i) => {
    let email = cell(r, 'email'); let mobile = cell(r, 'mobile'); const c = cell(r, 'contact');
    if (c) { if (uaeMobile(c)) mobile ||= c; else email ||= c; }
    const said = cell(r, 'role'); const known = roleFor(said, roles);
    const role = Object.hasOwn(words, norm(said)) ? words[norm(said)] : known?.code || null;
    const f = fleetsFor(cell(r, 'fleet'), fleets);
    return { n: i + 1, name: cell(r, 'name'), email, mobile, role, said, sure: Boolean(known?.sure) || Object.hasOwn(words, norm(said)), fleets: f || null, fleetSaid: f === false ? cell(r, 'fleet') : null };
  });
}

/* ── the rules ─────────────────────────────────────────────────────────── */

/** Everything the rules ask about, read once for a whole list. */
export async function context(db, fm) {
  const [owners, cfg, custom] = await Promise.all([svc.activeOwners(db), svc.getConfig(db, { fresh: true }), svc.customRoles(db)]);
  return { owners, cfg, custom, all: fm.access.allFleets };
}
const NEEDS_WHY = 3;

/** One person as asked → what would be written, and every reason it cannot be. Reads only. */
export async function decide(db, fm, asked, { grantDecision, parseExpiry, ctx, reason = '', taken = null }) {
  const problems = []; const codes = [];
  const bad = (code, words) => { problems.push(words); codes.push(code); };
  const typedMail = String(asked.email || '').trim(); const typedMob = String(asked.mobile || '').trim();
  const phone = typedMob ? uaeMobile(typedMob) : null;
  if (typedMob && !phone) bad('bad_mobile', `"${typedMob}" is not a UAE mobile number. Write it like 050 123 4567.`);
  if (typedMail && !svc.validEmail(typedMail)) bad('bad_email', `"${typedMail}" is not a real e-mail address.`);
  if (!typedMail && !typedMob) bad('bad_email', 'No e-mail address and no mobile.');
  /* A sign-in name is an e-mail address or a UAE mobile (§17.2 point 3). With no
     e-mail address the mobile IS the name, kept one way however it was typed:
     +9715XXXXXXXX, as service.js looks it up at sign-in. */
  const signin = typedMail || (phone ? `+${phone}` : '');
  if (signin && !problems.length) {
    const have = await svc.getUserByEmail(db, signin);
    if (have) bad('exists', have.status === 'offboarded' ? `${have.name || nameOfSignin(signin)} left the company with that ${typedMail ? 'address' : 'number'}. Bring the account back on their page.` : `Someone already has an account with that ${typedMail ? 'email' : 'mobile'}.`);
    const key = svc.normEmail(signin);
    if (taken?.has(key)) bad('twice', `The same ${typedMail ? 'e-mail address' : 'mobile'} is on line ${taken.get(key)} too.`);
    else taken?.set(key, asked.n);
    if (phone && taken) { if (typedMail && taken.has(`m${phone}`)) bad('twice', `The same mobile is on line ${taken.get(`m${phone}`)} too.`); else taken.set(`m${phone}`, asked.n); }
  }
  const grants = [];
  for (const g of asked.grants || []) {
    const role = await svc.roleByCode(db, g.role);
    const exp = parseExpiry(g.expires_at);
    if (!role) { bad('refused', g.said ? `We do not know the role "${g.said}". Choose one.` : 'Choose a role.'); continue; }
    if (exp === 'bad') { bad('bad_expiry', 'An end date must be in the future.'); continue; }
    if (role.timeboxed && !exp) { bad('needs_expiry', `The ${role.name} role must have an end date.`); continue; }
    { const no = svc.ownerRule(role, { expires: exp }); if (no) { bad('owner_role', no); continue; } }
    const d = await grantDecision(fm, role, g.fleets, { ctx });
    if (d.refuse) { bad('refused', d.refuse); continue; }
    if (roleIsSensitive(role) && String(reason).trim().length < NEEDS_WHY) bad('reason', `Say briefly why: the ${role.name} role opens sensitive records.`);
    grants.push({ role, fleets: g.fleets && g.fleets.length ? g.fleets : null, exp, d });
  }
  return { n: asked.n, name: String(asked.name || '').trim().slice(0, 120), signin, email: typedMail || null, phone, typedMob, grants, problems, codes };
}

/** Writes one decided person on `c`, a connection inside a transaction. */
export async function save(c, who, { by, reason = '', teams = [] }) {
  const user = await svc.createUser(c, { email: who.signin, name: who.name, createdBy: by });
  /* The mobile is where the invitation can be texted. It is NOT confirmed: only
     its owner typing back a code makes it good for a reset (service.js setPhone). */
  if (who.phone) await c.query('UPDATE access_user SET phone = $2, phone_verified_at = NULL WHERE id = $1', [user.id, who.phone]);
  for (const g of who.grants) {
    await svc.createGrant(c, { userId: user.id, roleCode: g.role.code, fleets: g.fleets, expiresAt: g.exp,
      effectiveAt: g.d.effectiveAt || null, status: g.d.status, reason, by });
  }
  for (const t of teams) await svc.setMember(c, t, user.id, true, by);
  return user;
}

/** Runs `fn(connection)` in one transaction: a Pool on the server, PGlite in a test. */
export async function inTx(db, fn) {
  if (typeof db.connect !== 'function') return typeof db.transaction === 'function' ? db.transaction(fn) : fn(db);
  const c = await db.connect();
  try { await c.query('BEGIN'); const out = await fn(c); await c.query('COMMIT'); return out; } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}
export const wordsOf = (s) => norm(s);
export { mobileWords, nameOfSignin };
