/* Joiners and leavers: who came in, who stayed, who quietly stopped.
   ──────────────────────────────────────────────────────────────────────────
   The count of active drivers on this fleet ran 110, then 50, then 88. That
   single number is compatible with two opposite businesses — one that keeps
   its people and stopped recruiting, and one that recruits hard and cannot
   keep anybody — and the remedy for each makes the other worse. This page
   exists to separate them, which a headcount cannot do and a cohort can.

   THE SIDE STAGE (MASTER-PLAN, 2026-12-25). One month was told with two
   numbers and four verbs: "12 arrived", "12 joined", a tile "Started that
   month 8" and "8 took a first booking". The 12 was 8 new plus 4 returning,
   and returning had no tile. And 5 of the 8 were not new: they were second
   records of drivers already counted (api/retention_routes.js says how that
   was measured). So the page is now one addition — active last month, plus
   new, plus returning, less leavers — and those three words are used in every
   sentence, tile, table and chart on it. */

import { empty, fmt, areaChart, chartBox } from './charts.js';
import { el, esc, panel, loading, tableFrom, entity, note, plural,
  countOf, sourceLabel, signed, verdict, glance, glanceBand, bandTiles, absenceBand, pageFoot, foldRows, statement } from './ui.js';
import { api, href } from './data.js';
/* ANS: the page's answer line and Act-on strip (answers.js). */
import { answer } from './answers.js';
import { excelButton } from './listexcel.js';
import { hides } from './access.js';

/* "Aug 25" is how every other page in this product writes a DATE — the 25th of
   August — and this page used the same form to mean August 2025. On a screen
   whose siblings print "Aug 25" beside a trip count, a month label has to be
   unmistakable, so the year is written out in full. */
const MONTH = (m) => {
  const [y, mm] = String(m).slice(0, 7).split('-');
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+mm - 1]} ${y}`;
};
const share1 = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : null);
const share0 = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : null);
const N = (v) => +v || 0;

/* The three movements, one color and one word each, everywhere on the page.
   Position says it too: new and returning above the line, leavers below. */
const MOVE = {
  joined: { word: 'New', color: '--good', def: 'first booking ever, on any platform' },
  returning: { word: 'Returning', color: '--grey', def: 'drove this month after at least one month without a booking' },
  left: { word: 'Leavers', color: '--critical', def: 'drove the month before and took no booking this month' },
};

/* ── arrivals above the line, departures below it ─────────────────────────
   No second axis: every bar is a count of people, and the headcount they add
   up to is its own chart. */
/* The top of the scale: the next round number whose half is a whole person. The
   top was the tallest bar, 41, and its half was drawn at 20.5 and labeled 21. */
export function evenTop(n) {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, n)));
  return Math.max(2, [1, 2, 4, 5, 6, 8, 10].map((k) => k * p).find((t) => t >= n && t % 2 === 0) || 10 * p);
}
function flowChart(host, flow) {
  host.innerHTML = '';
  if (!flow.length) return empty(host);
  const { W } = chartBox(host, { fallback: 900 });
  const H = 280, P = { l: 34, r: 8, t: 18, b: 34 };
  const maxFlow = evenTop(Math.max(1, ...flow.map((f) => N(f.joined) + N(f.returning)), ...flow.map((f) => N(f.left))));
  const iw = W - P.l - P.r, ih = H - P.t - P.b;
  const mid = P.t + ih / 2;
  const step = iw / flow.length, bw = Math.min(step * 0.62, 34);
  const Y = (v) => mid - (v / maxFlow) * (ih / 2);
  const out = [`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="New and returning drivers above the line, leavers below it, by month">`];
  [-maxFlow, -maxFlow / 2, 0, maxFlow / 2, maxFlow].forEach((v) => {
    out.push(`<line class="gl" x1="${P.l}" x2="${W - P.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`);
    out.push(`<text x="${P.l - 7}" y="${Y(v) + 4}" class="axis" text-anchor="end">${fmt(Math.abs(v))}</text>`);
  });
  flow.forEach((f, i) => {
    const x = P.l + step * i + (step - bw) / 2;
    const h = (v) => (v / maxFlow) * (ih / 2);
    const bar = (k, y, v) => (v ? `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h(v).toFixed(1)}" data-move="${k}"
        fill="var(${MOVE[k].color})" data-rise><title>${esc(MONTH(f.m))}: ${fmt(v)} ${MOVE[k].word.toLowerCase()}</title></rect>` : '');
    const j = N(f.joined), rt = N(f.returning), lf = N(f.left);
    out.push(bar('joined', mid - h(j), j), bar('returning', mid - h(j) - h(rt), rt), bar('left', mid, lf));
    /* The month's own numbers on it, where a bar is wide enough to carry one. */
    if (bw >= 17) {
      if (j + rt) out.push(`<text x="${(x + bw / 2).toFixed(1)}" y="${(mid - h(j + rt) - 4).toFixed(1)}" class="axis" text-anchor="middle">${fmt(j + rt)}</text>`);
      if (lf) out.push(`<text x="${(x + bw / 2).toFixed(1)}" y="${(mid + h(lf) + 12).toFixed(1)}" class="axis" text-anchor="middle">${fmt(lf)}</text>`);
    }
  });
  out.push(`<line x1="${P.l}" x2="${W - P.r}" y1="${mid}" y2="${mid}" stroke="var(--rule-strong)"/>`);
  /* Counted back from the newest month, so the last label is always printed
     and never on top of the one before it. */
  const every = Math.max(1, Math.ceil(66 / step));
  flow.forEach((f, i) => {
    if ((flow.length - 1 - i) % every) return;
    const x = P.l + step * i + step / 2;
    out.push(`<text x="${Math.min(x, W - 28).toFixed(1)}" y="${H - 8}" class="axis" text-anchor="middle">${esc(MONTH(f.m))}</text>`);
  });
  out.push('</svg>');
  host.innerHTML = out.join('');
  host.append(el('div', 'legend', ['joined', 'returning', 'left'].map((k) =>
    `<span><i class="sw" style="background:var(${MOVE[k].color})"></i>${MOVE[k].word} (${k === 'left' ? 'below' : 'above'} the line)</span>`).join('')));
}

