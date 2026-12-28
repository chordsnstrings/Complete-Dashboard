/* A GARAGE VISIT IN A ROW, AND A PLACE FROM A MAP LINK: what the Garage page
   and the car page's Garage tab both draw.
   ─────────────────────────────────────────────────────────────────────────
   A visit is listed on two pages and must read the same on both: the work and
   the reason, the state in words, how late it is, and a cost that is absent
   until somebody enters a line. "No cost yet" is not AED 0.00: a repair under
   warranty can truly cost nothing, and the two must not look alike.

   Costs are their own access class (GAR). A reader without it gets the same
   rows with no cost column and one line saying why, never an empty column.

   parseMapsLink() reads a pasted Google Maps address IN THE BROWSER, so a
   garage's place can be set from the map without typing two long numbers. It
   takes only coordinates the text already carries and asks nobody: a short
   share link (maps.app.goo.gl) carries none, and says so. */
import { esc, fmt, money, countOf, tableFrom, foldRows, dayStr, dtStr } from './ui.js';
import { href } from './data.js';
import { WORK_TYPE, VISIT_STATE, OUT_REASONS, NO_CAR, labelOf } from './garage_model.js';
import { dueHtml, seesCosts, noName } from './garage_ui.js';

export const off = (t, title = null) => `<span class="ent-off"${title ? ` title="${esc(title)}"` : ''}>${esc(t)}</span>`;
/* Said once in a row: a second absent cell for the same reason is a dash. */
export const dash = (why) => off('\u2014', why);
export const workLabel = (code) => WORK_TYPE[code]?.label || (code ? String(code) : 'Work not said');
export const garageName = (n) => n || 'Garage not decided yet';
export const noon = (d) => `${String(d).slice(0, 10)}T12:00:00Z`;

/* A car's plate as a link to its garage page, or that the old invoice names none. */
export const carHtml = (plate) => (plate === NO_CAR ? off('no car named', 'The old invoice names no single car.') : plate ? `<a class="ent" href="${href('vehicle', plate, 'garage')}">${esc(plate)}</a>` : off('no plate'));
/* What a record loaded from a file says of itself, wherever it is listed. */
export const historyHtml = (v) => (v.history ? `<div class="th-soft" title="Loaded from a file, not recorded as it happened">old record${v.history.undated ? ', day not known' : ''}</div>` : '');

export const isOpenVisit = (v) => !v.voided && !v.back_at && VISIT_STATE[v.state]?.open !== false;

/* A cost is a sum of lines, so null means no line was entered yet. */
export const costHtml = (c, waits = null) => `${c && c.total != null ? `<span class="num">${esc(money(c.total))}</span>` : waits != null ? '' : off('no cost yet')}${waits != null ? `<div class="dim">${esc(money(waits))} waits for a second person</div>` : ''}`;

export function stateHtml(v) {
  if (v.voided) return `${off('cancelled')}<div class="dim">${esc(v.voided.reason || 'no reason given')}</div>`;
  const word = VISIT_STATE[v.state]?.label || v.state || 'state not given';
  return v.back_at ? `${esc(word)}<div class="dim">${esc(dayStr(v.back_at))}</div>` : esc(word);
}
function workHtml(v) {
  const r = v.repeat_of;
  return `<a class="ent" href="${href('garage-visit', v.id)}">${esc(workLabel(v.work_type))}</a>`
    + (v.kind === 'accident' ? '<div class="th-soft">after an accident</div>' : '') + historyHtml(v)
    + (v.reason ? `<div class="dim gv-why">${esc(v.reason)}</div>` : '')
    + (r ? `<div class="th-bad">${esc(r.days_ago ? `same work ${countOf(r.days_ago, 'day')} before` : 'same work the same day')}, <a class="lnk" href="${href('garage-visit', r.visit_id)}">${esc(r.garage || 'garage not named')}</a></div>` : '');
}
/* `car: false` on the car's own page, where every row is that car. */
export function visitsTable(rows, { car = true, costs = seesCosts() } = {}) {
  return tableFrom([...rows], [
    car ? { label: 'Car', key: 'plate', render: (v) => carHtml(v.plate)
      + `<div class="dim">${esc([v.make, v.model].filter(Boolean).join(' '))}</div>` } : null,
    { label: 'Work', key: 'work_type', sortValue: (v) => workLabel(v.work_type), render: workHtml },
    { label: 'Garage', key: 'garage', render: (v) => (v.garage ? esc(v.garage) : off(garageName(null))) },
    { label: 'State', key: 'state', sortValue: (v) => (VISIT_STATE[v.state]?.label || ''), render: stateHtml },
    { label: 'Went in', key: 'in_at', render: (v) => esc(v.history ? dayStr(v.in_at) : dtStr(v.in_at)) },
    { label: 'Expected back', key: 'expected_back', render: (v) => dueHtml(v.expected_back, { open: isOpenVisit(v) }) },
    { label: 'Days', key: 'days', num: true, render: (v) => (v.days == null ? off('not known', v.history ? 'An old invoice gives one day, not how long the car stayed.' : null) : esc(fmt(v.days))) },
    { label: 'Responsible', key: 'responsible', render: (v) => (v.responsible ? esc(v.responsible) : v.history ? dash('An old record names nobody.') : off(noName('nobody yet'))) },
    costs ? { label: 'Cost', key: 'cost', num: true, sortValue: (v) => v.cost?.total ?? null, render: (v) => costHtml(v.cost, v.cost_waits) } : null,
  ].filter(Boolean), { sortable: true, sortId: car ? 'gvisits' : 'gcar', cards: true, cardLead: car ? 'plate' : 'work_type',
    onRow: (v) => { location.hash = href('garage-visit', v.id); } });
}

