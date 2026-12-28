/* HR ROSTER — the operator's HR export, the documents on it, and the upload.
   ──────────────────────────────────────────────────────────────────────────
   Two parts. The roster: one row per person on the latest HR export, each
   document with its expiry, a status and whether a number is on file — never
   the number — plus the people a newer export dropped, marked "off the HR list
   since". And the import: choose the .xlsx, see what it would do, then commit
   it on purpose.

   ── HOW OLD THE DATES ARE (side stage, 2026-12-25) ────────────────────────
   The dates are HR's, as of the day of the export, and every countdown runs
   from today. Measured on production: one export, 93 days old, and of its 86
   documents now past their date, 71 lapsed AFTER HR exported it — 46 of the
   52 driver permits. Any of those may have been renewed and this page would
   not know. So the age leads the page, and a document that lapsed after the
   export says so.

   The same measurement answers "HR says compliant and the licence is
   expired". Of the 15 people that describes, 11 were in date on the day of the
   export: HR's label was right when it was written. Only 4 had a document
   already past its date. The two cases are worded apart (hrLabelCell).

   ── WHAT THE PAGE WILL NOT SAY ───────────────────────────────────────────
   It does not show a document number. The API does not send one (the driver
   page is the one place the Emirates ID and the licence number are shown, by
   the operator's decision); the table says how many numbers HR filed.

   It does not present HR's "Compliance Status" as this product's verdict. It
   is HR's own word, under its own heading, beside what the dates say.

   It does not count what it cannot count. Before the first upload there is no
   roster, and every figure is absent with that reason, not zero. A document
   with no date sorts last; it is never "valid" and never "expired". */
import { el, esc, panel, note, loading, kpiRow, tableFrom, entity, pill, sourceLabel,
  dateStr, fmt, foldRows, countOf, glance, glanceBand, bandTiles, absenceBand, pageFoot, chanChip, dayField } from './ui.js';
import { api, href, adminHeader, saidBy, sendOnce } from './data.js';
import { fleetLabel, fleetList, allFleetsLabel, closedBlock, who, NOT_SHOWN } from './access.js';
import { mayKeepPapers, openUnder, paperFrom, plainDays, hrSays, renewButton, renewedForm } from './people_ui.js';
/* The page's answer line and Act-on strip (answers.js). */
import { answer } from './answers.js';

/* The same five names on every table and tile here, and in the answer line
   (answers.js DOC_NAMES). */
const DOCS = [
  ['passport', 'Passport'], ['emirates_id', 'Emirates ID'], ['licence', 'Licence'],
  ['visa', 'Visa'], ['rta_permit', 'RTA driver permit'],
];
const NAME = Object.fromEntries(DOCS);
const BUCKETS = [['expired', 'Expired'], ['d30', 'Due within 30 days'], ['d45', 'Due in 31–45 days'], ['d90', 'Due in 46–90 days'],
  ['ok', 'Over 90 days'], ['missing', 'No date from HR']];
const DUE = new Set(['d30', 'd45', 'd90']);
const lower = (k) => (/^(Emirates|RTA)/.test(NAME[k]) ? NAME[k] : NAME[k].toLowerCase());
/* After this many days the age of the export is a warning, not a note: HR
   exports monthly at most, and 30 days is this page's own first bucket. */
export const STALE_AFTER = 30;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const exportAge = (v) => (v?.latest?.export_date && v.today ? daysBetween(v.latest.export_date, v.today) : null);

/* The one count of people and documents behind the tiles, the filters and the
   answer line: the people on the latest export, by their documents. */
export function hrCounts(v) {
  const on = (v.people || []).filter((p) => p.on_list);
  const docs = (p) => Object.values(p.documents || {});
  const expired = (p) => docs(p).some((d) => d.status === 'expired');
  const due = (p) => docs(p).some((d) => DUE.has(d.status));
  const lapsed = on.flatMap(docs).filter((d) => d.status === 'expired');
  return { people: on.length, expired: on.filter(expired).length, due: on.filter(due).length,
    both: on.filter((p) => expired(p) && due(p)).length,
    docs_expired: lapsed.length, docs_expired_since: lapsed.filter((d) => d.expires > v.latest.export_date).length,
    isExpired: expired, isDue: due };
}

/* The fleets' names come from the platforms (access.js fleetLabel), not from a
   map here. */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const dateFromName = (n) => (/active-drivers-(\d{4}-\d{2}-\d{2})\.xlsx$/i.exec(String(n || '')) || [])[1] || null;

/* How soon, in words: "180d ago expired" and "48d ≤90 days" had to be decoded. */
const soon = (d) => (d.days_left == null ? null
  : d.days_left < 0 ? `expired ${countOf(-d.days_left, 'day')} ago`
    : d.days_left === 0 ? 'expires today'
      : `due in ${countOf(d.days_left, 'day')}`);
const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/* One document, as a cell: what it means today, then its date. Expired is a
   word and a color; a date inside HR's 90 days is bold; the rest is plain. */
