/* THE DRIVER'S OWN PAGE: whether it is open, and for whom.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 6, docs/COMPANY-SYSTEM-PLAN.md 5.12 and C4,
   sql/schema_v174.sql. The door a driver comes in by is api/driver_door.js, what
   he reads is api/me_routes.js, and the office's side is
   api/driver_page_routes.js. The rules all three share are here, once.

   OPEN when all of these are true:
     1  an Owner turned it on (driver_page_setting; no row is off)
     2  pay by driver is shown (api/pay_gate.js, the same gate as Stage 5)
     3  and it is shown because signing in is required of everybody else, not
        only because an Owner showed it early. Shown early, the whole app is
        still open to anybody with its address, and every driver would be given
        that address: the first one curious enough would read everybody's pay.
        MASTER-PLAN Stage 6 says it in one line: "Gate: sign-in must be on".
        PAY_BY_DRIVER=practice counts, for a test and the practice server.

   A driver is told one thing while it is closed. The office is told which of
   the three it is. */
import { loadPhoneBook, phoneFor, HOLD_WHY } from '../src/driver_sms.js';
import { payGate } from './pay_gate.js';
import { hrQueue } from './hr_roster.js';
import { CONCLUSIVE } from './sameperson_routes.js';
import { codeHmac } from './access/crypto.js';
import { LANGS, WORDS } from './public/driver_words.js';

export const CLOSED = 'The drivers\u2019 page is not open yet. Ask your supervisor about your pay.';
export const hashOf = (what, v) => codeHmac(String(v), { userId: '-', purpose: `driver-${what}` });

export async function pageSetting(q) {
  const [r] = await q(`SELECT open, audience, answers_by, answer_days, why, set_by, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM driver_page_setting ORDER BY id DESC LIMIT 1`);
  return r || { open: false, audience: 'listed', answers_by: null, answer_days: 3, why: null, set_by: null, on: null };
}

/** { open, setting, gate, why } — `why` for the office, never for a driver. */
export async function pageOpen(q, req) {
  const setting = await pageSetting(q);
  const gate = await payGate(q, req);
  const why = !setting.open ? (setting.set_by ? `It was turned off on ${setting.on}: ${setting.why}` : 'It has never been turned on.')
    : !gate.shown ? `${gate.why} ${gate.opens_when}`
      : gate.by === 'owner' ? 'Signing in is not required for the rest of the app yet. Every driver would be given an address that shows everybody\u2019s pay, so his own page waits for that.' : null;
  return { open: !why, setting, gate, why, practice: gate.by === 'practice' };
}

/** The languages a driver may choose: English, and each one whose words a named
    person confirmed. `words` holds what he read; a word that changed since, or
    came later, is not in it, and the page says that word in English. */
export async function languages(q) {
  const rows = await q(`SELECT DISTINCT ON (lang) id::int AS id, lang, shown, checked_by, words, why, set_by, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM driver_page_language ORDER BY lang, id DESC`);
  return LANGS.map((l) => {
    if (l.code === 'en') return { ...l, shown: true, checked_by: null, on: null, stale: [] };
    const r = rows.find((x) => x.lang === l.code);
    const stale = r?.shown ? Object.keys(WORDS.en).filter((k) => r.words[k]?.en !== WORDS.en[k] || r.words[k]?.to !== WORDS[l.code][k]) : [];
    return { ...l, shown: r?.shown === true, checked_by: r?.shown ? r.checked_by : null, on: r?.on || null, why: r?.why || null, set_by: r?.set_by || null, stale };
  });
}
export const wordsNow = (lang) => Object.fromEntries(Object.keys(WORDS.en).map((k) => [k, { en: WORDS.en[k], to: WORDS[lang][k] }]));

/* ── who may sign in ───────────────────────────────────────────────────── */
/** Everything the answer needs, read whole whoever is asking: the work for a
    number nobody holds is the same as for one we know. */
export async function whoBook(q) {
  const [setting, book, listed, pairs, hr] = await Promise.all([pageSetting(q), loadPhoneBook(q),
    q(`SELECT DISTINCT ON (person_id) person_id::text AS p, allowed FROM driver_page_person ORDER BY person_id, id DESC`),
    q(`SELECT alias_ext_id AS a, canonical_ext_id AS b FROM driver_identity_link WHERE NOT rejected AND confirmed_at IS NULL AND basis <> ALL($1::text[])`, [CONCLUSIVE]), hrQueue(q)]);
  const personOf = new Map();
  for (const [person, accounts] of book.personAccounts) for (const a of accounts) personOf.set(a.id, person);
  /* A pair nobody has answered: he may be two records of ours, and one of them
     would show him half his money. Two accounts already on one person are not
     a question any more. */
  const waiting = new Set();
  for (const p of [...pairs, ...(hr?.pending || []).map((x) => ({ a: x.alias.ext_id, b: x.canonical.ext_id }))]) {
    const [a, b] = [personOf.get(String(p.a)), personOf.get(String(p.b))];
    if (a !== b) for (const x of [a, b]) if (x) waiting.add(x);
  }
  return { setting, book, listed: new Set(listed.filter((r) => r.allowed).map((r) => r.p)), waiting };
}
export const HELD = Object.freeze({
  ...HOLD_WHY,
  not_listed: 'He is not on the list of drivers who may use the page.',
  same_person_open: 'He may be the same person as another record, and nobody has answered that yet on Same person. He would see only part of his money.',
});
/** One person: { phone, source } or { hold }. The number is the one the office
    texts him on, so there is one answer to "which number is his". */
export function mayUse(who, person) {
  const key = String(person);
  const p = phoneFor(who.book, key);
  if (p.hold) return p;
  if (who.waiting.has(key)) return { hold: 'same_person_open', phone: null };
  if (who.setting.audience === 'listed' && !who.listed.has(key)) return { hold: 'not_listed', phone: null };
  return p;
}
/** The one person a typed number belongs to, or why nobody. */
export function holderOf(who, number) {
  const owners = [...(who.book.owners.get(number) || [])];
  if (!owners.length) return { hold: 'unknown' };
  if (owners.length > 1) return { hold: 'number_shared' };
  if (!owners[0].startsWith('p:')) return { hold: 'no_account' };
  const person = owners[0].slice(2); const m = mayUse(who, person);
  if (m.hold) return { hold: m.hold };
  return m.phone === number ? { person: Number(person) } : { hold: 'other_number' };
}

/* ── another driver's name ─────────────────────────────────────────────── */
/* Nothing on a driver's page may name another driver. The page prints figures
   and its own words; the texts a person typed (an answer, the reason on a fine)
   go through here. Two parts of a full name together count: one first name is
   shared by dozens and is also an ordinary word. */
const flat = (s) => ` ${String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
export async function othersNamed(q, person, text) {
  const t = flat(text); if (t.trim().split(' ').length < 2) return [];
  const rows = await q(`SELECT id::text AS id, full_name AS name FROM driver WHERE full_name IS NOT NULL`);
  const own = flat(rows.find((r) => r.id === String(person))?.name).trim().split(' ');
  const hit = [];
  for (const r of rows) {
    if (r.id === String(person)) continue;
    const parts = flat(r.name).trim().split(' ');
    for (let i = 0; i + 1 < parts.length; i += 1) {
      if (parts[i].length < 2 || parts[i + 1].length < 2 || (own.includes(parts[i]) && own.includes(parts[i + 1]))) continue;
      if (t.includes(` ${parts[i]} ${parts[i + 1]} `)) { hit.push(r.name); break; }
    }
  }
  return hit;
}
