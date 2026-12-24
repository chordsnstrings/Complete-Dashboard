/* WHERE THE MONEY IS — the fleet page (Money › first).
   ─────────────────────────────────────────────────────────────────────
   The operator, 2026-12-24: "we need an easy option for the operations to
   understand where the money is". docs/WHERE-THE-MONEY-PLAN.md, Phase 1;
   the arithmetic is api/where_money_routes.js and is not repeated here.

   One question per section, in the order operations ask them:
     00  how much was earned, and where is it now (the six places)
     01  how riders paid turned into what was earned, platform by platform
     02  what each place is made of, and when the owed money lands
     03  who is holding cash (oldest first) — the list the desk works from
     04  what is unexplained, and why
   A place the data cannot measure is ABSENT WITH ITS REASON (the house
   rule): "With the office" before any hand-in is recorded says so in the
   tile, and "With drivers" says AT MOST for exactly that reason. Nothing
   here prints 0.00 for a figure nobody recorded.

   Read-only in Phase 1: the Received button and hotel "Mark paid" are
   Phase 2 and reuse the existing hand-in form (entry_form.js). */
import { el, esc, panel, loading, note, kpiRow, tableFrom, money, contract, glance, glanceBand, bandTiles,
  absenceBand, pageFoot, countOf } from './ui.js';
import { q, windowLabel, href, personAddr } from './data.js';
import { canOpenView } from './access.js';
import { NEUTRAL } from './tokens.js';