const docCell = (exportDate) => (d) => {
  if (!d) return '<span class="ent-off">—</span>';
  if (!d.expires) return `<span class="ent-off" title="${esc(d.absent_reason || '')}">No date from HR</span>`;
  const main = d.status === 'expired' ? `<span style="color:var(--sem-neg)">${esc(cap1(soon(d)))}</span>`
    : DUE.has(d.status) ? `<b>${esc(cap1(soon(d)))}</b>` : `Valid to ${esc(dateStr(d.expires))}`;
  const under = [d.status === 'ok' ? '' : esc(dateStr(d.expires)),
    d.status === 'expired' && d.expires > exportDate ? 'after the export' : '',
    /* A blank in the latest export is not the document vanishing: this is the
       last date HR filed, and it says which export it came from. */
    d.expires_from_export ? `from the ${esc(dateStr(d.expires_from_export))} export, blank in the latest` : '',
    /* A renewed paper typed here (RUN P9): whose date it is, and HR's own when
       its list still has the old one. */
    d.source === 'typed' ? esc(paperFrom(d)) : '', hrSays(d) ? esc(hrSays(d)) : ''].filter(Boolean).join(' · ');
  return main + (under ? `<div class="dim">${under}</div>` : '');
};

/* What the dates say: the document that lapses first, named, then the others.
   The column sorts by that first document — sorted by licence, as it was, the
   table hid the 52 driver permits. */
function datesCell(p) {
  if (!p.soonest) return '<span class="ent-off">No dates from HR</span>';
  const first = p.soonest.document;
  const of = (f) => DOCS.filter(([k]) => k !== first && p.documents[k] && f(p.documents[k])).map(([k]) => lower(k));
  const ex = of((d) => d.status === 'expired'), due = of((d) => DUE.has(d.status)), none = of((d) => !d.expires);
  const lead = `${esc(NAME[first])} ${esc(soon(p.soonest))}`;
  const live = p.soonest.status === 'expired' || DUE.has(p.soonest.status);
  const rest = [ex.length ? `Also expired: ${ex.join(', ')}` : '', due.length ? `${live ? 'Also due' : 'Due'} within 90 days: ${due.join(', ')}` : '',
    none.length ? `No date: ${none.join(', ')}` : ''].filter(Boolean);
  return (p.soonest.status === 'expired' ? `<span style="color:var(--sem-neg)">${lead}</span>`
    : live ? `<b>${lead}</b>` : `${none.length ? 'Every date is over 90 days away' : 'All in date'}<div class="dim">first to expire: ${lead}</div>`)
    + (rest.length ? `<div class="dim">${rest.map(esc).join('<br>')}</div>` : '');
}

/* HR's word, as of its export. A good label beside a lapsed document is only a
   contradiction where the document had already lapsed on the day of the export. */
const hrLabelCell = (exportDate) => (p) => {
  if (!p.hr_compliance_status) return '<span class="ent-off" title="HR’s export carries no label for this person">—</span>';
  const label = esc(cap1(String(p.hr_compliance_status).toLowerCase()));
  if (!/^compliant$/i.test(p.hr_compliance_status)) return label;
  const lapsed = DOCS.filter(([k]) => p.documents[k]?.status === 'expired');
  const before = lapsed.filter(([k]) => p.documents[k].expires <= exportDate).map(([k]) => lower(k));
  if (before.length) return `${label}<div class="dim" data-contra>but its own date for the ${esc(before.join(' and '))} had already passed</div>`;
  return label + (lapsed.length ? '<div class="dim">in date that day, expired since</div>' : '');
};

function numbersCell(p) {
  const kept = DOCS.filter(([k]) => p.documents[k] && p.documents[k].number_on_file != null);
  const no = kept.filter(([k]) => !p.documents[k].number_on_file).map(([k]) => lower(k));
  return `${kept.length - no.length} of ${kept.length}${no.length ? `<div class="dim">none for the ${esc(no.join(' and '))}</div>` : ''}`;
}

/* Where a person's row opens: their person page when the spine places them,
   the account's page when one account and no person, plain text otherwise. */
const opens = (p) => (p.person_id != null ? `p${p.person_id}` : (p.accounts.length === 1 ? p.accounts[0].ext_id : null));
const severalPeople = (p) => (p.person_ids.length > 1
  ? `<div class="dim" title="HR files these accounts under one employee; FleetMirror holds them as ${p.person_ids.length} people. See Possible duplicates.">${p.person_ids.length} people in FleetMirror</div>` : '');

/* Each matched account opens the existing driver page — by person where the
   spine places it, by the account otherwise — and degrades to a plain pill,
   never a broken link, if it has neither (test/interlinking.test.mjs). */
function accountsCell(p) {
  const held = p.accounts.map((a) => {
    const target = a.person_id != null ? `p${a.person_id}` : a.ext_id;
    /* A channel chip (ui.js chanChip): the same <a>/<span class="pill plat">
       under the old skin, and the channel's swatch beside the word under the
       page contract. Label and title go in raw; chanChip escapes them once. */
    const label = `${sourceLabel(a.platform)}${a.via === 'phone' ? ' · phone' : ''}`;
    const title = `${sourceLabel(a.platform)} account ${a.ext_id} — matched ${a.via === 'phone' ? 'by phone' : 'by the id HR filed'}`;
    return chanChip(a.platform, { label, title, href: target ? href('driver', target) : null });
  }).join(' ');
  /* An id HR filed that FleetMirror cannot find, and why that is so, under the
     table (notFound): hovering was the only way to read it. */
  const not = p.unmatched_ids.map((u) => `<div class="dim" title="${esc(u.reason)}">${esc(notHeld(u.platform))}</div>`).join('');
  if (!held && !not) {
    return '<span class="ent-off" title="HR files no platform id for this person and their phone is on no record FleetMirror holds">Not linked to any account</span>';
  }
  return [held, not].filter(Boolean).join(' ');
}