export async function renderRetention(root) {
  root.innerHTML = '';
  loading(root);
  /* api() and not q(): the page has no chips and says "on any platform", so a
     platform left in the address by another page must not narrow it unseen. */
  const d = await api('/api/retention');
  root.innerHTML = '';
  answer(root, 'retention', d);

  if (!d.ok) return empty(root, d.reason || 'Not enough history to follow who joins and who leaves.');

  const F = d.flow || [];
  const now = F[F.length - 1] || {};
  const before = F[F.length - 2] || null;
  const t = d.tenure || {};
  const M = MONTH(now.m);
  /* The months this page is about, in the header: it works in whole months
     whatever dates the bar above it names. */
  const AKB = glanceBand(root, `Months ${MONTH(F[0].m)} – ${M}${d.current_month_excluded ? ` · ${MONTH(d.current_month_excluded)} in progress, not counted` : ''}`);
  const came = N(now.joined) + N(now.returning);
  const rate = before ? share1(N(now.left), N(before.active)) : null;

  if (now.net == null) {
    verdict(AKB.vHost, { claim: `${countOf(N(now.active), 'active driver')} in ${M}`, figure: fmt(now.active), unit: 'active drivers' });
  } else {
    verdict(AKB.vHost, {
      claim: `${countOf(came, 'driver')} came in and ${fmt(now.left)} left in ${M}`,
      figure: signed(now.net), unit: `active drivers against ${MONTH(before.m)}`,
      recommend: N(now.joined) < N(now.left)
        ? `New drivers do not replace the leavers: ${fmt(now.joined)} new against ${fmt(now.left)} who left. Call the leavers, and recruit.`
        : null,
      cohort: d.stopped_last_month.length ? 'retention-stopped' : null,
    });
  }

  const real = d.cohorts.filter((c) => !c.is_left_censored);
  const recruited = real.reduce((a, c) => a + c.size, 0);
  const kept = real.reduce((a, c) => a + c.still_active, 0);
  const against = (v, was, invert = false) => (before && was != null
    ? { value: v - N(was), kind: 'change', d: 0, invert, of: `on ${MONTH(before.m)}` } : null);
  const TILES = [
    { label: `Active drivers (${M})`, value: fmt(now.active), hero: true, delta: now.net == null ? null : against(N(now.active), before.active) },
    { label: 'New drivers', value: fmt(now.joined), sub: 'first booking ever', delta: against(N(now.joined), before?.joined),
      cohort: d.started_last_month.length ? 'retention-started' : null },
    { label: 'Returning drivers', value: fmt(now.returning), sub: 'after a month or more away', delta: against(N(now.returning), before?.returning) },
    { label: 'Leavers', value: fmt(now.left), sub: before ? `drove in ${MONTH(before.m)}, not in ${M}` : null, delta: against(N(now.left), before?.left, true),
      cohort: d.stopped_last_month.length ? 'retention-stopped' : null },
    { label: 'Monthly leaver rate', value: rate || '—', sub: before ? `${fmt(now.left)} of ${fmt(before.active)} active in ${MONTH(before.m)}` : null },
    { label: real.length ? `New-driver retention since ${MONTH(real[0].cohort)}` : 'New-driver retention', value: share0(kept, recruited) || '—',
      sub: recruited ? `${fmt(kept)} of ${fmt(recruited)} still drove in ${M}` : null },
    { label: 'Median tenure of leavers', value: t.median_months_leavers != null ? countOf(t.median_months_leavers, 'month') : '—',
      sub: [t.leavers != null ? `${fmt(t.leavers)} who left` : null, t.median_months_so_far_stayers != null ? `still active: ${t.median_months_so_far_stayers}+ months` : null].filter(Boolean).join('; ') || null },
  ];
  glance(AKB.tilesHost, bandTiles(TILES.map((x) => (x.delta ? x : { ...x, delta: undefined })), { reasons: {
    'Monthly leaver rate': 'needs two complete months', 'New-driver retention': 'only one month is complete', 'Median tenure of leavers': 'nobody has left yet' } }).tiles);

  if (before) bridge(root, d, before, now);
  people(root, d, M, before);

  /* The first month of the record is the drivers who were already here, not a
     hiring month: 80 "new" in Dec 2024 were the tallest bar on the chart and
     the reason the sentence under it once read backwards. */
  const opening = d.cohorts.find((c) => c.is_left_censored);
  const flow = opening && F[0]?.m === opening.cohort ? F.slice(1) : F;
  const { panel: fp, body: fb } = panel('New, returning and leavers by month',
    flow.length < F.length ? `From ${MONTH(flow[0].m)}. ${MONTH(F[0].m)} opened with ${countOf(N(F[0].active), 'driver')} already working.` : null, 'ret-flow');
  root.append(fp);
  const cHost = el('div'); fb.append(cHost);
  flowChart(cHost, flow);
  const sum = (k) => flow.reduce((a, f) => a + N(f[k]), 0);
  const inflow = sum('joined') + sum('returning');
  if (flow.length) {
    fb.append(el('p', 'cap', `Over ${countOf(flow.length, 'month')}: ${fmt(sum('joined'))} new, ${fmt(sum('returning'))} returning and ${fmt(sum('left'))} leavers. `
      + (sum('left') > inflow ? 'More left than came in.' : sum('left') === inflow ? 'As many left as came in.' : 'More came in than left.')));
  }
  monthTable(fb, F, flow, opening);
  headcount(root, F);
  cohortGrid(root, d, M);
  absence(root, d, t);
}

