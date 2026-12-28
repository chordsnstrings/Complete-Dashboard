/* PROVIDER STATEMENTS: every statement and report the platforms sent, the dates
   each covers, what kind of money it is, and whether a later one replaced it.
   ═══════════════════════════════════════════════════════════════════════════
   Asked for in these words: "we are more interested in how much got into the
   account, which date, from the source exactly, and how much cash is left to
   who — all granular data that we can get on finance." So: one row per document
   a provider sent. "Where a figure came from" is the level above it (one row
   per feed) and says which of them Net Revenue is built from.

   REBUILT 2026-12-25 (UI audit of 2026-12-24, receipts 1–11). What was wrong:

   ONE TOTAL OVER FOUR KINDS. "Credited, net of re-filings AED 4,860,358.90"
   added fares, payouts, the lines inside those payouts and Yango's ledger: the
   same ride up to three times, on a page whose own last band said it "counts
   money more than once". The month table did the same. No amount here crosses
   kinds now. And the lines inside a payout get no sum at all: Uber sends
   "earnings", and the fare, fee and tip inside it, as lines side by side
   (26 Nov – 25 Dec 2026: 870,308.68 of earnings beside the 1,171,705.01 of
   fares and −294,590.51 of fees it is made of), so AED 2,677,343.06 was not an
   amount of anything.

   A PROMISE THE PAGE COULD NOT KEEP. "What landed, and when". Every row does
   carry a time, but src/rollup.js deletes these rows and writes them again on
   each pass, so the time is the last rebuild's: on 25 Dec 2026, 322 rows
   carried two times, 12:46 and 10:32 of that day, for statements back to 23
   November. The page showed it as the arrival whenever there were two of them.
   When a statement arrived is not kept, so it is a dash with that reason.

   THE STORE'S WORDS. "uber graphql breakdown · payout": statement_feeds.js names them.

   What has not changed: a week is never divided into days (nobody measured the
   days), a period belongs to the month it ends in, and where two statements
   cover the same days the longer one counts, and of two equal ones the newer
   (api/revenue_routes.js decides that, once, for this page and the next). */
import { el, esc, panel, loading, tableFrom, sourceLabel, money, countOf, dayStr, glance, secHead,
  absenceBand, pageFoot, andList } from './ui.js';
import { fmt, empty, pairBars } from './charts.js';
import { q, href, windowLabel } from './data.js';
import { dubaiDay } from './tz.js';
import { fleetName } from './finlines.js';
import { KIND, kindName, feedOf, feedName, noSum, NO_SUM } from './statement_feeds.js';