const NOT_COLLECTED = new Set(['yay', 'careem']);
const notHeld = (pl) => (NOT_COLLECTED.has(pl) ? `${pl === 'yay' ? 'YAY' : sourceLabel(pl)}: not collected by FleetMirror`
  : `${sourceLabel(pl)} id from HR not found in ${sourceLabel(pl)} data`);
function notFound(rows) {
  const by = new Map();
  for (const p of rows) for (const u of p.unmatched_ids) {
    const k = `${u.platform}|${u.reason}`;
    if (!by.has(k)) by.set(k, { ...u, n: 0 });
    by.get(k).n += 1;
  }
  return [...by.values()].sort((a, b) => b.n - a.n)
    .map((u) => `${countOf(u.n, 'driver')}, ${u.platform === 'yay' ? 'YAY' : sourceLabel(u.platform)} id not matched: ${u.reason}.`);
}

function rosterTable(people, v, shut = false) {
  const at = v.latest.export_date;
  const cell = docCell(at);
  const off = people.some((p) => !p.on_list);
  return tableFrom(people, [
    { label: 'Driver', key: 'name', render: (p) => entity('driver', opens(p), p.name || p.employee_id) + severalPeople(p) },
    { label: 'Fleet', key: 'fleet_id', render: (p) => esc(fleetLabel(p.fleet_id) || p.fleet_id) },
    ...(shut ? [] : [{ label: 'By the dates, today', key: 'soonest', sortValue: (p) => p.soonest?.days_left ?? null, render: datesCell }]),
    { label: `HR’s own label (${dateStr(at)})`, key: 'hr_compliance_status', render: hrLabelCell(at) },
    ...(shut ? [] : DOCS).map(([k, label]) => ({ label, key: `doc_${k}`, sortValue: (p) => p.documents[k]?.days_left ?? null, render: (p) => cell(p.documents[k]) })),
    ...(shut ? [] : [{ label: 'Numbers held', key: 'numbers', sortValue: (p) => DOCS.filter(([k]) => p.documents[k]?.number_on_file).length, render: numbersCell }]),
    { label: 'Platform accounts', key: 'accounts', sortValue: (p) => p.accounts.length, render: accountsCell },
    { label: 'HR employee number', key: 'employee_id', render: (p) => `<span class="mono">${esc(p.employee_id)}</span>` },
    /* Only where somebody was removed: with nobody gone it read "on the list"
       143 times. */
    ...(off ? [{ label: 'In latest export', key: 'on_list', sortValue: (p) => (p.on_list ? 1 : 0),
      render: (p) => (p.on_list ? 'Yes' : `No, removed by the export of ${esc(dateStr(p.off_list_since))}`) }] : []),
    ...(mayKeepPapers() ? [{ label: 'Action', render: (p) => renewButton(`data-fleet="${esc(p.fleet_id)}" data-emp="${esc(p.employee_id)}"`) }] : []),
  ], { sortable: true, sortId: 'hr-roster', defaultSort: { key: 'soonest', dir: 'asc' } });
}

