/* THE HR ROSTER, AGAINST WHAT THIS PRODUCT ALREADY HOLDS.
   ═════════════════════════════════════════════════════════════════════════
   src/hr_roster.js reads the export and checks its shape. This file does
   everything that needs the database: which platform accounts each row is,
   what the rows imply about who is one person, where they contradict a link
   this product already holds, where HR's licence date disagrees with Yango's,
   the snapshot write, and the reads the pages make.

   ── MATCHED BY A PLATFORM ID, THEN BY PHONE, NEVER BY NAME ───────────────
   An id HR typed is the provider's own key for the account and is checked
   against every table that files one. Only a row none of whose ids is held
   falls back to the phone — compared on the last nine digits, the same
   phoneKey() the identity rule uses, because HR writes +9715… on 95 rows and
   9715… on 47. A NAME is never consulted: CLAUDE.md, and the directory's
   `byName` fold that put two different fathers' sons on one row.

   ── A PROPOSAL, NEVER A MERGE, AND NEVER IN driver_identity_link ─────────
   Platform ids HR files under one employee are strong evidence and not an
   identifier the platforms share: an id pasted into the wrong row joins two
   people. So they become proposals on #same-person under basis `hr_roster`,
   in their own table. driver_identity_link was the obvious home and is the
   wrong one: src/identity_link.js DELETEs every unconfirmed row there that its
   own rules did not produce on the current run, so a proposal written there
   would be gone within the half hour. And api/identity_map.js is edited by a
   person, never by an import.

   ── THE NUMBERS ───────────────────────────────────────────────────────────
   passport_no and rta_permit_no are selected by no read in this file.
   emirates_id and licence_no are selected by exactly one, hrForProfile(),
   which feeds /api/driver/profile — the operator's decision of 2026-09-23 —
   and every other read asks `x IS NOT NULL` instead, so the value never
   becomes a string in this process. test/hr_roster_numbers.test.mjs sweeps
   every route's body for the values themselves. */
import { createHash } from 'node:crypto';
import { readRoster, exportDateFromName, dayOf, DOCS, PLATFORM_COLUMNS, COMPARED,
  docStatus, expirySummary, daysBetween, STATUS_ORDER } from '../src/hr_roster.js';
import { phoneKey } from '../src/identity_link.js';
import { typedPapers, typedOnly, paperThatCounts } from './papers_of_people.js';
import { personMap } from './person_map.js';
import { REFUSED, MERGES } from './identity_map.js';
import { dubaiDay } from './window.js';

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const FLEET = { ecosine: 'Ecosine', egari: 'Egari' };
const PLATFORM = { uber: 'Uber', yango: 'Yango', bolt: 'Bolt', hotel: 'Hotel', yay: 'YAY',
  careem: 'Careem', cabman: 'CABMAN', fms: 'FMS' };
const RANK = { uber: 0, yango: 1, bolt: 2, hotel: 3 };
const byRank = (a, b) => ((RANK[a.platform] ?? 9) - (RANK[b.platform] ?? 9))
  || String(a.ext_id).localeCompare(String(b.ext_id));