/* The same work on the same car again. Whether the first garage still owes the
   repair is the question that matters, so it is worded, and unknown says so. */
export const warrantyAnswer = (r) => (r.under_warranty === true ? '<span class="th-good">Yes, ask the garage</span>'
  : r.under_warranty === false ? 'No, it had ended' : off('not known', 'None was entered on the first visit\u2019s lines, or it is by kilometers and they were not written down.'));
export function repeatsTable(host, rows, { car = true, costs = seesCosts() } = {}) {
  const leg = (x) => (x ? `<a class="ent" href="${href('garage-visit', x.visit_id)}">${esc(dayStr(x.at))}</a><div class="dim">${esc(garageName(x.garage))}</div>`
    + (costs ? `<div class="dim">${x.cost == null ? 'no cost yet' : esc(money(x.cost))}</div>` : '') : off('not known'));
  foldRows(host, tableFrom([...rows], [
    car ? { label: 'Car', key: 'plate', render: (r) => `<a class="ent" href="${href('vehicle', r.plate, 'garage')}">${esc(r.plate)}</a>`
      + `<div class="dim">${esc([r.make, r.model].filter(Boolean).join(' '))}</div>` } : null,
    { label: 'Work', key: 'work_type', sortValue: (r) => workLabel(r.work_type), render: (r) => esc(workLabel(r.work_type))
      + (r.times > 2 ? `<div class="th-bad">${esc(countOf(r.times, 'time'))}</div>` : '') },
    { label: 'First time', key: 'first', sortValue: (r) => r.first?.at || null, render: (r) => leg(r.first) },
    { label: 'Again', key: 'again', sortValue: (r) => r.again?.at || null, render: (r) => leg(r.again) },
    { label: 'Days between', key: 'days_between', num: true, render: (r) => esc(fmt(r.days_between)) },
    { label: 'Same garage', key: 'same_garage', sortValue: (r) => (r.same_garage ? 1 : 0), render: (r) => (r.same_garage ? 'Yes' : 'No') },
    { label: 'Still under warranty', key: 'under_warranty', sortValue: (r) => (r.under_warranty == null ? null : r.under_warranty ? 1 : 0), render: warrantyAnswer },
  ].filter(Boolean), { sortable: true, sortId: 'grep', cards: true, cardLead: car ? 'plate' : 'work_type' }),
  { shown: 20, total: rows.length, noun: 'repeat', key: 'garage-repeats' });
}
export const outReason = (o) => labelOf(OUT_REASONS, o?.reason) || 'reason not given';

/* ── a place from a pasted map link ───────────────────────────────────── */
const N = '(-?\\d{1,3}(?:\\.\\d+)?)';
const SHORT = /(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/)/i;
/* In order of trust: the pin itself, then a searched point, then the middle of
   the map, which can be off the pin by however far the reader had scrolled. */
const PATTERNS = [
  { re: new RegExp(`!3d${N}!4d${N}`), from: 'the pin' },
  { re: new RegExp(`[?&](?:q|query|destination|daddr|ll|center)=(?:loc:)?${N}(?:,|%2C)\\+?(?:%20)?${N}(?:&|$|\\()`, 'i'), from: 'the point in the link' },
  { re: new RegExp(`/(?:search|place|dir)/(?:[^@]*/)?${N}(?:,|%2C)[+ ]?(?:%20)?${N}(?:[/?]|$)`, 'i'), from: 'the point in the link' },
  { re: new RegExp(`@${N},${N}`), from: 'the middle of the map' },
  { re: new RegExp(`^\\s*${N}\\s*[,;\\s]\\s*${N}\\s*$`), from: 'the two numbers' },
];
export function parseMapsLink(text) {
  const t = String(text ?? '').trim();
  if (!t) return { error: 'Paste a Google Maps link, or two numbers like 25.1234, 55.1234.' };
  for (const { re, from } of PATTERNS) {
    /* The last pin in a link is the place itself; earlier ones are stops. */
    const all = [...t.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))];
    const m = all[all.length - 1];
    if (!m) continue;
    const lat = Number(m[1]); const lng = Number(m[2]);
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const away = lat < 22 || lat > 27 || lng < 51 || lng > 57;
    return { lat: +lat.toFixed(6), lng: +lng.toFixed(6), from, warn: away ? 'This place is outside the UAE. Check the link.' : null };
  }
  if (SHORT.test(t)) return { error: 'A short link does not carry the place. Open it, then copy the long address from the browser.' };
  return { error: 'No place was found in that link. Open the place on the map and copy the address again.' };
}