const FIRST = typeof innerWidth === 'number' && innerWidth < 560 ? 8 : 20;
const ORDER = ['fare', 'payout', 'component', 'ledger', 'statement'];
const day = (v) => String(v || '').slice(0, 10);
const sum = (rows, k) => Math.round(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0) * 100) / 100;
const has = (k) => k !== 'component';
export const periodOf = (r) => (r.days === 1 ? '1 day' : r.days === 7 ? '1 week' : r.days >= 28 && r.days <= 31 ? '1 month' : `${fmt(r.days)} days`);
/* "Sep 2026", as every other page writes it: en-GB says "Sept". */
const monthName = (m) => new Date(`${day(m)}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('Sept', 'Sep');
const forPeriod = (p) => (/^1 /.test(p) ? p.replace(/^1 /, 'one ') : p);
const daysOf = (r) => {
  const out = [];
  if (!r.period_start || !r.period_end) return out;
  for (let t = Date.parse(`${day(r.period_start)}T12:00:00Z`), e = Date.parse(`${day(r.period_end)}T12:00:00Z`); t <= e; t += 864e5) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
/* What of a statement still counts. A statement can be replaced in part. */
const countedOf = (r) => (r.superseded ? 0 : r.superseded_amount ? Number(r.counted_amount) || 0 : Number(r.amount) || 0);
const replacedOf = (r) => (r.superseded ? Number(r.amount) || 0 : Number(r.superseded_amount) || 0);

/** One row per feed: how many statements, over what period, for how much. */
export function byFeed(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = `${r.source}|${r.kind}`;
    if (!m.has(k)) m.set(k, { source: r.source, platform: r.platform, kind: r.kind, all: [] });
    m.get(k).all.push(r);
  }
  return [...m.values()].map((f) => {
    const fleets = [...new Set(f.all.map((r) => r.fleet_id).filter(Boolean))].sort();
    const periods = [...new Map([...f.all].sort((a, b) => b.days - a.days).map((r) => [periodOf(r), 0])).keys()];
    return { ...f, n: f.all.length, lines: sum(f.all, 'rows_seen'), replaced_n: f.all.filter((r) => r.superseded).length,
      amount: !noSum(f.source) ? Math.round(f.all.reduce((a, r) => a + countedOf(r), 0) * 100) / 100 : null,
      replaced: !noSum(f.source) ? Math.round(f.all.reduce((a, r) => a + replacedOf(r), 0) * 100) / 100 : null,
      periods: periods.map((p) => `${fmt(f.all.filter((r) => periodOf(r) === p).length)} for ${forPeriod(p)}`).join(', '),
      fleets: fleets.map((x) => `${fleetName(x)} ${fmt(f.all.filter((r) => r.fleet_id === x).length)}`).join(', ') };
  }).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || Math.abs(b.amount || 0) - Math.abs(a.amount || 0));
}
/** The amount counted for one kind over a list of statements; null where a sum is not an amount. */
export const kindSum = (rows, kind) => (!has(kind) || !rows.some((r) => r.kind === kind) ? null
  : Math.round(rows.filter((r) => r.kind === kind).reduce((a, r) => a + countedOf(r), 0) * 100) / 100);
/** The statement that replaced this one: the longest of its own kind over the same days. */
export function replacedBy(r, rows) {
  if (!r.superseded) return null;
  return rows.filter((o) => o !== r && !o.superseded && o.source === r.source && o.kind === r.kind && o.fleet_id === r.fleet_id && o.platform === r.platform
    && day(o.period_start) <= day(r.period_end) && day(o.period_end) >= day(r.period_start)).sort((a, b) => b.days - a.days)[0] || null;
}
const span = (r) => (r.is_daily ? dayStr(r.period_start) : `${dayStr(r.period_start)} – ${dayStr(r.period_end)}`);

export async function renderReceipts(root) {
  root.innerHTML = '';
  loading(root);
  const d = await q('/api/finance/receipts').catch(() => null);
  root.innerHTML = '';
  if (!d?.rows) { empty(root, 'The list of statements did not load', 'Open the page again in a minute. Data health says whether the platforms’ feeds are running.'); return; }
  if (!d.rows.length) {
    empty(root, 'No platform sent a statement for these dates',
      'That is not proof of a quiet month: a platform that has stopped sending looks the same as one with nothing to send. Missing days tells them apart.');
    return;
  }
  const rows = d.rows, today = dubaiDay();
  const kinds = ORDER.filter((k) => rows.some((r) => r.kind === k));
  const daily = rows.filter((r) => r.is_daily).length;
  const gone = rows.filter((r) => r.superseded);
  const covered = [...new Set(rows.flatMap(daysOf))].sort();
  const from = day(d.window?.from) || covered[0], to = day(d.window?.to) || today;
  const outside = covered.filter((x) => x < from || x > to);
  const ahead = covered.filter((x) => x > today);
  const fares = kindSum(rows, 'fare'), paid = kindSum(rows, 'payout');

  const band = el('section', 'cband'), tiles = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), tiles);
  root.append(band);
  glance(tiles, [
    { label: 'Statements received', value: fmt(rows.length), hero: true,
      sub: `${fmt(daily)} for one day, ${fmt(rows.length - daily)} for longer · ${andList([...new Set(rows.map((r) => sourceLabel(r.platform)))])}`
        + (d.truncated ? ` · the newest ${fmt(rows.length)} only: these dates hold more than the list can carry` : '') },
    fares == null ? { label: 'Fare statements', na: 'no platform sent a fare for these dates' }
      : { label: 'Fare statements', value: money(fares), sub: 'the fares Gross Revenue is built from, trip by trip' },
    paid == null ? { label: 'Payout statements', na: 'no platform sent a payout statement for these dates' }
      : { label: 'Payout statements', value: money(paid), sub: 'what the platforms say they paid, every day once. A settlement, not revenue' },
    { label: 'Replaced by a later statement', value: money(sum(rows.map((r) => ({ x: noSum(r.source) ? 0 : replacedOf(r) })), 'x')),
      sub: gone.length ? `${countOf(gone.length, 'statement')}, in no amount on this page` : 'no statement here was replaced' },
    { label: 'Days covered', value: fmt(covered.length),
      sub: outside.length ? `${fmt(covered.length - outside.length)} of these dates, and ${fmt(outside.length)} outside them (${andList([covered.filter((x) => x < from), covered.filter((x) => x > to)].filter((x) => x.length).map((x) => (x.length === 1 ? dayStr(x[0]) : `${dayStr(x[0])} – ${dayStr(x[x.length - 1])}`)))}): a week’s statement is listed whole`
        + (ahead.length ? ', and Uber’s week is still open' : '') : 'every one inside these dates' },
  ]);

  /* By feed, in the order of the kinds. The amounts stop at the kind: the only
     total row is over the fares, which are different trips on four platforms. */
  const feeds = byFeed(rows);
  const kp = panel('By kind of statement, never added together',
    'One ride is seen up to three times: as a gross fare, as a line inside a payout, and in the payout. So the kinds have no total.', 'rcpt-kinds');
  const nf = feeds.filter((f) => f.kind === 'fare').length;
  kp.body.append(tableFrom(feeds, [
    { label: 'Statement', key: 'source', render: (f) => `<b>${esc(feedName(f.source))}</b><br><span class="dim">${esc(f.fleets)}</span>` },
    { label: 'What it is', key: 'kind', render: (f) => `${esc(kindName(f.kind))}<br><span class="dim">${esc(KIND[f.kind]?.holds || '')}</span>` },
    { label: 'Statements', key: 'n', num: true, render: (f) => `${fmt(f.n)}<br><span class="dim">${esc(f.periods)}</span>` },
    { label: 'Lines in them', key: 'lines', num: true, render: (f) => fmt(f.lines) },
    { label: 'Amount', key: 'amount', num: true, render: (f) => (f.amount == null ? `<span class="ent-off" title="${esc(NO_SUM)}">not added up ¹</span>` : esc(money(f.amount))) },
    { label: 'Replaced by a later statement', key: 'replaced', num: true, render: (f) => (f.replaced_n || f.replaced ? `${f.replaced == null ? '' : `${esc(money(f.replaced))}<br>`}<span class="dim">${countOf(f.replaced_n, 'statement')}</span>` : '<span class="dim">none</span>') },
    { label: 'Used in Net Revenue?', key: '_used', render: (f) => `${esc(feedOf(f.source).used)}<br><span class="dim">${esc(feedOf(f.source).why)}</span>` },
  ], { compact: true, cards: true, cardLead: 'source', foot: [
    ...(nf > 1 ? [{ source: 'Gross Revenue, every platform', amount: `<b>${esc(money(fares))}</b>`, n: fmt(sum(feeds.filter((f) => f.kind === 'fare'), 'n')) }] : []),
    { source: 'Every kind', n: fmt(rows.length), lines: fmt(sum(rows, 'rows_seen')), amount: 'no total' }] }));
  if (feeds.some((f) => noSum(f.source))) kp.body.append(el('p', 'cap', `${esc(`¹ ${NO_SUM[0].toUpperCase()}${NO_SUM.slice(1)}. The lines are laid out from fare to payout on `)}<a class="lnk" href="${href('finance')}">Revenue in detail</a>.`));
  root.append(kp.panel);

  /* THE LIST. The latest twenty, by platform and kind; the rest is one press
     away (receipts 7: 322 rows on one page, no filter, no subtotal). */
  const rp = panel('Latest statements', 'Newest first. When each one arrived is not kept: see the end of the page.', 'rcpt-register');
  const pick = { platform: null, kind: null }; let open = false;
  const chips = el('div', 'chips'), sub = el('p', 'cap'), host = el('div'), more = el('p', 'cap');
  const rule = el('p', 'cap', 'Where two statements cover the same days, the one covering more days is kept, and of two equal ones the newer. The other is marked <b>Replaced by a later statement</b> and is in no amount on this page.');
  for (const n of [rule, sub, more]) { n.dataset.fx = 'keep'; n.style.maxWidth = 'none'; }
  rp.body.append(rule, chips, sub, host, more);
  const chip = (label, on, go) => {
    const b = el('button', `chip${on ? ' on' : ''}`, esc(label));
    b.type = 'button'; b.setAttribute('aria-pressed', String(on)); b.onclick = () => { go(); open = false; draw(); };
    chips.append(b);
  };
  function draw() {
    const list = rows.filter((r) => (!pick.platform || r.platform === pick.platform) && (!pick.kind || r.kind === pick.kind));
    chips.innerHTML = '';
    chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Show only');
    chip('All statements', !pick.platform && !pick.kind, () => { pick.platform = null; pick.kind = null; });
    const plats = [...new Set(rows.map((r) => r.platform))];
    if (plats.length > 1) for (const p of plats) chip(sourceLabel(p), pick.platform === p, () => { pick.platform = pick.platform === p ? null : p; });
    if (kinds.length > 1) for (const k of kinds) chip(kindName(k), pick.kind === k, () => { pick.kind = pick.kind === k ? null : k; });
    const parts = kinds.filter((k) => list.some((r) => r.kind === k)).map((k) => {
      const n = list.filter((r) => r.kind === k).length, a = kindSum(list, k);
      return `${kindName(k)}: ${fmt(n)}${a == null ? '' : `, ${money(a)}`}`;
    });
    sub.textContent = list.length ? `${countOf(list.length, 'statement')}. ${parts.join(' · ')}` : 'No statement here is of that platform and that kind.';
    host.innerHTML = '';
    more.innerHTML = '';
    if (!list.length) return;
    host.append(tableFrom(open ? list : list.slice(0, FIRST), [
      { label: 'Covers', key: 'period_end', render: (r) => `<b style="white-space:nowrap">${esc(span(r))}</b>${day(r.period_end) > today ? '<br><span class="dim">week still open</span>' : ''}` },
      { label: 'Period length', key: 'days', render: (r) => esc(periodOf(r)) },
      { label: 'Platform and fleet', key: 'platform', render: (r) => `${esc(sourceLabel(r.platform))}${r.fleet_id ? ` · ${esc(fleetName(r.fleet_id))}` : ''}` },
      { label: 'Statement', key: 'source', render: (r) => `${esc(feedName(r.source))}<br><span class="dim">${esc(kindName(r.kind))}</span>` },
      { label: 'Amount', key: 'amount', num: true, sortValue: (r) => (noSum(r.source) ? null : Number(r.amount)),
        render: (r) => (noSum(r.source) ? `<span class="ent-off" title="${esc(NO_SUM)}">${countOf(r.rows_seen, 'line')}</span>` : r.superseded ? `<span class="dim">${esc(money(r.amount))}</span>` : esc(money(r.amount))) },
      /* A deduction is not "worse": ink, with its sign. */
      { label: 'Deductions in it', key: 'debits', num: true, sortValue: (r) => (noSum(r.source) ? null : Number(r.debits) || 0),
        render: (r) => (noSum(r.source) ? '<span class="dim">—</span>' : Number(r.debits) ? esc(money(-Math.abs(Number(r.debits)))) : '<span class="dim">none</span>') },
      { label: 'Drivers', key: 'drivers', num: true, render: (r) => (r.drivers ? fmt(r.drivers) : '<span class="dim">whole fleet</span>') },
      { label: 'Status', key: 'superseded', render: (r) => {
        if (!r.superseded) return Number(r.superseded_amount) ? `<span class="tag">Replaced in part</span><br><span class="dim">${esc(money(r.superseded_amount))} replaced by a later statement</span>` : '<span class="tag">Not replaced</span>';
        const by = replacedBy(r, rows);
        return `<span class="tag dim">Replaced by a later statement</span>${by ? `<br><span class="dim">the one for ${esc(span(by))}</span>` : ''}`;
      } },
    ], { compact: true, sortable: true, sortId: 'rcpt', defaultSort: null, cards: true, cardLead: 'period_end' }));
    if (!open && list.length > FIRST) {
      more.append(`The latest ${FIRST} of ${fmt(list.length)}. `);
      const b = el('button', 'chip', `Show all ${fmt(list.length)}`); b.type = 'button'; b.onclick = () => { open = true; draw(); };
      more.append(b);
    }
  }
  draw();
  root.append(rp.panel);

  /* One chart: how many cover each day, and how many of them were replaced. */
  const claims = new Map(), over = new Map();
  for (const r of rows) for (const x of daysOf(r)) { const m = r.superseded ? over : claims; m.set(x, (m.get(x) || 0) + 1); }
  const every = covered.length ? daysOf({ period_start: covered[0], period_end: covered[covered.length - 1] }) : [];
  const cp = panel('Statements for each day', every.length ? 'How many statements cover each day: not replaced, and replaced by a later one. A day with neither has no statement.' : null, 'rcpt-days');
  if (every.length) {
    const bare = every.filter((x) => !claims.has(x) && !over.has(x));
    pairBars(cp.body, every.map((x) => ({ x: dayStr(x), a: claims.get(x) || 0, b: over.get(x) || 0, gapA: !claims.has(x) && !over.has(x), estA: x > today })),
      { names: ['Not replaced', 'Replaced'], colors: ['--ink', '--grey'], label: 'statements', gapLabel: 'no statement covers this day', estNote: 'a day still to come, inside an open week',
        aria: 'Statements covering each day: not replaced, and replaced by a later one' });
    cp.body.append(el('p', 'cap', esc(['Dark: not replaced. Grey: replaced.', ahead.length ? `Hatched: ${ahead.length === 1 ? 'a day' : 'days'} still to come, already inside Uber’s open week.` : '',
      bare.length ? `${countOf(bare.length, 'day')} with no statement at all: ${bare.length > 6 ? `${bare.slice(0, 6).map(dayStr).join(', ')} and ${fmt(bare.length - 6)} more` : bare.map(dayStr).join(', ')}.` : ''].filter(Boolean).join(' '))));
  } else empty(cp.body, 'No statement here says which dates it covers.');
  root.append(cp.panel);

  const months = [...new Set((d.months || []).map((m) => day(m.month)))].sort().reverse();
  if (months.length > 1) {
    const of = (m, k) => (d.months || []).filter((x) => day(x.month) === m && (!k || x.kind === k));
    const mrows = months.map((m) => { const all = of(m);
      return { month: m, n: sum(all, 'periods'), gone: sum(all, 'superseded_periods'), cross: sum(all, 'straddling'), plats: [...new Set(all.map((x) => sourceLabel(x.platform)))],
        ...Object.fromEntries(kinds.filter(has).map((k) => [k, of(m, k).length ? sum(of(m, k), 'amount') : null])) }; });
    const mp = panel('By month, each kind in its own column', `A statement belongs to the month its period ends in. Replaced statements are left out of every amount. The columns are never added together.`, 'rcpt-months');
    mp.body.append(tableFrom(mrows, [
      { label: 'Month', key: 'month', render: (m) => `<b style="white-space:nowrap">${esc(monthName(m.month))}</b>` },
      ...kinds.filter(has).map((k) => ({ label: kindName(k), key: k, num: true, render: (m) => (m[k] == null ? '<span class="dim">none sent</span>' : esc(money(m[k]))) })),
      { label: 'Statements', key: 'n', num: true, render: (m) => fmt(m.n) },
      { label: 'Replaced', key: 'gone', num: true, render: (m) => (m.gone ? fmt(m.gone) : '<span class="dim">none</span>') },
      { label: 'Began the month before', key: 'cross', num: true, render: (m) => (m.cross ? fmt(m.cross) : '<span class="dim">none</span>') },
      { label: 'Platforms', key: 'plats', render: (m) => esc(m.plats.join(', ')) },
    ], { compact: true, sortable: true, sortId: 'rcpt-month', cards: true, cardLead: 'month',
      foot: { month: 'These dates', n: fmt(sum(mrows, 'n')), gone: fmt(sum(mrows, 'gone')), cross: fmt(sum(mrows, 'cross')), ...Object.fromEntries(kinds.filter(has).map((k) => [k, esc(money(sum(mrows, k)))])) } }));
    if (kinds.includes('component')) { const why = el('p', 'cap', esc(`${kindName('component')}s have no column, because each total and its parts are both lines.`)); why.dataset.fx = 'keep'; mp.body.append(why); }
    root.append(mp.panel);
  }

  const next = el('p', 'cap', 'Next to this: '
    + `<a class="lnk" href="${href('provenance')}">how these build Net Revenue</a>, `
    + `<a class="lnk" href="${href('payouts')}">the settlements the platforms report</a>, `
    + `<a class="lnk" href="${href('reconcile')}">expected payout against paid</a>, `
    + `<a class="lnk" href="${href('settlement', 'cash')}">the cash drivers hold</a>.`);
  next.dataset.fx = 'keep';
  root.append(next);

  const abs = el('div'); root.append(abs);
  absenceBand(abs, [
    { label: 'Received at', hl: true, fig: null, none: 'Not kept',
      why: 'The list is rebuilt from what we hold, and each rebuild writes its own time on the rows. When a statement first arrived is not kept.' },
    { label: 'One total of every kind', fig: null, none: 'Not an amount', why: `${andList(kinds.map(kindName))} describe the same trips at different points, so adding them counts money more than once.` },
    ...(kinds.includes('component') ? [{ label: 'A sum of the payout statement lines', fig: null, none: 'Not an amount', why: `${NO_SUM[0].toUpperCase()}${NO_SUM.slice(1)}.` }] : []),
    ...(d.truncated ? [{ label: 'Older statements in these dates', fig: null, none: 'Not listed', why: `The list stops at the newest ${fmt(rows.length)}. Choose fewer days to see the rest.` }] : []),
  ]);
  pageFoot({ colophon: [windowLabel(), countOf(rows.length, 'statement')] }, root);
}