const short = (id) => (String(id).length > 12 ? `${String(id).slice(0, 8)}…` : String(id));
const acctText = (a) => `${PLATFORM[a.platform] || a.platform} account ${short(a.ext_id)}`;
export const pairKey = (a, b) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
const empText = (r) => `${FLEET[r.fleet_id] || r.fleet_id} employee ${r.employee_id}`
  + (r.full_name ? ` (${r.full_name})` : '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ── WHICH ACCOUNTS EACH ROW IS ───────────────────────────────────────────
   Every table that files a provider's account id: the roster standing, the
   compliance record, the person spine, and the trips themselves (the one
   place an account with no roster entry still shows up). Trip is asked only
   about the ids in hand, on its driver_ext_id index. */
export async function matchRows(q, rows) {
  const low = (v) => String(v).toLowerCase();
  const ids = [...new Set(rows.flatMap((r) => Object.keys(PLATFORM_COLUMNS)
    .map((c) => r[c]).filter(Boolean).flatMap((v) => [String(v), low(v)])))];
  const held = new Map();
  if (ids.length) {
    const found = await q(
      `SELECT platform, ext_id, max(fleet_id) AS fleet_id, max(name) AS name FROM (
         SELECT platform, driver_ext_id AS ext_id, fleet_id, full_name AS name
           FROM driver_platform_state WHERE lower(driver_ext_id) = ANY($1::text[])
         UNION ALL
         SELECT platform, driver_ext_id, fleet_id, full_name
           FROM driver_compliance WHERE lower(driver_ext_id) = ANY($1::text[])
         UNION ALL
         SELECT platform, external_id, NULL, display_name
           FROM driver_platform_id WHERE detached_at IS NULL AND lower(external_id) = ANY($1::text[])
         UNION ALL
         SELECT DISTINCT platform, driver_ext_id, fleet_id, driver_name
           FROM trip WHERE driver_ext_id = ANY($1::text[])
       ) x GROUP BY platform, ext_id`, [ids]);
    for (const a of found) held.set(`${a.platform}\u0000${String(a.ext_id).toLowerCase()}`, a);
  }
  /* The phone index, over every record that files one. */
  const byPhone = new Map();
  for (const a of await q(
    `SELECT platform, driver_ext_id AS ext_id, fleet_id, full_name AS name, phone
       FROM driver_compliance WHERE coalesce(btrim(phone), '') <> ''`)) {
    const k = phoneKey(a.phone);
    if (!k) continue;
    if (!byPhone.has(k)) byPhone.set(k, []);
    byPhone.get(k).push(a);
  }
  return rows.map((r) => {
    const byId = [];
    const unmatched = [];
    for (const [col, platform] of Object.entries(PLATFORM_COLUMNS)) {
      if (!r[col]) continue;
      const a = held.get(`${platform}\u0000${low(r[col])}`);
      if (a) {
        byId.push({ platform, ext_id: a.ext_id, via: col, fleet_id: a.fleet_id || null,
          name: a.name || null });
      } else unmatched.push({ platform, column: col });
    }
    const pk = phoneKey(r.phone);
    const byTel = !byId.length && pk ? (byPhone.get(pk) || []).map((a) => ({
      platform: a.platform, ext_id: a.ext_id, via: 'phone', fleet_id: a.fleet_id || null,
      name: a.name || null })) : [];
    const accounts = byId.length ? byId : byTel;
    return {
      ...r,
      accounts,
      match_basis: byId.length ? 'platform_id' : byTel.length ? 'phone' : 'none',
      unmatched_ids: unmatched,
      /* An id the database files under the OTHER fleet. Zero on the first
         export; counted so the day it is not zero is visible. */
      fleet_mismatch: byId.some((a) => a.fleet_id && r.fleet_id && a.fleet_id !== r.fleet_id),
    };
  });
}

/* ── WHO THIS PRODUCT ALREADY SAYS IS ONE PERSON, OR TWO ──────────────────
   Three sources of "one person" — the link table (every row that is not
   rejected, confirmed or not, because an unconfirmed link is still a claim a
   reviewer is looking at), the hand-reviewed register, and the materialised
   spine — and two of "two people": the register's REFUSED list and every
   link a person rejected on #same-person.

   `same()` answers "already one person" from the APPLIED joins only — the
   spine, the register, and links that are conclusive or confirmed — because
   that is what every page folds on. An unconfirmed name proposal is not an
   answer, and a pair it proposes is still a pair HR's evidence can speak to. */
export async function identityContext(q) {
  const spine = await personMap(q);
  let links = [];
  let linksOk = true;
  try {
    links = await q(
      `SELECT alias_ext_id, alias_platform, canonical_ext_id, canonical_platform, basis,
              confirmed_at, confirmed_by, rejected, rejected_reason
         FROM driver_identity_link`);
  } catch { linksOk = false; links = []; }

  const refused = new Map();
  for (const r of REFUSED) {
    refused.set(pairKey(r.a.id, r.b.id), { source: 'register', why: r.why, said: r.said || null });
  }
  for (const l of links.filter((x) => x.rejected)) {
    refused.set(pairKey(l.alias_ext_id, l.canonical_ext_id), { source: 'same-person',
      why: l.rejected_reason || 'ruled two people on #same-person',
      said: 'somebody answered “two drivers” for them on Possible duplicates' });
  }

  const parent = new Map();
  const find = (x) => {
    let r = x;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r);
    let c = x;
    while (parent.has(c) && parent.get(c) !== r) { const n = parent.get(c); parent.set(c, r); c = n; }
    return r;
  };
  const union = (a, b) => {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  /* Every join, applied or proposed, with where it came from — the
     contradiction check reads all of them. */
  const edges = [];
  for (const l of links.filter((x) => !x.rejected)) {
    const applied = ['shared_phone', 'shared_email'].includes(l.basis) || l.confirmed_at != null;
    edges.push({ a: l.alias_ext_id, a_platform: l.alias_platform, b: l.canonical_ext_id,
      b_platform: l.canonical_platform, source: 'link', basis: l.basis,
      confirmed: l.confirmed_at != null, confirmed_at: l.confirmed_at || null,
      confirmed_by: l.confirmed_by || null, applied });
    if (applied) union(l.alias_ext_id, l.canonical_ext_id);
  }
  for (const m of MERGES) {
    const ids = (m.merge?.ids || [m.merge?.id]).filter(Boolean);
    for (const id of ids) {
      edges.push({ a: id, a_platform: null, b: m.keep.id, b_platform: null, source: 'register',
        basis: m.basis || 'register', confirmed: true, applied: true });
      union(id, m.keep.id);
    }
  }
  if (spine.ok) {
    for (const p of spine.person.values()) {
      const [first, ...rest] = p.accounts;
      for (const a of rest) {
        edges.push({ a: a.ext_id, a_platform: a.platform, b: first.ext_id, b_platform: first.platform,
          source: 'spine', basis: a.basis || 'spine', confirmed: true, applied: true });
        union(a.ext_id, first.ext_id);
      }
    }
  }
  const same = (a, b) => a === b || (parent.has(a) && parent.has(b) && find(a) === find(b));
  return { ok: spine.ok && linksOk, spine, links, refused, edges, same, rep: (a) => (parent.has(a) ? find(a) : a) };
}

/* ── WHAT HR'S ROWS PROPOSE ───────────────────────────────────────────────
   For each employee holding two or more accounts matched BY PLATFORM ID —
   HR's own grouping; a phone match is this product's inference, not HR's
   claim — one pair per account that is not already the same person as the
   first. Accounts already folded together are one component and are proposed
   once, by their first member, so a reviewer is not asked the same question
   twice in two spellings. */
export function proposalsOf(matched, ctx, exportDate) {
  const out = [];
  let alreadyOne = 0;
  let people = 0;
  for (const r of matched) {
    const accts = r.accounts.filter((a) => a.via !== 'phone').slice().sort(byRank);
    if (accts.length < 2) continue;
    const anchor = accts[0];
    const seenComp = new Set([ctx.rep(anchor.ext_id)]);
    let any = false;
    for (const a of accts.slice(1)) {
      if (ctx.same(anchor.ext_id, a.ext_id)) { alreadyOne += 1; continue; }
      const comp = ctx.rep(a.ext_id);
      if (seenComp.has(comp)) continue;
      seenComp.add(comp);
      any = true;
      out.push({
        fleet_id: r.fleet_id, employee_id: r.employee_id, employee_name: r.full_name || null,
        alias_platform: a.platform, alias_ext_id: a.ext_id, alias_name: a.name,
        canonical_platform: anchor.platform, canonical_ext_id: anchor.ext_id, canonical_name: anchor.name,
        accounts: accts.map((x) => ({ platform: x.platform, ext_id: x.ext_id })),
        evidence: `HR's roster (export of ${exportDate}) files ${accts.map(acctText).join(', ')} `
          + `under one employee, ${empText(r)}. Each was matched by the platform id HR typed, never `
          + 'by a name. An employer\'s roster is strong evidence but it is not an identifier the '
          + 'platforms share — an id pasted into the wrong row joins two people — so nothing has '
          + 'been merged. This asks.',
      });
    }
    if (any) people += 1;
  }
  return { pairs: out, people, already_one: alreadyOne };
}

/* ── WHERE HR CONTRADICTS WHAT IS ALREADY HELD ────────────────────────────
   Four shapes, each a sentence a reviewer can check:

     link_joins_two_employees  a link, merge or spine person joins two
                               accounts HR lists under two employees
     link_to_refused_partner   a link attaches an account HR lists to a
                               record this product has RULED a different
                               person from one HR lists beside it
     hr_groups_refused         HR lists under one employee two accounts this
                               product has ruled two people
     hr_lists_account_twice    one account id on two HR rows

   The second is the shape the 2026-09-23 export found: an unconfirmed
   `same_name` link attaching a Yango account to one member of a refused
   pair, while HR files that Yango account with the OTHER member. */
/* ── THE SAME FINDING, FOR THE PERSON WHO DECIDES IT ──────────────────────
   `evidence` above names a pair by the first eight characters of two account
   ids, the rule by its column value (“same_name”) and the reason by a test's
   file name: "HR files 8089…  with Uber account 4d4e…, which this product has
   ruled a different person from 76ed…". That is how whoever maintains the
   register checks it. On Possible duplicates it was also ALL the reader got,
   folded behind a note (audit, 2026-12-25: "the panel looks empty").

   So each contradiction carries the same facts again: `title`, one line, and
   `facts`, short sentences — names, HR numbers, platforms and dates, no id and
   no column name. The page prints those; `evidence` stays for the HR list page
   and for whoever has to edit the register. */
const FLEETS = { ecosine: 'Ecosine', egari: 'Egari' };
const PLATS = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'hotel' };
const BASIS_SAID = { same_name: 'the same name', similar_name: 'similar names',
  shared_car_name: 'similar names and the same car', shared_phone: 'the same phone number',
  shared_email: 'the same email address' };
/* "12 Sep 2026", spelled here and not by the locale: Node writes "Sept" where
   every browser this product meets writes "Sep". */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const saidDay = (v) => {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? `${v}T00:00:00+04:00` : v);
  if (Number.isNaN(d.getTime())) return null;
  const x = new Date(d.getTime() + 4 * 36e5); // Dubai, which keeps one offset all year
  return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
};
export function plainContradiction(c) {
  const fleet = (e) => FLEETS[e.fleet_id] || e.fleet_id || 'our';
  const who = (e) => `${e.name || 'an employee with no name on the list'} (${fleet(e)} ${e.employee_id})`;
  const plat = (p) => (p ? PLATS[p] || p : null);
  const a = c.accounts || [];
  const [e0, e1] = c.employees || [];
  const l = c.link;
  const facts = [];
  /* What joined them, in the words of where the join came from. */
  const joined = !l ? null
    : l.source === 'link'
      ? `They were joined on ${BASIS_SAID[l.basis] || 'a match'}${l.confirmed
        ? `, confirmed${l.confirmed_at && saidDay(l.confirmed_at) ? ` on ${saidDay(l.confirmed_at)}` : ''} by ${l.confirmed_by || 'somebody whose name was not recorded'}.`
        : ['shared_phone', 'shared_email'].includes(l.basis) ? ' without being asked.' : ', and nobody has confirmed it yet.'}`
      : l.source === 'register' ? 'They were joined by an admin, in the merge register.'
        : 'They are already joined in one driver record.';
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const an = (w) => (/^[AEIOU]/.test(w || '') ? `an ${w}` : `a ${w}`);
  const held = (c.refused_said || []).map((x) =>
    `HR also gives ${x.employee.name || x.employee.employee_id} ${an(plat(x.platform) || 'platform')} account of their own. `
    + (x.said ? `${cap(x.said)}, so they are ruled two people.` : 'Those two accounts are ruled two people.'));
  let title;
  if (c.kind === 'hr_lists_account_twice') {
    title = `HR’s list gives one account to ${(c.employees || []).map(who).join(' and to ')}`;
    facts.push('One of those two rows carries somebody else’s account number.');
  } else if (c.kind === 'hr_groups_refused') {
    title = `HR’s list gives ${who(e0)} two accounts that belong to two drivers`;
    facts.push(`HR files ${an(plat(a[0]?.platform) || 'platform')} account and ${an(plat(a[1]?.platform) || 'platform')} account under this one employee.`);
    const s = (c.refused_said || [])[0]?.said;
    facts.push(s ? `${cap(s)}, so they are ruled two people.` : 'Those two accounts are ruled two people.');
  } else if (c.kind === 'link_to_refused_partner') {
    title = `An account of ${who(e0)} is joined to a record of a different driver`;
    if (joined) facts.push(joined);
    facts.push(...held);
  } else {
    title = `${who(e0)} and ${who(e1)} are merged as one driver, but HR lists them as two employees`;
    const pa = plat(a[0]?.platform), pb = plat(a[1]?.platform);
    if (pa && pb) facts.push(`The merge joins the ${pa} account of the first to the ${pb} account of the second.`);
    if (joined) facts.push(joined);
    facts.push(...held);
    if (c.ruled_apart) facts.push(`They are already ruled two drivers here: ${c.ruled_apart}.`);
  }
  return { title, facts };
}