/* Active last month + new + returning − leavers = active this month: the whole
   page in five lines that add up. */
function bridge(root, d, before, now) {
  const p = panel(`Active drivers, from ${MONTH(before.m)} to ${MONTH(now.m)}`, null, 'ret-bridge');
  root.append(p.panel);
  const hi = d.flow.reduce((a, f) => (N(f.active) > N(a.active) ? f : a), d.flow[0]);
  const lo = d.flow.reduce((a, f) => (N(f.active) < N(a.active) ? f : a), d.flow[0]);
  const dup = (rows) => { const k = (rows || []).filter((r) => r.possible_duplicate_of).length; return k ? `${fmt(k)} may be a second record of another driver` : ''; };
  p.body.append(statement([
    { label: `Active drivers, ${MONTH(before.m)}`, value: fmt(before.active) },
    { label: 'Add: new drivers', value: fmt(now.joined), note: dup(d.started_last_month) || 'first booking ever, on any platform' },
    { label: 'Add: returning drivers', value: fmt(now.returning), note: 'after a month or more without a booking' },
    { label: 'Less: leavers', value: `(${fmt(now.left)})`, note: dup(d.stopped_last_month) || `drove in ${MONTH(before.m)}, no booking in ${MONTH(now.m)}` },
    { label: `Active drivers, ${MONTH(now.m)}`, value: fmt(now.active), kind: 'total',
      note: `Net change ${signed(now.net)}. Highest ${fmt(hi.active)} in ${MONTH(hi.m)}, lowest ${fmt(lo.active)} in ${MONTH(lo.m)}.` },
  ]));
  if (d.people_basis) p.body.append(note(d.people_basis));
}

