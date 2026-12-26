/* WHAT THE PAY PAGES SHARE (driverpay.js, payrun.js, payrules.js, leave.js,
   salik.js, fine.js, profitdriver.js).
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 5; docs/COMPANY-SYSTEM-PLAN.md section 5.

   THE SWITCH. An address that names a driver beside his pay answers
   { shown: false, why, opens_when } until signing in is required or an Owner
   turns it on (api/pay_gate.js). The page then draws closedPage() below: the
   reason, what the page will show, and the rules themselves, which name
   nobody. Never an empty table, and never a figure standing in for one.

   Everything here is read again on every visit (cost_ui.js read): pay is a
   thing people act on. */
import { el, esc, panel, note, money, signedMoney, tableFrom, verdict, glanceBand, loading, pageFoot, dayStr, fmt } from './ui.js';
import { href } from './data.js';
import { read, aed, asked, mustRead, plainDays } from './cost_ui.js';

/* The day of a Dubai time the server wrote as "2026-12-25 20:16". Handed to
   dayStr whole it was read as London time and shown as the 26th. */
export const dayOf = (t) => dayStr(String(t || '').slice(0, 10));
export const near = (v) => money(v, 'AED');
/* "AED 3,085 to 3,202", and one figure when both ends are the same. */
export const span = (a, b) => (a == null || b == null ? null : near(a) === near(b) ? near(a) : `${near(a)} to ${money(b, '').trim()}`);
export const pct = (v) => (v == null ? '\u2014' : `${fmt(v)}%`);
export const MONTH = /^\d{4}-\d{2}-01$/;
export const askedMonth = () => { const m = asked().get('month') || ''; return MONTH.test(m) ? m : /^\d{4}-\d{2}$/.test(m) ? `${m}-01` : null; };
export const none = (t) => `<span class="g-none">${esc(t)}</span>`;
/* A driver on these pages opens his pay; his own page is one press further. */
export const payLink = (r, month) => (r.person_id == null ? esc(r.name || 'no name') : `<a class="lnk" href="${esc(href('driver-pay', r.person_id, null, month ? { month } : {}))}">${esc(r.name || `Record ${r.person_id}`)}</a>`);
export const hisPage = (ext, text = 'His page') => (ext ? `<a class="lnk" href="${esc(href('driver', ext))}">${esc(text)}</a>` : '');

/** The month a page is about, as links to the ones it can show. */
export function monthPick(root, { months, month, month_name }, view, param = null, sub = null) {
  if (!months?.length) return null;
  const w = el('div', 'depform g-form pay-month'); root.append(w);
  const f = el('div', 'depfield'); f.dataset.field = 'month'; const l = el('label', 'deplabel', 'Month'); const s = el('select', 'depinput'); s.id = `pay-month-${view}`; l.htmlFor = s.id;
  const list = months.some((m) => m.month === month) ? months : [{ month, name: month_name || month.slice(0, 7) }, ...months].sort((a, b) => (a.month < b.month ? 1 : -1));
  s.innerHTML = list.map((m) => `<option value="${esc(m.month)}">${esc(m.name)}</option>`).join(''); s.value = month;
  s.onchange = () => { location.hash = href(view, param, sub, { month: s.value }); };
  f.append(l, s); w.append(f); return w;
}
/** After a save: the page again, with what the server said at the top. */
export const again = (draw, root) => async (out) => {
  await draw(); if (!out?.sentence) return;
  const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep';
  const at = root.querySelector('.panel'); if (at) at.before(n); else root.append(n); n.scrollIntoView({ block: 'center' });
};

/** The steps of the company plan, with what each start is worth. */
export function stepsTable(steps) {
  return tableFrom(steps, [
    { label: 'His base for the month', key: 'words', render: (s) => esc(s.words) },
    { label: 'His share, of all of it', key: 'pct', num: true, render: (s) => pct(s.pct) },
    ...(steps.some((s) => s.pay_at_start !== undefined) ? [
      { label: 'Pay where the step starts', key: 'pay_at_start', num: true, render: (s) => (s.pay_at_start ? near(s.pay_at_start) : none('starts at nothing')) },
      { label: 'Worth of passing into it', key: 'jump', num: true, render: (s) => (s.jump == null ? none('the first step') : near(s.jump)) }] : []),
  ], { cards: true, cardLead: 'words' });
}
export const linesOf = (lines, keep = () => true) => tableFrom(lines.filter(keep), [{ label: 'Rule', key: 'label' }, { label: 'What it says', key: 'value', render: (l) => esc(l.value) }], { cards: true, cardLead: 'label' });
/* The first line of a page and the one under it, which must be read: the notes
   layer folded the second away on a long name, and with it where the month is
   likely to end. */
export const lead = (host, o) => { const v = verdict(host, o); const x = v.querySelector('.vdct-sub'); if (x) x.dataset.fx = 'keep'; return v; };
/* "+AED 99.75": a change, with its sign. */
export const byHow = (v) => signedMoney(v, 2);