export function contradictionsOf(matched, ctx) {
  const owners = new Map();
  for (const r of matched) {
    for (const a of r.accounts.filter((x) => x.via !== 'phone')) {
      if (!owners.has(a.ext_id)) owners.set(a.ext_id, []);
      owners.get(a.ext_id).push(r);
    }
  }
  const out = [];
  const seen = new Set();
  const push = (c, dedupe) => { if (!seen.has(dedupe)) { seen.add(dedupe); out.push({ ...c, ...plainContradiction(c) }); } };
  const accOf = (id, platform) => ({ platform: platform || null, ext_id: id });
  /* "Confirmed" is said with who, because it matters: on the 2026-09-23
     export the one contradiction was a `same_name` link carrying a
     confirmed_at and NO confirmed_by — stamped, not reviewed by anybody the
     table names. */
  const linkText = (e) => (e.source === 'link'
    ? `${e.confirmed ? (e.confirmed_by ? `confirmed (by ${e.confirmed_by})` : 'confirmed (no reviewer recorded)')
      : 'unconfirmed'} “${e.basis}” link`
    : e.source === 'register' ? 'entry in the merge register (api/identity_map.js)'
      : 'person record on the spine');
  const emp = (r) => ({ fleet_id: r.fleet_id, employee_id: r.employee_id, name: r.full_name || null });

  for (const [id, rs] of owners) {
    const keys = new Set(rs.map((r) => `${r.fleet_id}\u0000${r.employee_id}`));
    if (keys.size > 1) {
      push({ kind: 'hr_lists_account_twice', employees: rs.map(emp), accounts: [accOf(id)], link: null,
        evidence: `HR files the same account, ${short(id)}, under ${rs.map(empText).join(' and ')}. `
          + 'One of those rows carries somebody else\'s id.' }, `twice\u0000${id}`);
    }
  }
  const ranked = { link: 0, register: 1, spine: 2 };
  const edges = ctx.edges.slice().sort((x, y) => ranked[x.source] - ranked[y.source]);
  for (const e of edges) {
    const oa = owners.get(e.a) || [];
    const ob = owners.get(e.b) || [];
    if (oa.length && ob.length) {
      const ka = new Set(oa.map((r) => `${r.fleet_id}\u0000${r.employee_id}`));
      if (ob.some((r) => ka.has(`${r.fleet_id}\u0000${r.employee_id}`))) continue;
      /* …and whether HR's grouping of either end sits beside a record this
         product has RULED a different person from the other end. That is the
         shape the first export found: the link joins a Yango account to one
         member of a refused pair, and HR files that Yango account with the
         OTHER member. Said, because it is what makes the link, not HR, the
         likelier one to be wrong. */
      const ruled = [];
      const said = [];
      for (const [mine, other] of [[e.a, e.b], [e.b, e.a]]) {
        for (const r of owners.get(mine)) {
          for (const x of r.accounts.filter((y) => y.via !== 'phone' && y.ext_id !== mine)) {
            const ref = ctx.refused.get(pairKey(other, x.ext_id));
            if (ref) ruled.push(`HR files ${short(mine)} with ${acctText(x)}, which this product has ruled a `
              + `different person from ${short(other)} (${ref.why})`);
            if (ref) said.push({ employee: emp(r), platform: x.platform, said: ref.said || null });
          }
        }
      }
      const own = ctx.refused.get(pairKey(e.a, e.b));
      push({ kind: 'link_joins_two_employees', employees: [emp(oa[0]), emp(ob[0])],
        ruled_apart: own ? (own.said || 'they were already ruled two drivers') : null,
        refused_said: said,
        accounts: [accOf(e.a, e.a_platform), accOf(e.b, e.b_platform)],
        link: { source: e.source, alias_ext_id: e.a, canonical_ext_id: e.b, basis: e.basis,
          confirmed: e.confirmed, confirmed_at: e.confirmed_at || null,
            confirmed_by: e.confirmed_by || null },
        touches_refused_pair: ruled.length > 0,
        evidence: `An existing ${linkText(e)} joins ${short(e.a)} and ${short(e.b)} as one person; `
          + `HR lists them under two employees — ${empText(oa[0])} and ${empText(ob[0])}.`
          + (ruled.length ? ` ${ruled.join('; ')}. Either the link is wrong or HR's rows are.` : '') },
      `pair\u0000${pairKey(e.a, e.b)}`);
      continue;
    }
    /* One end on HR's list, the other not: is the other end a record this
       product has ruled a DIFFERENT person from someone HR lists beside the
       first? */
    const [mine, other, otherPlat] = oa.length ? [e.a, e.b, e.b_platform] : ob.length
      ? [e.b, e.a, e.a_platform] : [null, null, null];
    if (!mine) continue;
    for (const r of owners.get(mine)) {
      for (const x of r.accounts.filter((y) => y.via !== 'phone' && y.ext_id !== mine)) {
        const ref = ctx.refused.get(pairKey(other, x.ext_id));
        if (!ref) continue;
        push({ kind: 'link_to_refused_partner', employees: [emp(r)], ruled_apart: null,
          refused_said: [{ employee: emp(r), platform: x.platform, said: ref.said || null }],
          accounts: [accOf(mine), accOf(other, otherPlat), { platform: x.platform, ext_id: x.ext_id }],
          link: { source: e.source, alias_ext_id: e.a, canonical_ext_id: e.b, basis: e.basis,
            confirmed: e.confirmed, confirmed_at: e.confirmed_at || null,
            confirmed_by: e.confirmed_by || null },
          touches_refused_pair: true,
          evidence: `An existing ${linkText(e)} attaches ${short(mine)} to ${short(other)}. HR files `
            + `${short(mine)} with ${acctText(x)} under ${empText(r)} — and ${short(other)} and `
            + `${short(x.ext_id)} are a pair this product has ruled two people (${ref.why}). `
            + 'Both cannot be right: either the link is wrong or HR\'s row is.' },
        `refp\u0000${pairKey(e.a, e.b)}\u0000${x.ext_id}`);
      }
    }
  }
  for (const r of matched) {
    const accts = r.accounts.filter((x) => x.via !== 'phone');
    for (let i = 0; i < accts.length; i += 1) {
      for (let j = i + 1; j < accts.length; j += 1) {
        const ref = ctx.refused.get(pairKey(accts[i].ext_id, accts[j].ext_id));
        if (!ref) continue;
        push({ kind: 'hr_groups_refused', employees: [emp(r)], ruled_apart: null,
          refused_said: [{ employee: emp(r), platform: accts[j].platform, said: ref.said || null }],
          accounts: [accts[i], accts[j]].map((a) => ({ platform: a.platform, ext_id: a.ext_id })), link: null,
          evidence: `HR files ${acctText(accts[i])} and ${acctText(accts[j])} under one employee, `
            + `${empText(r)} — and this product has ruled them two people (${ref.why}).` },
        `grp\u0000${pairKey(accts[i].ext_id, accts[j].ext_id)}`);
      }
    }
  }
  return out;
}

/* ── HR'S LICENCE DATE AGAINST YANGO'S ────────────────────────────────────
   Yango is the only other source of a licence expiry, and on the first
   export 34 of its 59 dates were about five years older than HR's: renewals
   Yango's profile never picked up. Compared against every Yango account a
   row matched, by id or by phone. */