/* "Possibly the same driver as …", under the name: a suspicion to check, never
   counted (api/public/name_twin.js). */
const lookAlike = (r) => (r.possible_duplicate_of ? `<br><small class="dim" data-dup>Possibly the same driver as ${
  entity('driver', r.possible_duplicate_of.driver_ext_id, r.possible_duplicate_of.name)}</small>` : '');
const platformsCell = (r) => ((r.platforms || []).map(sourceLabel).join(', ') || '<span class="ent-off" title="the monthly summary does not name the platform">—</span>');
function lookAlikes(body, rows, what) {
  const k = rows.filter((r) => r.possible_duplicate_of).length;
  if (k) body.append(el('p', 'cap', `<b>${fmt(k)} of these ${fmt(rows.length)} ${what}</b> may be a second record: check on <a href="${href('same-person')}">Possible duplicates</a>.`));
}

function people(root, d, M, before) {
  const gone = d.stopped_last_month || [], fresh = d.started_last_month || [];
  if (gone.length || fresh.length) excelButton(root, { list: 'joiners-leavers', root, panels: ['ret-leavers', 'ret-new'], said: 'On any platform' });
  const g = el('div', 'grid g2'); root.append(g);
  const { panel: sp, body: sb } = panel(`Leavers, ${M}`,
    `Drove in ${before ? MONTH(before.m) : 'the month before'}, no booking in ${M}.${hides('BK') ? '' : ' Most bookings first.'}`, 'ret-leavers');
  g.append(sp);
  if (!gone.length) empty(sb, `Everybody who drove the month before drove in ${M} too.`);
  else {
    const tbl = tableFrom(gone, [
      { label: 'Driver', key: 'name', render: (r) => entity('driver', r.driver_ext_id, r.name) + lookAlike(r) },
      { label: 'Bookings ever', key: 'lifetime_bookings', num: true, render: (r) => fmt(r.lifetime_bookings) },
      { label: 'Months active', key: 'months_active', num: true },
      { label: 'First month', key: 'first_month', render: (r) => MONTH(r.first_month) },
      { label: 'Last month', key: 'last_month', render: (r) => MONTH(r.last_month) },
      { label: 'Platforms', key: 'platforms', sortValue: (r) => (r.platforms || []).join(), render: platformsCell },
    ], { compact: true, sortable: true, sortId: 'stopped', defaultSort: { key: 'lifetime_bookings', dir: 'desc' },
      foot: { name: `All ${countOf(gone.length, 'leaver')}`, lifetime_bookings: fmt(gone.reduce((a, r) => a + N(r.lifetime_bookings), 0)) } });
    foldRows(sb, tbl, { shown: 12, total: gone.length, noun: 'leaver', key: 'ret-leavers' });
    const big = gone.filter((s) => s.lifetime_bookings >= 200).length;
    if (big) sb.append(el('p', 'cap', `${fmt(big)} of them ${plural(big, 'has', 'have')} 200 bookings or more. Call these first.`));
    lookAlikes(sb, gone, plural(gone.length, 'leaver', 'leavers'));
  }

  const { panel: np, body: nb } = panel(`New drivers, ${M}`, 'First booking ever, on any platform.', 'ret-new');
  g.append(np);
  if (!fresh.length) empty(nb, `Nobody took a first booking in ${M}.`);
  else {
    const tbl = tableFrom(fresh, [
      { label: 'Driver', key: 'name', render: (r) => entity('driver', r.driver_ext_id, r.name) + lookAlike(r) },
      { label: 'Bookings in first month', key: 'bookings', num: true, render: (r) => fmt(r.bookings) },
      { label: 'Platforms', key: 'platforms', sortValue: (r) => (r.platforms || []).join(), render: platformsCell },
    ], { compact: true, sortable: true, sortId: 'started', defaultSort: { key: 'bookings', dir: 'desc' },
      foot: { name: `All ${countOf(fresh.length, 'new driver')}`, bookings: fmt(fresh.reduce((a, r) => a + N(r.bookings), 0)) } });
    foldRows(nb, tbl, { shown: 12, total: fresh.length, noun: 'driver', key: 'ret-new' });
    lookAlikes(nb, fresh, plural(fresh.length, 'new driver', 'new drivers'));
  }
}