/* ── the preview, as a reader needs it ───────────────────────────────────── */
function renderPreview(host, p) {
  host.innerHTML = '';
  if (!p.ok && p.unread) {                    // the request was refused, and nobody looked at the file
    host.append(note(p.refusals[0], 'warn'), el('p', 'cap', 'Nothing was written.'));
    return;
  }
  if (!p.ok) {
    host.append(note(`This file cannot be imported${p.refusals?.length > 1 ? `, for ${p.refusals.length} reasons` : ''}:`, 'warn'));
    const ul = el('ul', 'hr-refusals');
    (p.refusals || ['the server gave no reason']).forEach((r) => ul.append(el('li', null, esc(r))));
    host.append(ul);
    host.append(el('p', 'cap', 'Nothing was written.'));
    return;
  }
  const m = p.match || {};
  host.append(kpiRow([
    { key: 'hrp-rows', label: 'Rows read', value: fmt(p.rows_read),
      sub: Object.entries(p.fleet_split || {}).map(([f, n]) => `${fleetLabel(f) || f} ${fmt(n)}`).join(' · ') },
    { key: 'hrp-id', label: 'Matched by platform id', value: fmt(m.by_platform_id), sub: 'the id HR typed' },
    { key: 'hrp-phone', label: 'Matched by phone', value: fmt(m.by_phone), sub: 'no id of theirs is held' },
    { key: 'hrp-none', label: 'Not matched', value: fmt(m.unmatched), sub: 'never matched by name' },
    { key: 'hrp-props', label: 'New same-person proposals', value: fmt(p.proposals?.new),
      sub: `${countOf(p.proposals?.people || 0, 'person', 'people')} · none is a merge` },
    { key: 'hrp-contra', label: 'Contradictions', value: fmt((p.contradictions || []).length),
      sub: 'with links already held' },
    { key: 'hrp-lic', label: 'Licence dates unlike Yango’s', value: fmt(p.licence_vs_yango?.differ),
      sub: `of ${fmt(p.licence_vs_yango?.compared || 0)} compared` },
  ]));
  host.append(el('p', 'cap', `The export of ${dateStr(p.export_date)} (${p.export_date_from === 'filename'
    ? 'from the filename' : 'as entered'}). ${esc(m.how || '')}`));
  if (m.fleet_disagreements) {
    host.append(note(`${countOf(m.fleet_disagreements, 'row')} name a platform id FleetMirror files under the other fleet.`, 'warn'));
  }
  if (p.older_than_latest) {
    host.append(note(`This export is older than the latest one on file (${dateStr(p.latest_on_file?.export_date)}). `
      + 'It will be kept as history and does not change who is on the list.', 'warn'));
  }
  if (p.emirates_id_not_15_digits) {
    host.append(note(`${countOf(p.emirates_id_not_15_digits, 'Emirates ID')} on this file ${p.emirates_id_not_15_digits === 1 ? 'is' : 'are'} not fifteen digits. `
      + 'Kept as typed and not corrected.', 'warn'));
  }

  /* The expiry summary, per document, relative to today in Dubai. */
  const ex = p.expiry || {};
  const exRows = DOCS.map(([k, label]) => ({ doc: label, ...(ex[k] || {}) }));
  const exP = panel('Document expiry on this file', `Relative to today in Dubai, ${dateStr(p.today)}`, 'hr-preview-expiry');
  exP.body.append(tableFrom(exRows, [
    { label: 'Document', key: 'doc' },
    ...BUCKETS.map(([k, label]) => ({ label, key: k, num: true, render: (r) => fmt(r[k] ?? 0) })),
  ], { compact: true }));
  host.append(exP.panel);

  if ((p.contradictions || []).length) {
    const cp = panel('Where HR contradicts a link already held',
      'Each will also show on Possible duplicates, beside the link or the proposal it concerns', 'hr-preview-contra');
    const ul = el('ul', 'hr-refusals');
    p.contradictions.forEach((c) => ul.append(el('li', null, esc(c.evidence))));
    cp.body.append(ul);
    host.append(cp.panel);
  }
  if ((p.proposals?.list || []).length) {
    const pp = panel('Same-person proposals this file makes',
      'Platform ids HR files under one employee. They go to Possible duplicates for somebody to answer; nothing is merged', 'hr-preview-props');
    pp.body.append(tableFrom(p.proposals.list, [
      { label: 'Employee', key: 'employee_id', render: (x) => `${esc(fleetLabel(x.fleet_id) || x.fleet_id)} <span class="mono">${esc(x.employee_id)}</span>` },
      { label: 'Name', key: 'name' },
      { label: 'Accounts HR groups', key: 'accounts', render: (x) => x.accounts.map((a) => chanChip(a.platform, { title: a.ext_id })).join(' ') },
      { label: 'Status', key: 'status', render: (x) => ({ new: pill('new', 'info'), pending: pill('already waiting'),
        same: pill('answered: one person', 'ok'), different: pill('answered: two people') }[x.status] || esc(x.status)) },
    ], { compact: true }));
    host.append(pp.panel);
  }
  const y = p.licence_vs_yango || {};
  if ((y.rows || []).length) {
    const lp = panel('Licence dates HR and Yango disagree on',
      `${fmt(y.yango_older)} where Yango's date is older, ${fmt(y.yango_older_by_over_a_year)} of them by more than a year; `
      + `${fmt(y.hr_valid_yango_expired)} HR says valid and Yango says expired. FleetMirror uses HR's date.`, 'hr-preview-yango');
    lp.body.append(tableFrom(y.rows, [
      { label: 'Employee', key: 'employee_id', render: (x) => `${esc(fleetLabel(x.fleet_id) || x.fleet_id)} <span class="mono">${esc(x.employee_id)}</span>` },
      { label: 'Name', key: 'name' },
      { label: 'HR', key: 'hr_expires', render: (x) => esc(dateStr(x.hr_expires)) },
      { label: 'Yango', key: 'yango_expires', render: (x) => esc(dateStr(x.yango_expires)) },
      { label: 'Days apart', key: 'days_apart', num: true, render: (x) => fmt(x.days_apart) },
    ], { compact: true, sortable: true, sortId: 'hr-yango', defaultSort: { key: 'days_apart', dir: 'desc' } }));
    host.append(lp.panel);
  }
  const newer = p.typed_newer || [];
  if (newer.length) {
    const np = panel('Papers renewed here, which this file still has with the old date', `${countOf(newer.length, 'paper')}. The later date goes on counting. Ask HR to correct its list`, 'hr-preview-typed');
    np.body.append(tableFrom(newer, [
      { label: 'Name', key: 'name', render: (x) => esc(x.name || x.employee_id) }, { label: 'Paper', key: 'document', render: (x) => esc(NAME[x.document]) },
      { label: 'In this file', key: 'file_expires', render: (x) => esc(dateStr(x.file_expires)) }, { label: 'Typed here', key: 'typed_expires', render: (x) => esc(dateStr(x.typed_expires)) },
      { label: 'Typed on', key: 'typed_on', render: (x) => esc(dateStr(x.typed_on)) }], { compact: true }));
    host.append(np.panel);
  }
  const a = p.against;
  if (a) {
    const ap = panel(`Against the export of ${dateStr(a.against.export_date)}`, null, 'hr-preview-against');
    ap.body.append(el('p', 'cap', `${countOf(a.dropped.length, 'person', 'people')} on that export ${a.dropped.length === 1 ? 'is' : 'are'} not on this one and will read “removed by the export of ${dateStr(p.export_date)}”. Nobody is deleted. `
      + `${countOf(a.added, 'person', 'people')} ${a.added === 1 ? 'is' : 'are'} new.`));
    if (a.dropped.length) {
      ap.body.append(el('p', 'cap', `Leaving the list: ${a.dropped.slice(0, 12).map((d) => `${esc(fleetLabel(d.fleet_id) || d.fleet_id)} ${esc(d.employee_id)}`).join(', ')}${a.dropped.length > 12 ? ` and ${a.dropped.length - 12} more` : ''}.`));
    }
    if (a.blanked.length) {
      ap.body.append(note(`Columns filled on the earlier export and blank on this one: ${a.blanked.map((b) => `${b.column} (${countOf(b.rows, 'row')})`).join(', ')}. ${a.note}`, 'warn'));
    }
    host.append(ap.panel);
  }
}