export async function licenceVsYango(q, matched, today) {
  const ids = [...new Set(matched.flatMap((r) => r.accounts.filter((a) => a.platform === 'yango')
    .map((a) => a.ext_id)))];
  const yango = new Map(ids.length ? (await q(
    `SELECT driver_ext_id, to_char(licence_expires, 'YYYY-MM-DD') AS licence_expires
       FROM driver_compliance
      WHERE platform = 'yango' AND licence_expires IS NOT NULL AND driver_ext_id = ANY($1::text[])`,
    [ids])).map((r) => [r.driver_ext_id, r.licence_expires]) : []);
  const s = { compared: 0, agree: 0, differ: 0, yango_older: 0, yango_later: 0,
    yango_older_by_over_a_year: 0, hr_valid_yango_expired: 0, rows: [] };
  for (const r of matched) {
    if (!r.licence_expires) continue;
    for (const a of r.accounts.filter((x) => x.platform === 'yango')) {
      const y = yango.get(a.ext_id);
      if (!y) continue;
      s.compared += 1;
      const gap = daysBetween(y, r.licence_expires);
      if (gap === 0) { s.agree += 1; continue; }
      s.differ += 1;
      if (gap > 0) s.yango_older += 1; else s.yango_later += 1;
      if (gap > 365) s.yango_older_by_over_a_year += 1;
      const hrLeft = daysBetween(today, r.licence_expires);
      const yLeft = daysBetween(today, y);
      if (hrLeft >= 0 && yLeft < 0) s.hr_valid_yango_expired += 1;
      s.rows.push({ fleet_id: r.fleet_id, employee_id: r.employee_id, name: r.full_name || null,
        yango_ext_id: a.ext_id, hr_expires: r.licence_expires, yango_expires: y,
        days_apart: gap });
    }
  }
  return s;
}

/* ── THE UPLOADS ──────────────────────────────────────────────────────────
   Ordered by the day HR exported them, then by arrival: an older export
   uploaded late is history, not the current list. */
export async function uploads(q) {
  return q(`SELECT id, sha256, to_char(export_date, 'YYYY-MM-DD') AS export_date, export_date_from,
                   filename, byte_len, rows_read, uploaded_by, uploaded_at
              FROM hr_roster_upload ORDER BY export_date DESC, id DESC`);
}

/* The columns an earlier upload is compared on, as PRESENCE. The "went
   blank" report needs to know a value was there and is not now; it never
   needs the value, so it never reads one. */
const PRESENCE = COMPARED.map(({ col }) => `(${col} IS NOT NULL) AS ${col}`).join(', ');

async function diffAgainst(q, base, rows) {
  const prev = await q(
    `SELECT fleet_id, employee_id, full_name AS name_kept, ${PRESENCE}
       FROM hr_roster_row WHERE upload_id = $1`, [base.id]);
  const now = new Map(rows.map((r) => [`${r.fleet_id}\u0000${r.employee_id}`, r]));
  const was = new Map(prev.map((r) => [`${r.fleet_id}\u0000${r.employee_id}`, r]));
  const blanked = [];
  for (const { heading, col } of COMPARED) {
    const who = [];
    for (const [k, p] of was) {
      const n = now.get(k);
      if (n && p[col] && n[col] == null) who.push(n.employee_id);
    }
    if (who.length) blanked.push({ column: heading, rows: who.length, employees: who.slice(0, 20) });
  }
  const dropped = [...was.entries()].filter(([k]) => !now.has(k))
    .map(([, p]) => ({ fleet_id: p.fleet_id, employee_id: p.employee_id, name: p.name_kept }));
  const added = [...now.keys()].filter((k) => !was.has(k)).length;
  return { against: { upload_id: Number(base.id), export_date: base.export_date }, blanked,
    dropped, added,
    note: blanked.length
      ? 'A column that is filled in the earlier export and blank in this one is REPORTED, not '
        + 'read as documents vanishing: the roster page keeps showing the earlier value, marked as '
        + 'coming from the earlier export, until HR files a new one.'
      : null };
}

const isDay = (v) => dayOf(v).ok && dayOf(v).day === String(v || '').trim();

/* ── THE PREVIEW ──────────────────────────────────────────────────────────
   Everything the commit would do, computed and not written. Shared with the
   commit, which runs it again inside its transaction — so what was shown is
   what is written, not a second opinion computed by different code. No
   document number is in what this returns: the rows it read are never put on
   the result, only counts, ids of accounts and employees, and dates. */
export async function previewOf(q, bytes, { filename = null, exportDate = null, today = null } = {}) {
  const day = today || dubaiDay(new Date());
  const sha = sha256(bytes);
  const parsed = readRoster(bytes);
  const refusals = [...parsed.refusals];
  const fromName = exportDateFromName(filename);
  const entered = exportDate ? String(exportDate).trim() : null;
  let exportDay = null;
  let exportFrom = null;
  let needDate = false;
  if (entered && !isDay(entered)) refusals.push(`“${entered}” is not a YYYY-MM-DD date`);
  if (fromName) {
    exportDay = fromName; exportFrom = 'filename';
    if (entered && isDay(entered) && entered !== fromName) {
      refusals.push(`the filename says HR exported this on ${fromName} and the date entered is `
        + `${entered}. One of them is wrong; the filename is what HR's system wrote.`);
    }
  } else if (entered && isDay(entered)) {
    exportDay = entered; exportFrom = 'entered';
  } else {
    needDate = true;
    refusals.push('the filename does not carry the export date (HR names it '
      + 'active-drivers-YYYY-MM-DD.xlsx), so enter the day HR exported it');
  }
  if (exportDay && exportDay > day) {
    refusals.push(`the export date ${exportDay} is after today in Dubai (${day})`);
  }
  const [dupe] = await q(
    `SELECT id, to_char(export_date, 'YYYY-MM-DD') AS export_date, uploaded_by, uploaded_at
       FROM hr_roster_upload WHERE sha256 = $1`, [sha]);
  if (dupe) {
    refusals.push(`this exact file was already imported — upload ${dupe.id}, the export of `
      + `${dupe.export_date}, by ${dupe.uploaded_by}. The same bytes twice are not a second snapshot.`);
  }
  const base = { sha256: sha, byte_len: bytes.length, filename, export_date: exportDay,
    export_date_from: exportFrom, needs_export_date: needDate, today: day,
    rows_read: parsed.rows.length, duplicate_of: dupe ? Number(dupe.id) : null };
  if (!parsed.ok || refusals.length) {
    return { ok: false, ...base, refusals, written: false,
      note: 'Nothing was written. Every reason above has to be answered before this file can be '
        + 'imported.' };
  }

  const matched = await matchRows(q, parsed.rows);
  const ctx = await identityContext(q);
  const props = proposalsOf(matched, ctx, exportDay);
  const known = new Map((await q(
    `SELECT fleet_id, employee_id, alias_ext_id, canonical_ext_id, verdict FROM hr_roster_proposal`))
    .map((p) => [`${p.fleet_id}\u0000${p.employee_id}\u0000${p.alias_ext_id}\u0000${p.canonical_ext_id}`, p]));
  const keyOf = (p) => `${p.fleet_id}\u0000${p.employee_id}\u0000${p.alias_ext_id}\u0000${p.canonical_ext_id}`;
  const contradictions = contradictionsOf(matched, ctx);
  const yango = await licenceVsYango(q, matched, day);
  const all = await uploads(q);
  const latest = all[0] || null;
  const baseUpload = all.find((u) => u.export_date <= exportDay) || null;
  const diff = baseUpload ? await diffAgainst(q, baseUpload, parsed.rows) : null;

  /* Where this file still has the old date of a paper somebody renewed and typed
     here (api/papers_of_people.js): the newer date is kept, and HR is told so
     before the file is loaded, because HR's own system is what is behind. */
  const typed = await typedPapers(q);
  const spine = typed.rows.length ? await personMap(q) : null;
  const typedNewer = !typed.rows.length ? [] : matched.flatMap((r) => {
    const persons = [...new Set((r.accounts || []).map((a) => (spine.ok ? spine.byAccount.get(a.ext_id) : null)).filter((x) => x != null))];
    const mine = typed.of({ persons, employees: [r] });
    return DOCS.filter((d) => mine[d.key] && r[d.expires] && r[d.expires] < mine[d.key].expires)
      .map((d) => ({ fleet_id: r.fleet_id, employee_id: r.employee_id, name: r.full_name, document: d.key, file_expires: r[d.expires], typed_expires: mine[d.key].expires, typed_on: mine[d.key].entered_on }));
  });

  const fleets = {};
  for (const r of parsed.rows) fleets[r.fleet_id] = (fleets[r.fleet_id] || 0) + 1;
  const count = (b) => matched.filter((r) => r.match_basis === b).length;
  const unheld = {};
  for (const r of matched) for (const u of r.unmatched_ids) unheld[u.platform] = (unheld[u.platform] || 0) + 1;
  const out = {
    ok: true, ...base, refusals: [], written: false,
    fleet_split: fleets,
    match: {
      by_platform_id: count('platform_id'), by_phone: count('phone'), unmatched: count('none'),
      fleet_disagreements: matched.filter((r) => r.fleet_mismatch).length,
      ids_not_held: unheld,
      how: 'By a platform id HR typed first; by phone (last nine digits) only for a row none of '
        + 'whose ids is held; never by name.',
    },
    proposals: {
      pairs: props.pairs.length,
      people: props.people,
      new: props.pairs.filter((p) => !known.has(keyOf(p))).length,
      already_proposed: props.pairs.filter((p) => known.has(keyOf(p)) && !known.get(keyOf(p)).verdict).length,
      already_decided: props.pairs.filter((p) => known.get(keyOf(p))?.verdict).length,
      already_one_person: props.already_one,
      list: props.pairs.map((p) => ({ fleet_id: p.fleet_id, employee_id: p.employee_id,
        name: p.employee_name, accounts: p.accounts,
        alias: { platform: p.alias_platform, ext_id: p.alias_ext_id },
        canonical: { platform: p.canonical_platform, ext_id: p.canonical_ext_id },
        status: known.get(keyOf(p))?.verdict || (known.has(keyOf(p)) ? 'pending' : 'new') })),
      note: 'Proposals go to the same-person queue under basis hr_roster. None is a merge.',
    },
    contradictions,
    licence_vs_yango: yango,
    expiry: expirySummary(parsed.rows, day),
    typed_newer: typedNewer,
    emirates_id_not_15_digits: parsed.notes.eid_not_15_digits || 0,
    against: diff,
    latest_on_file: latest ? { upload_id: Number(latest.id), export_date: latest.export_date } : null,
    older_than_latest: Boolean(latest && exportDay < latest.export_date),
    note: 'Nothing was written. Commit sends this same file again and writes exactly this.',
  };
  /* The rows themselves, for the commit — never serialised. Non-enumerable,
     so JSON.stringify of this preview cannot carry a document number even if
     a caller forgets to strip it, and a spread of it (`{ ...p }`) drops it. */
  Object.defineProperty(out, '_internal', { value: { matched, props }, enumerable: false });
  return out;
}