/** The page while pay by driver is not shown: why, what will be here, the rules. */
export async function closedPage(root, { band, vHost, tilesHost }, d, { title, shows, still = null, steps = true }) {
  tilesHost.innerHTML = '';
  lead(vHost, { claim: `${title} is built and not shown yet.`, sub: d.why });
  const w = panel('What is waiting', null, 'pay-closed'); root.append(w.panel);
  w.body.append(mustRead(esc(d.opens_when || ''), 'depnote'));
  w.body.append(el('p', 'cap', 'When it opens, this page shows:'));
  const ul = el('ul', 'c-checks'); ul.innerHTML = shows.map((t) => `<li data-fx="keep">${esc(t)}</li>`).join(''); w.body.append(ul);
  if (still) w.body.append(mustRead(still, 'depnote'));
  /* `steps: false` on a page that does not go by the shares (Stage 10). */
  let r = null; if (steps) try { r = await read('/api/pay/rules'); } catch (e) { if (e?.name !== 'WithheldError') band.append(note(`The pay rules could not be read: ${e.message}`, 'warn')); }
  if (!root.isConnected) return;
  const v = r?.versions.find((x) => x.id === r.in_force);
  if (v) {
    const p = panel(`The rules it goes by, from ${monthWords(v.effective_month)}`, 'The share is of the whole base, not only of the part above a step.', 'pay-steps'); root.append(p.panel);
    p.body.append(stepsTable(v.steps), linesOf(v.lines, (l) => !/^step/.test(l.key)));
    p.body.append(el('p', 'cap', `<a class="lnk" href="${href('pay-rules')}">Pay rules, and how they change</a>`));
  }
  pageFoot({ basis: 'No name and no amount of any driver is sent to this page while it is closed.', colophon: [steps ? 'Pay rules only' : 'Closed'] }, root);
}
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthWords = (m) => (m ? `${NAMES[Number(String(m).slice(5, 7)) - 1]} ${String(m).slice(0, 4)}` : '');

/** Read a page's data; the reason it could not be read stays on the page. */
export async function begin(root, path, what) {
  root.innerHTML = ''; const at = glanceBand(root); loading(at.tilesHost);
  try { const d = await read(path); if (!root.isConnected) return null; at.tilesHost.innerHTML = ''; return { ...at, d }; } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    if (root.isConnected) { at.tilesHost.innerHTML = ''; at.band.append(note(`${what} could not be read: ${e.message}`, 'err')); } return null;
  }
}
/** Where his base can end: low to high on one line, with the steps marked. */
export function rangeBar({ low, usual, high, base }, steps) {
  const marks = steps.filter((s) => s.from).map((s) => ({ at: s.from < 100 ? s.from : Math.round(s.from), pct: s.pct }));
  /* Two words closer than a sixth of the line would sit on each other: the second takes the row below. */
  const top = Math.max(high, ...marks.map((m) => m.at)) * 1.08; const x = (v) => (Math.max(0, v) / top) * 100;
  marks.forEach((m, i) => { m.row = i && x(m.at) - x(marks[i - 1].at) < 17 && !marks[i - 1].row ? 1 : 0; });
  const w = el('figure', 'pay-range'); w.dataset.fx = 'keep';
  const say = `So far ${near(base)}. Likely to end between ${near(low)} and ${near(high)}. ${marks.map((m) => `${fmt(m.pct)}% from ${near(m.at)}`).join(', ')}.`;
  w.innerHTML = `<svg viewBox="0 0 100 12" preserveAspectRatio="none" role="img" aria-label="${esc(say)}">
    <rect class="pr-all" x="0" y="4" width="100" height="4"/><rect class="pr-far" x="0" y="4" width="${x(base).toFixed(2)}" height="4"/>
    <rect class="pr-may" x="${x(low).toFixed(2)}" y="2" width="${Math.max(0.6, x(high) - x(low)).toFixed(2)}" height="8"/>
    ${marks.map((m) => `<line class="pr-mark" x1="${x(m.at).toFixed(2)}" x2="${x(m.at).toFixed(2)}" y1="0" y2="12"/>`).join('')}</svg>
    <div class="pr-words" aria-hidden="true">${marks.map((m) => `<span style="left:${x(m.at).toFixed(2)}%${m.row ? ';top:19px' : ''}"${x(m.at) > 66 ? ' class="end"' : ''}><b>${fmt(m.pct)}%</b> from ${esc(fmt(m.at))}</span>`).join('')}</div>
    <figcaption class="legend lg"><span class="lg-i"><span class="lg-s pr-k-far" aria-hidden="true"></span>So far, ${esc(near(base))}</span><span class="lg-i"><span class="lg-s pr-k-may" aria-hidden="true"></span>Where it is likely to end, ${esc(span(low, high))}</span><span class="lg-i"><span class="lg-s pr-k-mark" aria-hidden="true"></span>Where a higher share starts</span></figcaption>`;
  return w;
}