const PICKS = [['expired', 'Expired document'], ['due', 'Due within 90 days'], ['unlinked', 'Not linked to a platform account']];

/* `only` comes from the address (#hr-roster/expired, /due, /unlinked), so a
   tile's "Who exactly?" is a link that can be sent to somebody. */
export async function renderHrRoster(root, only = null) {
  root.innerHTML = '';
  /* The mockup's order: how old the dates are, the counts, the documents, the
     drivers, then the upload and its history. */
  const banner = el('div'); root.append(banner);
  const AKB = glanceBand(root, null);
  const head = el('div'); root.append(head); loading(head);
  const expiryP = panel('Documents by expiry status', null, 'hr-expiry');
  const rosterP = panel('Drivers, soonest expiry first', 'One line for each person on HR’s export.', 'hr-roster');
  const importP = panel('Upload a new HR export', 'HR’s active-drivers workbook. Preview it first: nothing is saved until you commit.', 'hr-import');
  const histP = panel('Upload history', 'Every export is kept. An older one uploaded late is history only.', 'hr-uploads');
  root.append(expiryP.panel, rosterP.panel, importP.panel, histP.panel);
  [expiryP.body, rosterP.body, histP.body].forEach((b) => loading(b));

  /* ── the import form ─────────────────────────────────────────────────── */
  const form = el('div', 'depform');
  const fileW = el('div', 'depfield');
  fileW.append(el('label', 'deplabel', 'Workbook (.xlsx)'));
  const file = el('input', 'depinput depfile');
  file.type = 'file'; file.accept = '.xlsx,' + XLSX;
  const drop = el('div', 'depnote hr-drop', 'Choose the file, or drop it here. It needs the sheet “Drivers” with HR’s 44 columns in order.');
  fileW.append(file, drop);
  const dateW = el('div', 'depfield');
  dateW.append(el('label', 'deplabel', 'Export date'));
  const dateIn = el('input', 'depinput');
  dateIn.type = 'date';
  const dateNote = el('div', 'depnote', 'The file name does not say. Enter the day HR exported it.');
  dateW.append(dayField(dateIn), dateNote);
  dateW.hidden = true;
  /* Signed in, the uploader is the account: the server records that whatever
     the form sends (api/access/actor.js), so a box asking for a name asked for
     something it then ignored. Not signed in, a name is still asked for. */
  const me = who.signedIn && who.kind === 'user' && who.user?.email ? who.user.label || who.user.email : null;
  const whoW = el('div', 'depfield');
  whoW.append(el('label', 'deplabel', 'Uploaded by'));
  const whoIn = el('input', 'depinput');
  whoIn.type = 'text'; whoIn.maxLength = 60; whoIn.placeholder = 'your name';
  if (me) { whoIn.value = me; whoIn.readOnly = true; }
  whoW.append(whoIn, el('div', 'depnote', me ? 'Taken from your sign-in.' : 'Sign in and this is filled in for you.'));
  form.append(fileW, dateW, whoW);
  importP.body.append(form);
  const actions = el('div', 'btnrow');
  const previewBtn = el('button', 'btn', 'Preview (saves nothing)');
  const commitBtn = el('button', 'btn primary', 'Commit this export');
  previewBtn.type = 'button'; commitBtn.type = 'button';
  previewBtn.disabled = true; commitBtn.disabled = true;
  actions.append(previewBtn, commitBtn);
  importP.body.append(actions);
  const out = el('div', 'hr-preview');
  out.dataset.panel = 'hr-preview';
  importP.body.append(out);

  let bytes = null;
  let fname = null;
  let previewed = null;
  const headers = () => ({ 'content-type': XLSX, ...adminHeader() });
  const qs = (extra = {}) => {
    const u = new URLSearchParams({ filename: fname || '' });
    if (!dateFromName(fname) && dateIn.value) u.set('export_date', dateIn.value);
    for (const [k, v] of Object.entries(extra)) if (v) u.set(k, v);
    return u.toString();
  };
  const take = async (f) => {
    if (!f) return;
    fname = f.name; bytes = await f.arrayBuffer();
    previewed = null; commitBtn.disabled = true; out.innerHTML = '';
    dateW.hidden = Boolean(dateFromName(fname));
    previewBtn.disabled = false;
    drop.textContent = `${f.name} — ${fmt(Math.round(f.size / 1024))} KB. Preview it to see what it would do.`;
  };
  file.onchange = () => take(file.files && file.files[0]);
  importP.panel.addEventListener('dragover', (e) => { e.preventDefault(); });
  importP.panel.addEventListener('drop', (e) => {
    e.preventDefault();
    take(e.dataTransfer?.files?.[0]);
  });
  const send = async (path) => {
    let r;
    try { r = await sendOnce(path, { headers: headers(), body: bytes }); } catch (e) { return { ok: false, unread: true, refusals: [e.message] }; }
    let body = null;
    try { body = await r.json(); } catch { body = null; }
    /* WHY IT WAS REFUSED, IN THE SERVER'S WORDS. The gate's refusals are
       { error, detail } and carry no list, so an HR officer was told "the server
       gave no reason" under an answer that gave one; and every 401 was called a
       missing admin token, to people who were signed in (ULM audit, 2026-12-28).
       The token is named only when it is the token the server refused. */
    if (r.status === 401 && body?.error === 'unauthorized') {
      return { ok: false, unread: true, refusals: ['Uploading needs you to be signed in, or the admin token typed on the Settings page.'] };
    }
    if (body?.ok || body?.refusals?.length || body?.needs_export_date) return body;
    return { ok: false, unread: true, refusals: [saidBy(body, r.status)] };
  };
  previewBtn.onclick = async () => {
    if (!bytes) return;
    loading(out);
    const p = await send(`/api/hr-roster/preview?${qs()}`);
    if (p.needs_export_date) dateW.hidden = false;
    renderPreview(out, p);
    previewed = p.ok ? p : null;
    commitBtn.disabled = !previewed;
  };
  commitBtn.onclick = async () => {
    if (!previewed) return;
    if (whoIn.value.trim().length < 2) {
      out.prepend(note('Say who is uploading before committing: it is recorded with the upload.', 'warn'));
      whoIn.focus();
      return;
    }
    commitBtn.disabled = true;
    const r = await send(`/api/hr-roster/commit?${qs({ by: whoIn.value.trim(), expect_sha: previewed.sha256 })}`);
    const res = el('div', 'hr-result');
    res.dataset.panel = 'hr-result';
    if (r.ok) {
      res.append(note(r.note || 'Written.', null));
      previewed = null;
      await draw();
    } else {
      res.append(note(`Not written: ${(r.refusals || []).join(' · ') || 'the server gave no reason'}`, 'warn'));
      commitBtn.disabled = false;
    }
    out.prepend(res);
  };

  /* ── the roster and the history ──────────────────────────────────────── */
  let fleetPick = '';
  let landed = false;
  let pick = PICKS.some(([k]) => k === only) ? only : '';
  let showOff = false;
  const draw = async () => {
    let v;
    /* With options, so the answer is never served from the page's own
       stale-while-revalidate copy: after a commit the redraw must be the
       roster the commit wrote, not the one from before it. */
    try { v = await api('/api/hr-roster', { method: 'GET' }); } catch (e) {
      head.innerHTML = '';
      /* Not shown to this reader (a one-fleet reader: the totals and the
         upload history count every fleet) is an answer with a reason, not a
         read that failed. */
      if (e?.name === 'WithheldError') head.append(closedBlock({ view: 'hr-roster', title: 'This is not shown to your role', detail: e.message }));
      else head.append(note(`The HR documents could not be read: ${String(e && e.message ? e.message : e)}`, 'warn'));
      /* The headings go too: "Drivers, soonest expiry first" over nothing read
         as an export with no drivers on it. */
      AKB.band.remove(); expiryP.panel.remove(); rosterP.panel.remove(); histP.panel.remove();
      return;
    }
    head.innerHTML = '';
    if (!v.latest) {
      /* ABSENT WITH THE REASON — no tiles, no zeros (and under the contract
         no empty 00 band either). */
      AKB.band.remove(); expiryP.panel.remove();
      answer(root, 'hr-roster', v);
      head.append(note(v.absent_reason, 'warn'));
      rosterP.body.innerHTML = '';
      rosterP.body.append(el('p', 'cap', 'Upload HR’s export below. The drivers appear here once it is committed.'));
      histP.body.innerHTML = '';
      histP.body.append(el('p', 'cap', 'Nothing has been uploaded.'));
      return;
    }
    const t = v.totals;
    /* Management reads who is on the list and the totals, and not each person's
       documents: they come as null, and the page stopped on the first one. */
    const shut = v.people.length > 0 && v.people.every((p) => p.documents == null);
    if (shut) v.people.forEach((p) => { p.documents = {}; });
    const c = hrCounts(v);
    const age = exportAge(v);
    const at = dateStr(v.latest.export_date);
    answer(root, 'hr-roster', { ...v, counts: c, age, stale_after: STALE_AFTER });
    banner.innerHTML = '';
    const fresh = note('', age > STALE_AFTER ? 'warn' : null);
    fresh.dataset.hr = 'as-of';
    fresh.innerHTML = `<b>HR data as of ${esc(at)}</b>, ${age ? `${esc(countOf(age, 'day'))} old` : 'today'}.`
      + (age > STALE_AFTER ? ' Upload the latest export.' : '');
    banner.append(fresh);

    const doc = (k) => t.expiring[k] || {};
    const fleets = Object.entries(t.by_fleet || {}).map(([f, n]) => `${fleetLabel(f)} ${fmt(n)}`).join(' · ');
    const HR_TILES = [
      { key: 'hr-on-list', label: `Drivers on HR’s export (${at})`, value: fmt(t.on_list), sub: fleets },
      { key: 'hr-expired', label: 'People with an expired document', value: fmt(c.expired), hero: true,
        sub: c.docs_expired ? `${countOf(c.docs_expired, 'document')}, ${fmt(c.docs_expired_since)} lapsed after the export` : 'none by HR’s dates',
        to: c.expired ? href('hr-roster', 'expired') : null },
      { key: 'hr-due', label: 'People with a document due within 90 days', value: fmt(c.due),
        sub: c.both ? `${fmt(c.both)} of them also hold an expired one` : null, to: c.due ? href('hr-roster', 'due') : null },
      { key: 'hr-rta', label: 'RTA driver permits expired', value: fmt(doc('rta_permit').expired ?? 0), sub: `+${fmt(doc('rta_permit').d30 ?? 0)} due within 30 days` },
      { key: 'hr-licence', label: 'Licences expired', value: fmt(doc('licence').expired ?? 0), sub: `+${fmt(doc('licence').d30 ?? 0)} due within 30 days` },
      { key: 'hr-matched', label: 'Linked to a platform account', value: fmt(t.matched.platform_id + t.matched.phone),
        sub: `${fmt(t.matched.platform_id)} by id · ${fmt(t.matched.phone)} by phone` },
      { key: 'hr-unlinked', label: 'Not linked to any platform account', value: fmt(t.matched.none),
        sub: t.matched.none ? 'no known id, no known phone' : null, to: t.matched.none ? href('hr-roster', 'unlinked') : null },
      /* One export on file has nothing to be compared with: "0 removed" was a
         count nobody had made. */
      v.uploads.length > 1 ? { key: 'hr-off-list', label: 'Removed by a later export', value: fmt(t.off_list), sub: 'kept here, not deleted' }
        : { key: 'hr-off-list', label: 'Removed by a later export', na: 'Only one export uploaded' },
    ];
    if (shut) HR_TILES.forEach((x, i) => { if (x.key === 'hr-expired' || x.key === 'hr-due') HR_TILES[i] = { key: x.key, label: x.label, hero: x.hero, na: NOT_SHOWN }; });
    AKB.tilesHost.innerHTML = '';
    glance(AKB.tilesHost, bandTiles(HR_TILES).tiles);

    /* ── documents by expiry status, for the people on the latest export ── */
    expiryP.body.innerHTML = '';
    const on = v.people.filter((p) => p.on_list);
    const exRows = DOCS.map(([k, label]) => ({ doc: label, ...doc(k), total: t.on_list,
      since: on.filter((p) => p.documents[k]?.status === 'expired' && p.documents[k].expires > v.latest.export_date).length }));
    const sum = (k) => fmt(exRows.reduce((a, r) => a + (Number(r[k]) || 0), 0));
    const cols = [BUCKETS[0], ...(shut ? [] : [['since', 'Expired after the export']]), ...BUCKETS.slice(1), ['total', 'Total']];
    expiryP.body.append(tableFrom(exRows, [
      { label: 'Document', key: 'doc' },
      ...cols.map(([k, label]) => ({ label, key: k, num: true, render: (r) => fmt(r[k] ?? 0) })),
    ], { compact: true, foot: { doc: 'All documents', ...Object.fromEntries(cols.map(([k]) => [k, sum(k)])) } }));
    const undated = exRows.filter((r) => r.missing).map((r) => `no ${r.doc === 'RTA driver permit' || r.doc === 'Emirates ID' ? r.doc : r.doc.toLowerCase()} date for ${countOf(r.missing, 'person', 'people')}`);
    expiryP.body.append(el('p', 'cap', `${shut ? '' : '“Expired after the export” is part of “Expired”: HR may have renewed those.'}${undated.length ? ` HR filed ${undated.join(' and ')}.` : ''}`));
    const cmp = el('p', 'cap');
    cmp.dataset.hr = 'compliance';
    expiryP.body.append(cmp);
    complianceLine(cmp, doc('licence').expired ?? 0);

    /* ── the drivers ─────────────────────────────────────────────────────── */
    rosterP.body.innerHTML = '';
    const bar = el('div', 'filters');
    const fleetSel = el('select');
    fleetSel.setAttribute('aria-label', 'Fleet');
    fleetSel.innerHTML = [['', allFleetsLabel()], ...fleetList().map((f) => [f.id, f.name])]
      .map(([k, l]) => `<option value="${esc(k)}"${k === fleetPick ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const btns = PICKS.filter(([k]) => !shut || k === 'unlinked').map(([k, label]) => { const b = el('button', null, label); b.type = 'button'; b.dataset.filter = k; return b; });
    const offBtn = el('button', null, ''); offBtn.type = 'button'; offBtn.dataset.filter = 'removed';
    bar.append(fleetSel, ...btns, ...(t.off_list ? [offBtn] : []));
    const shown = el('p', 'cap');
    const tableHost = el('div');
    /* A handle for the roster's own table: the expiry summary below is a
       second table inside the same panel. */
    tableHost.dataset.hr = 'roster-table';
    rosterP.body.append(bar, shown, tableHost);
    const why = el('div');
    rosterP.body.append(why);
    const paint = () => {
      const PASS = { expired: c.isExpired, due: c.isDue, unlinked: (p) => p.match_basis === 'none' };
      const rows = v.people.filter((p) => (!fleetPick || p.fleet_id === fleetPick) && (showOff || p.on_list) && (!pick || PASS[pick](p)));
      btns.forEach((b, i) => { const isOn = PICKS[i][0] === pick; b.className = isOn ? 'on' : ''; b.setAttribute('aria-pressed', String(isOn)); b.textContent = `${isOn ? '✓ ' : ''}${PICKS[i][1]}`; });
      offBtn.className = showOff ? 'on' : ''; offBtn.setAttribute('aria-pressed', String(showOff));
      offBtn.textContent = `${showOff ? '✓ ' : ''}Show the ${fmt(t.off_list)} removed`;
      tableHost.innerHTML = '';
      if (!rows.length) tableHost.append(note('Nobody in this selection.'));
      else {
        const table = rosterTable(rows, v, shut);
        /* A paper renewed between two exports: its new last day, typed here. */
        table.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do="renewed"]'); if (!b) return;
          const p = rows.find((x) => x.fleet_id === b.dataset.fleet && String(x.employee_id) === b.dataset.emp); const first = p.soonest?.document || null;
          openUnder(table, b, (host, cancel) => renewedForm(host, { title: `A renewed paper of ${p.name || p.employee_id}`, who: { fleet_id: p.fleet_id, employee_id: p.employee_id }, kind: first && p.soonest.days_left <= 90 ? first : null, cancel,
            done: async (o) => { await draw(); const n = note(plainDays(o.sentence), 'ok'); n.dataset.fx = 'keep'; rosterP.panel.before(n); n.scrollIntoView({ block: 'center' }); } })); });
        foldRows(tableHost, table, { shown: 12, total: rows.length, noun: 'driver', key: 'hr-roster' });
      }
      shown.textContent = `Showing ${fmt(rows.length)} of ${countOf(t.on_list + (showOff ? t.off_list : 0), 'driver')}.`;
      why.innerHTML = '';
      for (const line of notFound(rows)) why.append(el('p', 'cap', esc(line)));
    };
    fleetSel.onchange = () => { fleetPick = fleetSel.value; paint(); };
    btns.forEach((b) => { b.onclick = () => { pick = pick === b.dataset.filter ? '' : b.dataset.filter; paint(); }; });
    offBtn.onclick = () => { showOff = !showOff; paint(); };
    paint();
    if (only && pick === only && !landed) { landed = true; rosterP.panel.scrollIntoView?.({ block: 'start' }); }

    histP.body.innerHTML = '';
    histP.body.append(tableFrom(v.uploads, [
      { label: 'Export date', key: 'export_date', render: (u) => `${esc(dateStr(u.export_date))}<div class="dim">${u.export_date_from === 'filename' ? 'from the file name' : 'typed in'}</div>` },
      { label: 'Drivers', key: 'rows_read', num: true, render: (u) => fmt(u.rows_read) },
      /* The name exactly as recorded is in the tooltip. */
      { label: 'Uploaded by', key: 'uploaded_by', render: (u) => `<span title="recorded as: ${esc(u.uploaded_by)}">${esc(String(u.uploaded_by || '').replace(/\s*\(via [^)]*\)$/i, '') || '—')}</span>` },
      { label: 'Uploaded on', key: 'uploaded_at', render: (u) => esc(dateStr(u.uploaded_at)) },
      { label: 'File', key: 'filename', render: (u) => `<span title="file fingerprint (SHA-256): ${esc(u.sha256)}">${esc(u.filename || 'not named')}</span>` },
    ], { compact: true }));
    histP.body.append(el('p', 'cap', `${countOf(v.uploads.length, 'export')} on file. The same file cannot be uploaded twice.`));
    hrAbsence(root, v);
  };
  await draw();
}

/* Compliance counts more expired licences than this page, and neither said why:
   it also reads the date a platform holds for a driver HR has none for (57 on
   production, 6 of them HR's). Its own total is read, not worked out again; it
   is fetched after the page is drawn, and without it the sentence stands. Asked
   for with a method, so a changed answer after an upload cannot redraw the page
   and take "what was written" off it. */
async function complianceLine(host, here) {
  const link = `<a href="${href('compliance')}">Papers due</a>`;
  host.innerHTML = `${link} counts more expired licences: it adds platform dates for drivers without an HR date.`;
  try {
    const n = (await api('/api/compliance/drivers', { method: 'GET' }))?.people_totals?.expired;
    if (Number.isFinite(Number(n)) && Number(n) > here) {
      host.innerHTML = `${link} counts <b>${fmt(n)}</b> expired licences: it adds platform dates for drivers without an HR date.`;
    } else if (n != null) host.innerHTML = `${link} also uses platform licence dates for drivers without an HR date.`;
  } catch { /* the sentence without the number is still true */ }
}

/* ── what this page does not know ───────────────────────────────────────── */
function hrAbsence(root, v) {
  root.querySelectorAll('section.absence').forEach((n) => n.remove());
  const t = v.totals || {};
  const missing = DOCS.reduce((a, [k]) => a + (Number((t.expiring || {})[k]?.missing) || 0), 0);
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Renewals since the export', fig: null, none: 'Only those typed here',
      why: `Other dates are HR\u2019s of ${dateStr(v.latest.export_date)}. Press Renewed for a new paper.` },
    { label: 'Document numbers', fig: null, none: 'Held, not shown',
      why: 'This page counts them and never shows one. Visa numbers are not kept.' },
    { label: 'A date HR did not file', hl: missing > 0, fig: missing ? `${fmt(missing)} documents` : null, none: 'None',
      why: missing ? 'HR filed no expiry date for these, so they are neither in date nor expired.' : 'Every document on the latest export carries a date.' },
    { label: 'Drivers not linked to any platform account', fig: t.matched?.none ? countOf(t.matched.none, 'person', 'people') : null, none: 'None',
      why: 'No id or phone HR filed for them matches a FleetMirror record.' },
  ]);
  pageFoot({ colophon: [`HR export of ${dateStr(v.latest.export_date)}`, countOf(t.on_list, 'driver')] }, root);
}