/* The counts a committed upload keeps as its summary. */
const summaryOf = (p) => ({
  fleet_split: p.fleet_split, match: p.match,
  proposals: { pairs: p.proposals.pairs, people: p.proposals.people, new: p.proposals.new },
  contradictions: p.contradictions.length,
  licence_vs_yango: { compared: p.licence_vs_yango.compared, differ: p.licence_vs_yango.differ,
    yango_older_by_over_a_year: p.licence_vs_yango.yango_older_by_over_a_year,
    hr_valid_yango_expired: p.licence_vs_yango.hr_valid_yango_expired },
  expiry: p.expiry,
  blanked: p.against ? p.against.blanked.map((b) => ({ column: b.column, rows: b.rows })) : [],
  dropped: p.against ? p.against.dropped.length : 0,
});

const ROW_COLS = ['upload_id', 'fleet_id', 'employee_id', 'full_name', 'phone', 'email',
  'hr_compliance_status', 'passport_no', 'passport_expires', 'emirates_id', 'emirates_id_expires',
  'licence_no', 'licence_expires', 'visa_expires', 'rta_permit_no', 'rta_permit_expires',
  'uber_id', 'careem_id', 'bolt_id', 'yango_id', 'yay_id', 'match_basis', 'matched_accounts'];
const DATE_COLS = new Set(['passport_expires', 'emirates_id_expires', 'licence_expires',
  'visa_expires', 'rta_permit_expires']);

/* ── THE COMMIT ───────────────────────────────────────────────────────────
   One transaction: the upload, every row, the proposals. The preview is run
   again INSIDE it, so a file that stopped being importable between preview
   and commit — the same bytes committed from a second tab — is refused here
   rather than written twice. Every JSONB value is bound as a string (the
   trap in docs/COVERAGE.md: an array binds as a Postgres array literal on
   node-postgres and is refused by a JSONB column; PGlite accepts it). */
export async function commitRoster(tq, bytes, { filename, exportDate, by, ip, expectSha, today }) {
  const p = await previewOf(tq, bytes, { filename, exportDate, today });
  if (!p.ok) return { ok: false, status: p.duplicate_of ? 409 : 400, preview: p };
  if (expectSha && expectSha !== p.sha256) {
    return { ok: false, status: 409, preview: { ...p, ok: false,
      refusals: ['this is not the file that was previewed — its sha256 differs. Preview it again.'] } };
  }
  const { matched, props } = p._internal;
  const [u] = await tq(
    `INSERT INTO hr_roster_upload
       (sha256, export_date, export_date_from, filename, byte_len, rows_read, uploaded_by,
        uploaded_ip, summary)
     VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9::jsonb) RETURNING id`,
    [p.sha256, p.export_date, p.export_date_from, filename || null, p.byte_len, p.rows_read,
      by, ip || null, JSON.stringify(summaryOf(p))]);
  const uploadId = Number(u.id);
  const rowVals = matched.map((r) => ROW_COLS.map((c) => {
    if (c === 'upload_id') return uploadId;
    if (c === 'matched_accounts') {
      return JSON.stringify(r.accounts.map((a) => ({ platform: a.platform, ext_id: a.ext_id,
        via: a.via, fleet_id: a.fleet_id, name: a.name })));
    }
    return r[c] ?? null;
  }));
  const per = ROW_COLS.length;
  const cast = (c, i) => `$${i}${DATE_COLS.has(c) ? '::date' : c === 'matched_accounts' ? '::jsonb' : ''}`;
  for (let s = 0; s < rowVals.length; s += 200) {
    const chunk = rowVals.slice(s, s + 200);
    const tuples = chunk.map((_, k) => `(${ROW_COLS.map((c, j) => cast(c, k * per + j + 1)).join(',')})`);
    await tq(`INSERT INTO hr_roster_row (${ROW_COLS.join(',')}) VALUES ${tuples.join(',')}`, chunk.flat());
  }
  let proposalsNew = 0;
  for (const x of props.pairs) {
    const [row] = await tq(
      `INSERT INTO hr_roster_proposal
         (fleet_id, employee_id, alias_platform, alias_ext_id, canonical_platform,
          canonical_ext_id, evidence, first_upload_id, last_upload_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)
       ON CONFLICT (fleet_id, employee_id, alias_ext_id, canonical_ext_id) DO UPDATE SET
         evidence = EXCLUDED.evidence,
         last_upload_id = GREATEST(hr_roster_proposal.last_upload_id, EXCLUDED.last_upload_id)
       RETURNING (xmax = 0) AS inserted`,
      [x.fleet_id, x.employee_id, x.alias_platform, x.alias_ext_id, x.canonical_platform,
        x.canonical_ext_id, x.evidence, uploadId]);
    if (row?.inserted) proposalsNew += 1;
  }
  return { ok: true, status: 200, upload_id: uploadId, preview: p,
    wrote: { rows: matched.length, proposals: props.pairs.length, proposals_new: proposalsNew } };
}

/* ── AN ACCOUNT CAME IN AFTER THE FILE DID ────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. The rows above are matched once, when the
   file is loaded. HR lists a driver before his first trip, so his row said "no
   account" until the next upload, and Papers due held him twice: once as HR's
   unmatched employee and once as the account. Run by src/persons.js after each
   pass, over the latest list only: the rows matched by no platform id, and those
   that name an account the pass just placed. What HR wrote is not touched, only
   which accounts the row is. Returns how many rows changed. */