const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
const COLOURS = { bank: NEUTRAL.ink, office: NEUTRAL.ink2, drivers: NEUTRAL.grey, owed_platforms: NEUTRAL.grey2, owed_hotels: NEUTRAL.hair };
const dm = (iso) => {
  if (!iso) return '—';
  const [, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}`;
};
const aed = (v) => (v == null ? '—' : money(v, 'AED'));

/* What a place's tile says. AT MOST and AT LEAST go on the figure, where
   they cannot be missed; the reason goes in the sub-line. */
export function placeTile(p) {
  if (!p) return null;
  if (p.value == null) return { label: p.label, value: null, na: p.absent_reason || 'not measured for these dates', who: false };
  const prefix = p.at_most ? 'at most ' : p.at_least ? 'at least ' : '';
  let sub = '';
  if (p.key === 'bank') sub = p.at_least ? `not counted: ${p.at_least_reason}`
    : p.parts.filter((x) => x.value != null).map((x) => `${x.label.replace(/ for these days$/, '')} ${money(x.value)}`).join(' · ');
  else if (p.key === 'office') sub = p.at_least ? 'cash a supervisor took at the hotel; no driver hand-in is recorded yet' : 'cash handed in, as recorded';
  else if (p.key === 'drivers') sub = p.at_most ? p.at_most_reasons[0] : 'cash collected, less card and hand-ins';
  else if (p.key === 'owed_platforms') sub = (p.lands || []).length ? `next lands ${dm(p.lands[0].on)} · ${p.lands.length} payment${p.lands.length === 1 ? '' : 's'} due` : 'nothing waiting';
  else if (p.key === 'owed_hotels') sub = 'charged to a room or a salary; nothing records a payment';
  else if (p.key === 'unexplained') sub = p.reasons.length ? `${countOf(p.reasons.length, 'reason')} itemised below` : 'everything is placed';
  return { label: p.label, value: `${prefix}${money(p.value)}`, sub, who: false, key: `where-${p.key}` };
}

/* The bar: the five measured places as shares of what was earned. Drawn
   here rather than with stackedBar, which folds small segments and drops
   negative ones — Unexplained can be negative, so it is printed beside the
   bar, never inside it. */
function placeBar(places, earned) {
  const bar = el('div', 'where-bar');
  bar.setAttribute('role', 'img');
  const shown = places.filter((p) => p.key !== 'unexplained' && p.value != null && p.value > 0);
  bar.setAttribute('aria-label', `Where the ${money(earned)} is now: ${shown.map((p) => `${p.label} ${money(p.value)}`).join(', ')}`);
  Object.assign(bar.style, { display: 'flex', height: '22px', border: `1px solid ${NEUTRAL.ink}`, margin: '12px 0 6px' });
  if (!(earned > 0)) return bar;
  for (const p of shown) {
    const seg = el('div');
    Object.assign(seg.style, { width: `${Math.min(100, (100 * p.value) / earned).toFixed(2)}%`, background: COLOURS[p.key] || NEUTRAL.faint });
    seg.title = `${p.label} ${money(p.value)}`;
    bar.append(seg);
  }
  return bar;
}

export async function renderWhere(root) {
  root.innerHTML = '';
  loading(root);
  let d;
  try {
    d = await q('/api/money/where');
  } catch (e) {
    root.innerHTML = '';
    root.append(note(`Where the money is could not be read: ${String(e.message || e)}`, 'bad'));
    return;
  }
  root.innerHTML = '';
  const ak = contract();
  const P = Object.fromEntries((d.places || []).map((p) => [p.key, p]));
  const top = d.top || {};

  /* ── 00 ─────────────────────────────────────────────────────────── */
  const TILES = [
    top.earned == null
      ? { label: 'Earned', value: null, na: top.earned_absent_reason || 'not measured for these dates', hero: true, who: false }
      : { label: 'Earned', value: money(top.earned), hero: true, who: false, key: 'where-earned',
        sub: `riders paid ${money(top.riders_paid)}, less fees ${money(Math.abs(top.fees || 0))}, plus tips and refunds ${money(top.adjustments || 0)}` },
    ...['bank', 'office', 'drivers', 'owed_platforms', 'owed_hotels', 'unexplained'].map((k) => placeTile(P[k])).filter(Boolean),
  ];
  const reasons = Object.fromEntries(TILES.filter((t) => t.na).map((t) => [t.label, t.na]));
  if (ak) {
    const AKB = glanceBand(root, windowLabel());
    glance(AKB.tilesHost, bandTiles(TILES, { reasons }).tiles);
  } else {
    /* The classic row has no absence cell: the reason goes in the sub-line. */
    root.append(kpiRow(TILES.map((t) => (t.value == null ? { ...t, value: '—', sub: t.na } : t))));
  }
  const checkLine = el('p', 'where-check');
  if (d.check?.unexplained != null) {
    const parts = (d.places || []).filter((p) => p.key !== 'unexplained').map((p) => `<b class="num">${esc(p.value == null ? '—' : money(p.value))}</b>`);
    checkLine.innerHTML = `Check: ${parts.join(' + ')} + unexplained <b class="num">${esc(money(d.check.unexplained))}</b>`
      + ` = <b class="num">${esc(money(d.check.earned))}</b> earned`;
  } else {
    checkLine.textContent = `No check line: ${top.earned_absent_reason || 'what was earned is not measured for these dates'}.`;
  }
  root.append(placeBar(d.places || [], top.earned), checkLine);

  /* ── 01 From riders to earned ───────────────────────────────────── */
  const p1 = panel('From riders to earned, by platform', 'Each platform on its own terms: what riders paid, what it kept, what it passed on', 'where-top');
  p1.body.append(tableFrom((top.by_platform || []).map((b) => ({ ...b, name: PLATFORM[b.platform] || b.platform })), [
    { label: 'Platform', key: 'name' },
    { label: 'Riders paid', key: 'riders_paid', num: true, render: (r) => aed(r.riders_paid) },
    { label: 'Fee or commission', key: 'fee', num: true, render: (r) => (r.fee == null ? `<span class="dim">${esc(r.absent_reason || 'not measured')}</span>` : aed(r.fee)) },
    { label: 'Tips and refunds', key: 'adjustments', num: true, render: (r) => aed(r.adjustments) },
    { label: 'Earned', key: 'earned', num: true, render: (r) => (r.earned == null ? '—' : `<b>${esc(money(r.earned))}</b>`) },
  ], { compact: true }));
  /* How each is measured, under the table rather than as a column: a column
     of sentences made every row a paragraph tall at phone width. */
  const basis = el('ul', 'where-basis');
  for (const b of top.by_platform || []) if (b.basis) basis.append(el('li', 'dim', `${esc(PLATFORM[b.platform] || b.platform)}: ${esc(b.basis)}`));
  if (basis.children.length) p1.body.append(basis);
  root.append(p1.panel);

  /* ── 02 What each place holds ───────────────────────────────────── */
  const p2 = panel('What each place holds', 'Each place, part by part, with the reason wherever a part is not measured', 'where-places');
  const rows = [];
  for (const p of d.places || []) {
    if (p.key === 'unexplained') continue;
    for (const x of p.parts || []) {
      rows.push({ place: p.label, part: x.label, value: x.value, why: x.value == null ? (x.absent_reason || '') : (x.note || '') });
    }
    if (p.note) rows.push({ place: p.label, part: '', value: undefined, why: p.note });
  }
  p2.body.append(tableFrom(rows, [
    { label: 'Where it is', key: 'place' },
    { label: 'Part', key: 'part', render: (r) => `${esc(r.part)}${r.why ? `<div class="dim">${esc(r.why)}</div>` : ''}` },
    { label: 'AED', key: 'value', num: true, render: (r) => (r.value === undefined ? '' : r.value == null ? '<span class="dim">not measured</span>' : esc(money(r.value))) },
  ], { compact: true }));
  const lands = P.owed_platforms?.lands || [];
  if (lands.length) {
    p2.body.append(el('h3', '', 'When the owed money lands'));
    p2.body.append(tableFrom(lands.map((l) => ({ ...l, name: PLATFORM[l.platform] || l.platform })), [
      { label: 'Platform', key: 'name' },
      { label: 'Fleet', key: 'fleet' },
      { label: 'Expected', key: 'on', render: (r) => `${esc(dm(r.on))}${r.overdue ? ' <b>· overdue</b>' : ''}` },
      { label: 'AED', key: 'amount', num: true, render: (r) => esc(money(r.amount)) },
    ], { compact: true }));
  }
  root.append(p2.panel);

  /* ── 03 Who is holding cash ─────────────────────────────────────── */
  const people = d.collect?.people || [];
  const p3 = panel('Who is holding cash', 'Oldest cash first. The desk collects from the top of this list', 'where-collect');
  p3.body.append(note(d.collect?.note || '', 'warn'));
  const canDriver = canOpenView('driver', 'money');
  p3.body.append(tableFrom(people.slice(0, 200), [
    { label: 'Driver', key: 'name', render: (r) => (canDriver && r.person_id
      ? `<a href="${esc(href('driver', personAddr(r.person_id), 'money'))}">${esc(r.name || 'Driver')}</a>` : esc(r.name || 'Driver'))
      + `<div class="dim">${esc((r.platforms || []).map((x) => PLATFORM[x] || x).join(' · '))}</div>` },
    { label: 'Fleet', key: 'fleet_id' },
    { label: 'Cash collected', key: 'collected', num: true, render: (r) => esc(money(r.collected)) },
    { label: 'Paid by card', key: 'paid_by_card', num: true, render: (r) => (r.paid_by_card == null ? '<span class="dim">not split</span>' : esc(money(r.paid_by_card))) },
    { label: 'Handed in', key: 'handed_in', num: true, render: (r) => esc(money(r.handed_in)) },
    { label: 'With driver', key: 'with_driver', num: true, render: (r) => `<b>${esc(money(r.with_driver))}</b>` },
    { label: 'Oldest from', key: 'oldest_open_day', render: (r) => esc(dm(r.oldest_open_day)) },
  ], { compact: true, sortable: true }));
  if (people.length > 200) p3.body.append(note(`${people.length - 200} more drivers hold cash; the first 200 are shown, oldest cash first.`));
  if (d.collect?.unplaced_cash > 0) {
    p3.body.append(note(`${money(d.collect.unplaced_cash)} of cash was taken on accounts not yet placed on a person, so it is in With drivers but on nobody’s row here.`));
  }
  root.append(p3.panel);

  /* ── 04 Unexplained, and why ────────────────────────────────────── */
  const ux = P.unexplained || { reasons: [] };
  const p4 = panel('Unexplained, and why', 'Every dirham the places above do not hold, by the reason we can name', 'where-unexplained');
  const ul = el('ul', 'where-reasons');
  for (const r of ux.reasons || []) ul.append(el('li', '', `<b class="num">${esc(money(r.amount))}</b> — ${esc(r.why)}`));
  for (const r of d.not_in_sum || []) ul.append(el('li', 'dim', `Not in the sum: <b class="num">${esc(money(r.amount))}</b> — ${esc(r.why)}`));
  if (!ul.children.length) ul.append(el('li', 'dim', 'Nothing is unexplained for these dates.'));
  p4.body.append(ul);
  if (canOpenView('deposits')) {
    p4.body.append(el('p', '', `<a href="${esc(href('deposits'))}">Match card payments and record hand-ins on Cash handed in →</a>`));
  }
  root.append(p4.panel);

  const absent = (d.places || []).flatMap((p) => [
    ...(p.value == null ? [{ label: p.label, none: 'not measured', why: p.absent_reason }] : []),
    ...(p.parts || []).filter((x) => x.value == null).map((x) => ({ label: `${p.label}: ${x.label}`, none: 'not measured', why: x.absent_reason })),
  ]).filter((x, i, all) => x.why && all.findIndex((y) => y.why === x.why) === i);
  if (absent.length) {
    const host = el('div');
    root.append(host);
    absenceBand(host, absent, { name: 'What is not measured, and why' });
  }
  for (const n of d.notes || []) root.append(note(n));
  pageFoot({ colophon: [windowLabel(), 'flows over the dates chosen; nothing before them is counted'] }, root);
}