/* Newest month first: the month the page is about was the last of 24 rows,
   folded away. Plain counts: "Stopped ▲ +9 worse" needed decoding, and a
   count is not a change. */
function monthTable(host, F, flow, opening) {
  const rows = F.map((f, i) => ({ ...f, opening: !!opening && f.m === opening.cohort,
    joined: opening && f.m === opening.cohort ? null : f.joined,
    rate: i ? (N(f.left) / (N(F[i - 1].active) || NaN)) * 100 : null })).reverse();
  const first = '<span class="ent-off" title="the record starts here, so nobody can be told apart as new, returning or gone">—</span>';
  const sum = (k) => fmt(flow.reduce((a, f) => a + N(f[k]), 0));
  const tbl = tableFrom(rows, [
    { label: 'Month', key: 'm', render: (r) => `${MONTH(r.m)}${r.opening ? ' <small class="dim">opening headcount</small>' : ''}` },
    { label: 'Active drivers', key: 'active', num: true },
    { label: 'New', key: 'joined', num: true, render: (r) => (r.opening ? first : fmt(r.joined)) },
    { label: 'Returning', key: 'returning', num: true, render: (r) => (r.opening ? first : fmt(r.returning)) },
    { label: 'Leavers', key: 'left', num: true, render: (r) => (r.opening ? first : fmt(r.left)) },
    { label: 'Leaver rate', key: 'rate', num: true, render: (r) => (Number.isFinite(r.rate) ? `${r.rate.toFixed(1)}%` : first) },
    { label: 'Net change', key: 'net', num: true, render: (r) => (r.net == null ? first : esc(signed(r.net))) },
  ], { compact: true, sortable: true, sortId: 'flow', defaultSort: { key: 'm', dir: 'desc' },
    foot: { m: `Total, ${countOf(flow.length, 'month')}`, joined: sum('joined'), returning: sum('returning'), left: sum('left'),
      net: flow.some((f) => f.net != null) ? esc(signed(flow.reduce((a, f) => a + N(f.net), 0))) : '' } });
  foldRows(host, tbl, { shown: 6, total: rows.length, noun: 'month', key: 'ret-flow' });
}

/* The headcount as its own chart, highest and lowest named. */
function headcount(root, flow) {
  const p = panel('Active drivers by month', 'Drivers with at least one booking in the month.', 'ret-headcount');
  root.append(p.panel);
  if (!flow.length) { empty(p.body, 'Not enough history to draw.'); return; }
  const box = el('div'); p.body.append(box);
  areaChart(box, flow.map((f) => ({ m: MONTH(f.m), n: Number(f.active) || 0 })), { x: 'm', y: 'n', color: '--ink', aria: 'Active drivers by month' });
}