export async function rematchLatest(q, placed = []) {
  const rows = await q(`SELECT upload_id::text AS upload_id, fleet_id, employee_id, full_name, phone, uber_id, careem_id, bolt_id, yango_id, yay_id, match_basis, matched_accounts FROM hr_roster_row
      WHERE upload_id = (SELECT id FROM hr_roster_upload ORDER BY export_date DESC, id DESC LIMIT 1)
        AND (match_basis <> 'platform_id' OR lower(uber_id) = ANY($1::text[]) OR lower(bolt_id) = ANY($1::text[]) OR lower(yango_id) = ANY($1::text[]))`, [placed.map((x) => String(x).toLowerCase())]);
  if (!rows.length) return 0;
  const key = (l) => (l || []).map((a) => `${a.platform}:${a.ext_id}`).sort().join('|');
  const moved = (await matchRows(q, rows)).filter((r) => r.accounts.length && (r.match_basis !== rows.find((x) => x.fleet_id === r.fleet_id && x.employee_id === r.employee_id).match_basis || key(r.accounts) !== key(accountsOf(r.matched_accounts))));
  if (!moved.length) return 0;
  const done = await q(`UPDATE hr_roster_row r SET match_basis = x.match_basis, matched_accounts = x.accounts
      FROM jsonb_to_recordset($1::jsonb) AS x(fleet_id text, employee_id text, match_basis text, accounts jsonb)
     WHERE r.upload_id = $2::bigint AND r.fleet_id = x.fleet_id AND r.employee_id = x.employee_id RETURNING r.employee_id`,
  [JSON.stringify(moved.map((r) => ({ fleet_id: r.fleet_id, employee_id: r.employee_id, match_basis: r.match_basis, accounts: r.accounts.map((a) => ({ platform: a.platform, ext_id: a.ext_id, via: a.via, fleet_id: a.fleet_id, name: a.name })) }))), rows[0].upload_id]);
  return done.length;
}

/* ── READING IT BACK ──────────────────────────────────────────────────────
   Every column the pages may see, and for each document number only whether
   one is on file. */
const PUBLIC_COLS = `r.upload_id, r.fleet_id, r.employee_id, r.full_name, r.phone, r.email,
  r.hr_compliance_status, r.uber_id, r.careem_id, r.bolt_id, r.yango_id, r.yay_id,
  r.match_basis, r.matched_accounts,
  to_char(r.passport_expires, 'YYYY-MM-DD') AS passport_expires,
  to_char(r.emirates_id_expires, 'YYYY-MM-DD') AS emirates_id_expires,
  to_char(r.licence_expires, 'YYYY-MM-DD') AS licence_expires,
  to_char(r.visa_expires, 'YYYY-MM-DD') AS visa_expires,
  to_char(r.rta_permit_expires, 'YYYY-MM-DD') AS rta_permit_expires,
  (r.passport_no IS NOT NULL) AS passport_on_file,
  (r.emirates_id IS NOT NULL) AS emirates_id_on_file,
  (r.licence_no IS NOT NULL) AS licence_on_file,
  (r.rta_permit_no IS NOT NULL) AS rta_permit_on_file,
  to_char(u.export_date, 'YYYY-MM-DD') AS export_date`;

const accountsOf = (v) => {
  if (Array.isArray(v)) return v;
  try { return JSON.parse(v || '[]'); } catch { return []; }
};

/* Why an HR platform id is not matched — measured, never assumed. */
async function unheldReasons(q) {
  let bolt = [];
  try {
    bolt = await q(
      `SELECT fleet_id, count(*) FILTER (WHERE driver_ext_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-')::int AS uuids
         FROM driver_platform_state WHERE platform = 'bolt' GROUP BY fleet_id`);
  } catch { bolt = []; }
  const boltUuids = new Map(bolt.map((b) => [b.fleet_id, b.uuids]));
  return (u, fleet) => {
    if (u.platform === 'yay') return 'FleetMirror does not collect YAY';
    if (u.platform === 'careem') return 'FleetMirror does not collect Careem';
    if (u.platform === 'bolt' && !(boltUuids.get(fleet) > 0)) {
      /* Only Bolt's list of drivers carries this id. */
      return `Bolt refuses ${FLEET[fleet] || fleet} the driver list that carries it`;
    }
    return `no ${PLATFORM[u.platform] || u.platform} account FleetMirror collects has it`;
  };
}

/* The whole roster as the page sees it: one entry per (fleet, employee_id)
   ever uploaded, the latest upload's people first and the ones a newer
   upload dropped marked "off the HR list since". */
/* `fleet`: ONE FLEET'S ROSTER, for a reader whose access covers one fleet
   (api/access/one_fleet.js; /api/hr-roster passes it, nothing else does).
   This answer was refused to such a reader because its people carried a
   fleet but its totals and upload history counted every fleet beside them —
   "on the list: 144" over a one-fleet table of 70. Narrowed:
     - the people are that fleet's HR rows, and every total is counted from
       them, so each count is a count OF the list beside it; `by_fleet` names
       that fleet alone rather than printing the other's as a zero;
     - an account HR's row matched that the database files under the OTHER
       fleet is left off the person (an id of the other fleet is the other
       fleet's record), and person_id follows the accounts that remain;
     - each upload's rows_read is that fleet's rows in it, and byte_len is
       null with the reason — one workbook holds both fleets, and its size is
       a measurement of both.
   Without `fleet` the answer is exactly what it was. */
export async function rosterView(q, { today = null, fleet = null } = {}) {
  const day = today || dubaiDay(new Date());
  let ups = await uploads(q);
  if (fleet && ups.length) {
    const mine = new Map((await q(
      `SELECT upload_id, count(*)::int n FROM hr_roster_row WHERE fleet_id = $1 GROUP BY upload_id`, [fleet]))
      .map((r) => [Number(r.upload_id), r.n]));
    ups = ups.map((u) => ({ ...u, rows_read: mine.get(Number(u.id)) ?? 0, byte_len: null,
      byte_len_absent: 'One HR workbook holds both fleets\' employees, so its size measures both; '
        + `rows_read counts this fleet's rows in it.` }));
  }
  if (!ups.length) {
    return { latest: null, uploads: [], people: [], totals: null, today: day,
      absent_reason: 'No HR roster has been uploaded yet. Nothing on this page can be counted until '
        + 'one is — the figures are absent, not zero.' };
  }
  const order = [...ups].reverse();                // oldest export first
  const pos = new Map(order.map((u, i) => [Number(u.id), i]));
  const latest = ups[0];
  const rows = await q(
    `SELECT ${PUBLIC_COLS} FROM hr_roster_row r JOIN hr_roster_upload u ON u.id = r.upload_id
      ${fleet ? 'WHERE r.fleet_id = $1' : ''}
      ORDER BY u.export_date, u.id`, fleet ? [fleet] : []);
  const spine = await personMap(q);
  const reason = await unheldReasons(q);
  const typed = await typedPapers(q);
  const byEmp = new Map();
  for (const r of rows) {
    const k = `${r.fleet_id}\u0000${r.employee_id}`;
    if (!byEmp.has(k)) byEmp.set(k, []);
    byEmp.get(k).push(r);
  }
  const people = [];
  for (const hist of byEmp.values()) {
    hist.sort((a, b) => pos.get(Number(a.upload_id)) - pos.get(Number(b.upload_id)));
    const last = hist[hist.length - 1];
    const lastPos = pos.get(Number(last.upload_id));
    const onList = Number(last.upload_id) === Number(latest.id);
    const offSince = onList ? null : (order[lastPos + 1]?.export_date || null);
    const documents = {};
    const hrDay = {};
    const renewals = [];
    for (const doc of DOCS) {
      /* A blank in the latest export is REPORTED, not read as the document
         vanishing: the last value HR filed is kept and marked with the export
         it came from. */
      const withDate = [...hist].reverse().find((h) => h[doc.expires]);
      const expires = withDate ? withDate[doc.expires] : null;
      const st = docStatus(expires, day);
      const onFileRow = doc.number ? [...hist].reverse().find((h) => h[`${doc.key}_on_file`]) : null;
      documents[doc.key] = {
        expires, days_left: st.days_left, status: st.status,
        expires_from_export: withDate && withDate !== last ? withDate.export_date : null,
        number_on_file: doc.number ? Boolean(onFileRow) : null,
        number_from_export: onFileRow && onFileRow !== last ? onFileRow.export_date : null,
        absent_reason: expires ? null
          : `no HR export on file carries a ${doc.label.toLowerCase()} expiry for this person`,
      };
      hrDay[doc.key] = withDate?.export_date || null;
      let prev = null;
      for (const h of hist) {
        const v = h[doc.expires];
        if (!v) continue;
        if (prev && v !== prev) renewals.push({ document: doc.key, from: prev, to: v, seen_in_export: h.export_date });
        prev = v;
      }
    }
    const matched = accountsOf(last.matched_accounts);
    const accounts = matched
      .filter((a) => !fleet || a.fleet_id === fleet)
      .map((a) => ({ ...a, person_id: spine.ok ? (spine.byAccount.get(a.ext_id) ?? null) : null }));
    const pids = [...new Set(accounts.map((a) => a.person_id).filter((x) => x != null))];
    /* A date a person typed from a renewed paper: the later of the two counts
       (api/papers_of_people.js). HR's own row stays as it was exported. */
    const mine = typed.of({ persons: pids, employees: [last] });
    for (const doc of DOCS) documents[doc.key] = paperThatCounts(documents[doc.key], mine[doc.key], { today: day, hrDay: hrDay[doc.key] });
    /* Held means matched to an account in ANY fleet — from every match, not
       only the ones shown. Built from the narrowed list, an HR id that
       matched an account filed under the other fleet came back as
       "unmatched", with the reason "no … account with this id is held in
       anything collected": false — it is held, outside the reader's access
       — and it printed the other fleet's account id (review, 2026-11-12).
       Unnarrowed, `accounts` IS every match, so nothing changes there. */
    const heldIds = new Set(matched.map((a) => `${a.platform}\u0000${String(a.ext_id).toLowerCase()}`));
    const unmatched = Object.entries(PLATFORM_COLUMNS).filter(([col, plat]) => last[col]
      && !heldIds.has(`${plat}\u0000${String(last[col]).toLowerCase()}`))
      .map(([col, plat]) => ({ platform: plat, ext_id: last[col], column: col,
        reason: reason({ platform: plat }, last.fleet_id) }));
    const live = Object.entries(documents).filter(([, d]) => ['expired', 'd30', 'd45', 'd90'].includes(d.status));
    const soonest = Object.entries(documents).filter(([, d]) => d.days_left != null)
      .sort((a, b) => a[1].days_left - b[1].days_left)[0] || null;
    people.push({
      fleet_id: last.fleet_id, employee_id: last.employee_id, name: last.full_name,
      phone: last.phone, email: last.email,
      hr_compliance_status: last.hr_compliance_status,
      on_list: onList, off_list_since: offSince, last_export_date: last.export_date,
      first_export_date: hist[0].export_date,
      match_basis: last.match_basis, accounts,
      person_id: pids.length === 1 ? pids[0] : null,
      person_ids: pids,
      unmatched_ids: unmatched,
      documents, renewals,
      anything_expiring: live.length > 0,
      soonest: soonest ? { document: soonest[0], days_left: soonest[1].days_left, status: soonest[1].status } : null,
    });
  }
  people.sort((a, b) => (Number(b.on_list) - Number(a.on_list))
    || ((a.soonest?.days_left ?? Infinity) - (b.soonest?.days_left ?? Infinity))
    || String(a.name || '').localeCompare(String(b.name || '')));
  const on = people.filter((p) => p.on_list);
  const expiring = Object.fromEntries(DOCS.map((d) => [d.key,
    Object.fromEntries(STATUS_ORDER.map((s) => [s, on.filter((p) => p.documents[d.key].status === s).length]))]));
  return {
    latest: { upload_id: Number(latest.id), export_date: latest.export_date, sha256: latest.sha256,
      rows_read: latest.rows_read, uploaded_by: latest.uploaded_by, uploaded_at: latest.uploaded_at },
    uploads: ups.map((u) => ({ ...u, id: Number(u.id) })),
    today: day,
    people,
    totals: {
      on_list: on.length,
      off_list: people.length - on.length,
      by_fleet: Object.fromEntries((fleet ? [fleet] : ['ecosine', 'egari'])
        .map((f) => [f, on.filter((p) => p.fleet_id === f).length])),
      matched: { platform_id: on.filter((p) => p.match_basis === 'platform_id').length,
        phone: on.filter((p) => p.match_basis === 'phone').length,
        none: on.filter((p) => p.match_basis === 'none').length },
      anything_expiring: on.filter((p) => p.anything_expiring).length,
      expiring,
    },
    absent_reason: null,
  };
}

/* What /api/compliance/drivers needs: the people on the LATEST export, each
   with the accounts they matched and their documents — expiry dates and
   whether a number is on file, never a number. */
export async function hrForCompliance(q, { today = null } = {}) {
  const v = await rosterView(q, { today });
  const people = v.people.filter((p) => p.on_list);
  /* A driver HR's list does not hold (a Bolt driver, or before the first list)
     can have a paper typed for him too: his dates come with his person record. */
  const day = today || dubaiDay(new Date());
  const typed = await typedPapers(q);
  const listed = new Set(people.flatMap((p) => p.person_ids));
  const typed_only = [...new Set(typed.rows.map((r) => r.person_id).filter((id) => id != null && !listed.has(id)))]
    .map((person_id) => ({ person_id, documents: typedOnly(typed.of({ persons: [person_id] }), day) }));
  if (!v.latest) return { latest: null, people: [], typed_only, absent_reason: v.absent_reason };
  return { latest: v.latest, people, typed_only, absent_reason: null };
}

/* ── THE ONE READ THAT SELECTS NUMBERS ────────────────────────────────────
   For /api/driver/profile, and only that route: the Emirates ID and the UAE
   licence number HR filed for the person whose accounts are `ids`, with
   HR's licence expiry. The operator's decision, 2026-09-23 — the driver page
   is where these two are shown. Passport and RTA-permit numbers are not
   selected here or anywhere. */