/* Each month's new drivers, followed. A share can rise again — somebody away
   in month 3 and back in month 5 counts in month 5 — which reads as a mistake
   unless the heading says so; "Still active" is the figure that only falls. */
function cohortGrid(root, d, M) {
  const { panel: cp, body: cb } = panel('How long each month’s new drivers stay',
    'Share of each intake who drove that month. A driver who comes back counts again.', 'ret-cohorts');
  root.append(cp);
  const maxOffset = Math.max(...d.cohorts.map((c) => c.months_observed));
  const row = (c) => {
    const tds = [];
    for (let k = 1; k < maxOffset; k++) {
      const r = c.retained[k];
      if (!r) { tds.push('<td class="num dim">·</td>'); continue; }
      /* A month nobody joined in has no rate: 0 of 0 is not 0%. */
      if (r.pct == null) { tds.push(`<td class="num dim" title="nobody joined in ${esc(MONTH(c.cohort))}">—</td>`); continue; }
      const a = 0.08 + 0.62 * (r.pct / 100);
      tds.push(`<td class="num" style="background:color-mix(in srgb, var(--ink) ${Math.round(a * 100)}%, transparent);${a > 0.45 ? 'color:var(--paper)' : ''}"
        title="${esc(MONTH(r.m))}: ${r.n} of ${c.size}">${r.pct}%</td>`);
    }
    return `<tr><td>${esc(MONTH(c.cohort))}${c.is_left_censored ? ' <small class="dim">opening headcount</small>' : ''}</td>
      <td class="num">${fmt(c.size)}</td><td class="num">${c.size ? `${fmt(c.still_active)} <small class="dim">${c.still_active_pct}%</small>` : '—'}</td>${tds.join('')}</tr>`;
  };
  /* .tscroll is the class that scrolls: this grid is hand-built, and without
     it its months pushed the page wider than the window. */
  const tbl = el('div', 'tscroll');
  tbl.innerHTML = `<table><thead>
    <tr><th rowspan="2">First booking in</th><th class="num" rowspan="2">Drivers</th><th class="num" rowspan="2">Still active in ${esc(M)}</th>
      ${maxOffset > 1 ? `<th colspan="${maxOffset - 1}">Months after first booking</th>` : ''}</tr>
    <tr>${Array.from({ length: Math.max(0, maxOffset - 1) }, (_, k) => `<th class="num">${k + 1}</th>`).join('')}</tr>
    </thead><tbody>${d.cohorts.map(row).join('')}</tbody></table>`;
  cb.append(tbl);
  const op = d.cohorts.find((c) => c.is_left_censored);
  if (op) cb.append(el('p', 'cap', `${MONTH(op.cohort)} is where the record starts: those ${countOf(op.size, 'driver')} were already working and were not hired that month.`));
  cb.append(el('p', 'cap', `How this is counted: ${esc(d.caveat)}`));
}

function absence(root, d, t) {
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Reason for leaving', fig: null, none: 'Not recorded',
      why: 'No platform says why a driver stops working. Only the driver can tell you.' },
    { label: 'The month in progress', fig: d.current_month_excluded ? MONTH(d.current_month_excluded) : null, none: 'Every month is complete',
      why: d.current_month_excluded ? 'Not counted: a driver who has not worked yet this month has not left.' : 'No month is left out.' },
    { label: 'Tenure of drivers still active', fig: t.median_months_so_far_stayers != null ? `${t.median_months_so_far_stayers}+ months` : null, none: 'Not measured',
      /* It went on "The 152 drivers who left stayed 9 months": 9 is their
         median, so half of them stayed longer. The tile says the median. */
      why: `Half of the ${countOf(N(t.stayers), 'active driver')} have worked this long or longer so far.` },
  ]);
  pageFoot({ colophon: [d.last_complete_month ? `to ${MONTH(d.last_complete_month)}` : 'no complete month', `${countOf(N(d.people_total), 'driver')} since the record began`] }, root);
}