const eidText = (d) => (/^\d{15}$/.test(String(d || ''))
  ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7, 14)}-${d.slice(14)}` : (d || null));

/* THE LAST DAY OF A LICENCE, FOR WHO READS A PLATFORM'S RECORD. Papers due has
   put HR's date before a platform's since 2026-09-23. The alert "stand the
   driver down" and the plan's "Renew 4 driver licences" (src/insights.js,
   api/playbook_routes.js) went on reading the platform's alone, so a licence HR
   had renewed, or somebody typed here as renewed, was accused every night until
   the platform caught up. Asked for by account: { day, from } or nothing. HR's
   tables that cannot be read leave the platform's date standing. */
export async function licenceDays(q, { today = null } = {}) {
  const by = new Map(); const person = new Map();
  /* Two HR rows for one person: the sooner date, as Compliance takes it. */
  const sooner = (m, k, v) => { if (!m.has(k) || v.day < m.get(k).day) m.set(k, v); };
  try {
    const hr = await hrForCompliance(q, { today });
    const put = (d, { accounts = [], persons = [] }) => { if (!d?.expires) return; const v = { day: d.expires, from: d.source === 'typed' ? 'typed' : 'hr' };
      for (const a of accounts) sooner(by, String(a.ext_id), v); for (const p of persons) sooner(person, Number(p), v); };
    for (const p of hr.people) put(p.documents.licence, { accounts: p.accounts, persons: p.person_ids });
    for (const p of hr.typed_only) put(p.documents.licence, { persons: [p.person_id] });
    if (person.size) for (const r of await q(`SELECT driver_id::int AS id, external_id FROM driver_platform_id WHERE detached_at IS NULL AND driver_id = ANY($1::bigint[])`, [[...person.keys()]])) sooner(by, String(r.external_id), person.get(r.id));
  } catch { return new Map(); }
  return by;
}

/** The same for one person, by the accounts they hold, in the words of a row that
    already carries a platform's date; null where HR has none and it stands. */
export const licenceOf = (known, ids, today = dubaiDay(new Date())) => {
  const v = (ids || []).map((id) => known.get(String(id))).filter(Boolean).sort((a, b) => (a.day < b.day ? -1 : 1))[0];
  return v ? { licence_expires: v.day, licence_days_left: Math.round((Date.parse(v.day) - Date.parse(today)) / 864e5), licence_placeholder: false, licence_source: v.from } : null;
};

export async function hrForProfile(q, ids, { today = null } = {}) {
  const day = today || dubaiDay(new Date());
  const want = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!want.length) return null;
  let rows;
  try {
    rows = await q(
      `SELECT r.fleet_id, r.employee_id, r.full_name, r.hr_compliance_status, r.emirates_id,
              r.licence_no, to_char(r.licence_expires, 'YYYY-MM-DD') AS licence_expires,
              to_char(u.export_date, 'YYYY-MM-DD') AS export_date, u.id AS upload_id
         FROM hr_roster_row r JOIN hr_roster_upload u ON u.id = r.upload_id
        WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(r.matched_accounts) a
                       WHERE a ->> 'ext_id' = ANY($1::text[]))
        ORDER BY u.export_date DESC, u.id DESC`, [want]);
  } catch { return null; }
  /* What somebody typed from a renewed paper, by the person these accounts are
     or by HR's own number of him. The number on it is read here and nowhere
     else, for the two papers whose number this page shows. */
  /* A register that cannot be read hides a typed date, never the whole page:
     the profile itself says the register could not be read. */
  const persons = (await q(`SELECT DISTINCT driver_id::int AS id FROM driver_platform_id WHERE external_id = ANY($1::text[]) AND detached_at IS NULL`, [want]).catch(() => [])).map((r) => r.id);
  const typed = (await typedPapers(q)).of({ persons, employees: rows.map((r) => ({ fleet_id: r.fleet_id, employee_id: r.employee_id })) });
  const numbers = Object.fromEntries((await q(`SELECT kind, number FROM person_paper WHERE id = ANY($1::bigint[]) AND number IS NOT NULL`,
    [['licence', 'emirates_id'].map((k) => typed[k]?.id).filter(Boolean)])).map((r) => [r.kind, r.number]));
  const typedSays = (t) => `typed here on ${t.entered_on} from the new paper, by ${t.entered_by}`;
  if (!rows.length) {
    const t = typed.licence || typed.emirates_id;
    if (!t) return null;
    const own = docStatus(typed.licence?.expires || null, day);
    return { fleet_id: null, employee_id: null, name: null, hr_compliance_status: null, export_date: null, on_list: false,
      emirates_id: numbers.emirates_id ? eidText(numbers.emirates_id) : null, licence_no: numbers.licence || null,
      licence_expires: typed.licence?.expires || null, licence_days_left: own.days_left, licence_status: own.status,
      licence_source: typed.licence ? 'typed' : null, licence_says: typed.licence ? typedSays(typed.licence) : null, hr_licence_expires: null,
      other_employees: 0, source: typedSays(t) };
  }
  const [top] = await q(`SELECT id, to_char(export_date, 'YYYY-MM-DD') AS export_date
                           FROM hr_roster_upload ORDER BY export_date DESC, id DESC LIMIT 1`);
  const first = rows[0];
  const employees = [...new Set(rows.map((r) => `${r.fleet_id}\u0000${r.employee_id}`))];
  const own = docStatus(first.licence_expires, day);
  const lic = paperThatCounts({ expires: first.licence_expires, ...own }, typed.licence, { today: day, hrDay: first.export_date });
  const newId = typed.emirates_id && numbers.emirates_id;
  return {
    fleet_id: first.fleet_id, employee_id: first.employee_id, name: first.full_name,
    hr_compliance_status: first.hr_compliance_status,
    export_date: first.export_date,
    on_list: Number(first.upload_id) === Number(top?.id),
    emirates_id: eidText(newId || first.emirates_id),
    licence_no: (lic.source === 'typed' && numbers.licence) || first.licence_no || null,
    licence_expires: lic.expires,
    licence_days_left: lic.days_left,
    licence_status: lic.status,
    ...(lic.source === 'typed' ? { licence_source: 'typed', licence_says: typedSays(typed.licence), hr_licence_expires: first.licence_expires, licence_hr_disagrees: lic.hr_disagrees } : {}),
    other_employees: employees.length - 1,
    source: `HR roster, ${FLEET[first.fleet_id] || first.fleet_id} employee ${first.employee_id}, `
      + `export of ${first.export_date}`,
  };
}

/* ── THE QUEUE'S HALF ─────────────────────────────────────────────────────
   What #same-person shows of HR: proposals from the latest export that are
   not yet one person, the ones already answered, and every contradiction the
   latest export makes with what is held NOW — computed at read time, so a
   link somebody has since rejected stops being reported. */
export async function hrQueue(q) {
  let ups;
  try { ups = await uploads(q); } catch { return null; }
  if (!ups.length) return { latest: null, pending: [], decided: [], contradictions: [], withdrawn: 0, already_one: 0 };
  const latest = ups[0];
  const props = await q(
    `SELECT id, fleet_id, employee_id, alias_platform, alias_ext_id, canonical_platform,
            canonical_ext_id, evidence, first_upload_id, last_upload_id, verdict, decided_by,
            decided_at, decided_note
       FROM hr_roster_proposal ORDER BY fleet_id, employee_id, id`);
  const rows = await q(
    `SELECT fleet_id, employee_id, full_name, matched_accounts FROM hr_roster_row WHERE upload_id = $1`,
    [latest.id]);
  const matched = rows.map((r) => ({ ...r, accounts: accountsOf(r.matched_accounts) }));
  const ctx = await identityContext(q);
  const contradictions = contradictionsOf(matched, ctx);
  const emp = new Map(matched.map((r) => [`${r.fleet_id}\u0000${r.employee_id}`, r]));
  let withdrawn = 0;
  let alreadyOne = 0;
  const pending = [];
  const decided = [];
  for (const p of props) {
    const e = emp.get(`${p.fleet_id}\u0000${p.employee_id}`);
    const item = {
      proposal_id: Number(p.id), source: 'hr_roster', basis: 'hr_roster',
      fleet_id: p.fleet_id, employee_id: p.employee_id, employee_name: e?.full_name || null,
      alias: { platform: p.alias_platform, ext_id: p.alias_ext_id,
        name: e?.accounts.find((a) => a.ext_id === p.alias_ext_id)?.name || null },
      canonical: { platform: p.canonical_platform, ext_id: p.canonical_ext_id,
        name: e?.accounts.find((a) => a.ext_id === p.canonical_ext_id)?.name || null },
      accounts: (e?.accounts || []).filter((a) => a.via !== 'phone')
        .map((a) => ({ platform: a.platform, ext_id: a.ext_id })),
      evidence: p.evidence,
      verdict: p.verdict || null, decided_by: p.decided_by || null,
      decided_at: p.decided_at || null, decided_note: p.decided_note || null,
      on_latest_export: Number(p.last_upload_id) === Number(latest.id),
      contradicts: contradictions.filter((c) => c.accounts.some((a) =>
        a.ext_id === p.alias_ext_id || a.ext_id === p.canonical_ext_id))
        .map((c) => [`${c.title}.`, ...c.facts].join(' ')),
    };
    if (p.verdict) { decided.push(item); continue; }
    if (!item.on_latest_export) { withdrawn += 1; continue; }
    if (ctx.same(p.alias_ext_id, p.canonical_ext_id)) { alreadyOne += 1; continue; }
    pending.push(item);
  }
  return { latest: { upload_id: Number(latest.id), export_date: latest.export_date },
    pending, decided, contradictions, withdrawn, already_one: alreadyOne };
}

/* A verdict on an HR proposal. Recorded HERE and nowhere else: it folds
   nobody, writes nothing to driver_identity_link, and does not touch the
   register. */
export async function decideHr(q, id, verdict, { by = null, note = null } = {}) {
  const [row] = await q(`SELECT id FROM hr_roster_proposal WHERE id = $1`, [id]);
  if (!row) return null;
  if (verdict === 'undecided') {
    await q(`UPDATE hr_roster_proposal SET verdict = NULL, decided_by = NULL, decided_at = NULL,
               decided_note = NULL WHERE id = $1`, [id]);
  } else {
    await q(`UPDATE hr_roster_proposal SET verdict = $2, decided_by = $3, decided_at = now(),
               decided_note = $4 WHERE id = $1`, [id, verdict, by, note]);
  }
  return { id };
}
