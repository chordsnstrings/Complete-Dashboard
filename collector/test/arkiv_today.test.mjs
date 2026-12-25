/* The page phase, section "Today" — each page under the contract.
   ═══════════════════════════════════════════════════════════════════════════
   docs/UI-REDESIGN-PLAN.md §4 (Today), the operator's rulings (§1) and the
   house principle. For every converted page: the contract's shape under the
   skin, its figures against the answer the page itself received, and its
   absences with their true reasons. (The checks that the old skin still
   built the old page went with the Classic screen, removed 2026-12-25, and
   test/arkiv_classic_frozen.test.mjs with them.)

   Synthetic data only: the mock, and fixtures built here. */
import { harness, shape } from './arkiv_pages.mjs';

const { check, start, open, done } = harness('Arkiv page phase — Today');
await start();

/* ══ #insights ═════════════════════════════════════════════════════════════
   Rebuilt 2026-12-25 (MASTER-PLAN stage 1) from an essay of ten panels into
   one list, its counts and the four things that need their own answer. */
console.log('\n#insights');
const cells = (page, key, part = 'tbody') => page.evaluate(([k, p]) => [...document.querySelectorAll(`#view [data-panel="${k}"] ${p} tr`)]
  .map((tr) => [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim())), [key, part]);
{
  const { ctx, page, answer } = await open('arkiv', 'insights');
  const s = await shape(page);
  const sum = answer('/api/insights/summary');
  check('the order: At a glance, the list, the counts, Uber\'s targets, licences, documents, trackers, how to read it',
    JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Most urgent first', 'Open actions, by kind', 'What Uber asks the fleet to meet',
      'How old the expired licences are', 'Vehicle documents expiring', 'Cars with a silent tracker', 'How to read this page']), JSON.stringify(s.heads));
  check('the verdict leads and grades the open count', s.first === 'cband' && s.vdctIn00);
  check('five tiles, Open actions the hero and the summary\'s own total', s.glance === 5 && s.hero === 'Open actions'
    && s.values['Open actions'] === String(sum.total.n), JSON.stringify(s.values));
  check('a cost nobody worked out is ABSENT with a reason, never 0', s.na['Holding cost of idle cars (est.)'] === 'not priced'
    && s.na['Lost to cancellations (est.)'] === 'not priced' && s.bare.length === 0, JSON.stringify(s.na));
  const chips = await page.evaluate(() => [...document.querySelectorAll('#view .fnd-chips a')].map((a) => [a.getAttribute('href'), a.textContent]));
  check('every area and urgency is an address with its count', chips.length === 1 + sum.by_category.length + sum.by_severity.length
    && sum.by_category.every((c) => chips.some(([h, t]) => h === `#insights/${c.category}` && t.endsWith(`(${c.n})`)))
    && chips.some(([h]) => h === '#insights/severity/critical'), JSON.stringify(chips));
  const kind = await cells(page, 'ins-kind');
  check('the counts by kind are the summary\'s, one row a rule', kind.length === sum.by_code.length
    && kind.reduce((a, r) => a + Number(r[1]), 0) === sum.by_code.reduce((a, r) => a + Number(r.n), 0), JSON.stringify(kind));
  check('…and the total row adds them up', (await cells(page, 'ins-kind', 'tfoot'))[0][1] === String(sum.by_code.reduce((a, r) => a + Number(r.n), 0)));
  const rec = await cells(page, 'ins-recs');
  check('a target is Met or Missed, in words, with the gap: cancellation over its target is missed',
    /^▼ Missed, 6 points below/.test(rec[0][5]) && /^▼ Missed, 5 points above/.test(rec[1][5]) && /^▲ Met, 0\.12 above/.test(rec[2][5]), JSON.stringify(rec));
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}
/* A target with no figure on one side: missingTarget() read the null as 0
   and printed "on target" (plan §4 #insights, FIX rule 4). */
{
  const { ctx, page } = await open('arkiv', 'insights', { fixtures: {
    '/api/recommendations': (_q, real) => ({ ...real, rows: [...real.rows,
      { platform: 'uber', rec_type: 'TRIP_COMPLETION', period_start: null, period_end: null,
        org_value: null, target_value: null, flagged_count: 2, flagged: [] }] }),
  } });
  const last = (await cells(page, 'ins-recs')).pop();
  check('a target with no published figure reads "no target published", never Met', /no target published/i.test(last[5]) && !/Met/.test(last[5]), last.join('|'));
  await ctx.close();
}
const PRICED = {
  total: { n: 93, priced_n: 15 },
  by_severity: [{ severity: 'critical', n: 85 }, { severity: 'warning', n: 8 }],
  by_category: [{ category: 'utilisation', n: 55 }, { category: 'compliance', n: 35 }, { category: 'revenue', n: 3 }],
  by_code: [
    { code: 'idle_vehicle', category: 'utilisation', n: 55, priced: 14, impact: '23520.00', channels: [] },
    { code: 'vehicle_doc_expiring', category: 'compliance', n: 35, priced: 0, impact: null, channels: [] },
    { code: 'cancellation_rate', category: 'revenue', n: 3, priced: 1, impact: '397.68', channels: ['bolt'] },
  ],
  stored_rows: 608, resolved_since_last_run: 413,
};
{
  const LIC = (_q, real) => ({ ...real, truncated: false, insights: [5, 40, 200, 400, 401]
    .map((d, i) => ({ code: 'licence_expired', severity: i ? 'warning' : 'critical', category: 'compliance', entity_type: 'driver',
      entity_id: `drv-${i}`, title: 't', action: 'a', metric: -d, impact_aed: null })) });
  const { ctx, page } = await open('arkiv', 'insights', { fixtures: { '/api/insights/summary': PRICED, '/api/insights': LIC } });
  const s = await shape(page);
  check('the two costs are the summary\'s, marked as estimates with the assumption beside them',
    s.values['Holding cost of idle cars (est.)'] === 'AED 23,520.00' && /AED 120 a day/.test(s.subs['Holding cost of idle cars (est.)'])
    && s.values['Lost to cancellations (est.)'] === 'AED 397.68' && /30%/.test(s.subs['Lost to cancellations (est.)']), JSON.stringify([s.values, s.subs]));
  check('…and the rest are counted as having none', s.values['With no cost estimate'] === String(93 - 15), s.values['With no cost estimate']);
  const cap = await page.evaluate(() => document.querySelector('[data-panel="ins-lic"] .pbody')?.textContent || '');
  check('expired licences say how many belong to somebody still driving', /5 licences: 1 belongs to somebody who drove in the last 30 days/.test(cap), cap);
  await ctx.close();
}
/* A server without by_code: the page counts the rows it holds, and its total
   says so by differing from none of them. */
{
  const { ctx, page, answer } = await open('arkiv', 'insights', { fixtures: {
    '/api/insights/summary': (_q, real) => { const { by_code: _drop, ...rest } = real; return rest; } } });
  const n = answer('/api/insights').insights.length;
  check('with no count by kind from the server, the kinds are counted from the rows', (await cells(page, 'ins-kind', 'tfoot'))[0][1] === String(n), String(n));
  await ctx.close();
}

/* ══ #playbook ═════════════════════════════════════════════════════════════
   The Action list: what to do, how much it is worth, who, and where to go. */
console.log('\n#playbook');
{
  const { ctx, page, answer } = await open('arkiv', 'playbook');
  const s = await shape(page);
  const d = answer('/api/playbook');
  check('the page leads with what is earned and not in hand, then the list, then how it was worked out',
    JSON.stringify(s.heads) === JSON.stringify(['Earned, not yet in the bank', 'What to do', 'Estimate the upside', 'Car utilisation, last 31 days',
      'Documents to renew', 'How each action was worked out', 'What is not known, and why']), JSON.stringify(s.heads));
  const rows = await cells(page, 'pb-list');
  check('every action the server filed is on the list, once', rows.length === d.actions.length, `${rows.length} ${d.actions.length}`);
  check('the claim names the two amounts to collect first', /^\d+ actions\. The most valuable this week: collect AED [\d,.]+ owed by \d+ accounts? and AED [\d,.]+ in cash/.test(
    await page.evaluate(() => document.querySelector('.vdct-claim').textContent)));
  check('Active Cars is the hero, and no figure is blank', s.hero === 'Active Cars' && s.bare.length === 0, JSON.stringify(s.values));
  check('who is doing an action, and whether it is done, is said to be unrecorded', s.abs[0].fig === 'Not recorded', JSON.stringify(s.abs[0]));
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}

/* ══ #compare ══════════════════════════════════════════════════════════════
   Rebuilt 2026-12-25: the money leads, the two days share one chart, the
   tracker left the platform table, and people's rows carry no "better". */
console.log('\n#compare');
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
{
  const { ctx, page, answer } = await open('arkiv', 'compare');
  const s = await shape(page);
  const p = answer('/api/compare');
  const A = p.totals.a, B = p.totals.b, rb = p.revenue_basis;
  check('the order: At a glance, platforms, the four hour charts, drivers, who is out, collection, what is not known',
    JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'By platform', 'Hour by hour, both days', 'Bookings', 'Gross Revenue', 'Bookings cancelled',
      'Active Drivers', 'Drivers with fewer bookings', 'Drivers with more bookings', 'Who is out', 'Was everything collected?', 'What is not known, and why']),
    JSON.stringify(s.heads));
  check('the toolbar keeps both days, Swap, Today vs yesterday and the whole-day switch',
    await page.evaluate(() => document.querySelectorAll('#view .toolbar input[type=date], #view .toolbar a.btn').length) === 5);
  check('Gross Revenue leads, the hour chart\'s own figure, marked as an estimate when it holds one', s.hero === 'Gross Revenue (est.)'
    && s.values['Gross Revenue (est.)'] === aed(rb.a.revenue_by_cut) && s.subs['Gross Revenue (est.)'].includes(aed(rb.b.revenue_by_cut)), JSON.stringify([s.values, rb]));
  check('one figure per tile: the count and the rate are two tiles', s.values['Trips Completed'] === String(A.completed)
    && s.values['Completion Rate'] === `${(100 * A.completed / A.bookings).toFixed(1)}%` && s.subs['Trips Completed'].includes(`vs ${B.completed}`), JSON.stringify(s.values));
  const tone = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view .kpis.glance .kpi')]
    .map((k) => [k.querySelector('.l').textContent.trim(), k.querySelector('.dlt')?.className || ''])));
  check('a rise in the Cancellation Rate is red', /dlt-negative/.test(tone['Cancellation Rate']), JSON.stringify(tone));
  const plat = await cells(page, 'cmp-channel'), foot = await cells(page, 'cmp-channel', 'tfoot');
  const booked = p.platforms.filter((r) => r.platform !== 'fms');
  check('the platforms are the booking platforms only; the tracker is not one of them', plat.length === booked.length
    && !plat.some((r) => /FMS|telematics/i.test(r[0])), JSON.stringify(plat));
  check('…and their total is the page\'s bookings, both days', foot[0][1] === String(A.bookings) && foot[0][2] === String(B.bookings), JSON.stringify(foot[0]));
  check('…with the estimate, the total is the tile\'s', foot[1][6] === aed(rb.a.revenue_by_cut) && foot[1][7] === aed(rb.b.revenue_by_cut), JSON.stringify(foot[1]));
  const pair = await page.evaluate(() => [...document.querySelectorAll('#view [data-panel^="cmp-h-"]')].map((q) => ({ key: q.dataset.panel,
    absent: q.querySelectorAll('svg [data-absent]').length, a: [...new Set([...q.querySelectorAll('svg [data-side="a"]')].map((m) => m.getAttribute('fill')))],
    b: [...new Set([...q.querySelectorAll('svg [data-side="b"]')].map((m) => m.getAttribute('fill')))] })));
  const past = p.hours.filter((h) => h.past_cut).length;
  check('four measures, both days in one chart: the later day in ink, the earlier in grey', pair.length === 4 && pair[0].a[0] === 'var(--ink)'
    && pair[0].b[0] === 'var(--grey)', JSON.stringify(pair));
  check('an hour today has not reached is an outline, never a bar of zero', pair.every((q) => q.absent >= past && q.absent > 0), JSON.stringify([past, pair.map((q) => q.absent)]));
  const down = await cells(page, 'cmp-down'), up = await cells(page, 'cmp-up');
  const fewer = p.drivers.filter((d) => d.d_bookings < 0).length, more = p.drivers.filter((d) => d.d_bookings > 0).length;
  check('everyone who took fewer is on one list and everyone who took more on the other', down.length === fewer && up.length === more, `${down.length}/${fewer} ${up.length}/${more}`);
  const df = (await cells(page, 'cmp-down', 'tfoot'))[0];
  check('…each with its total', Number(df[2]) - Number(df[1]) === -p.drivers.filter((d) => d.d_bookings < 0).reduce((a, d) => a + d.d_bookings, 0), JSON.stringify(df));
  check('a person\'s row says which way and how much, and never better or worse', await page.evaluate(() =>
    document.querySelectorAll('#view [data-panel="cmp-down"] .dlt, #view [data-panel="cmp-up"] .dlt').length === 0));
  const late = await cells(page, 'cmp-fresh');
  check('only a late source is listed, with what it brings and whether it matters here', late.length === 1 && /never/.test(late[0][2])
    && /missing work/.test(late[0][3]), JSON.stringify(late));
  check('the tracker\'s trips are in the collection check', (await page.evaluate(() => document.querySelector('[data-panel="cmp-fresh"]').textContent))
    .includes(`Tracker trips (GPS): ${A.telematics} today, ${B.telematics} yesterday`));
  check('what is not known: the bookings priced, the hours to come, whether a driver left', s.abs.length === 3
    && s.abs[0].fig === `${A.priced} of ${A.bookings}` && /hour/.test(s.abs[1].fig) && s.abs[2].fig === 'Not known', JSON.stringify(s.abs.map((c) => c.fig)));
  check('no sideways scroll at 1440', s.overflowX <= 0 && s.bare.length === 0, `${s.overflowX} ${JSON.stringify(s.bare)}`);
  /* Every column of every driver is one click away, drawn on that click. */
  await page.click('#view details.fold > summary');
  await page.waitForSelector('#view details.fold tbody tr', { timeout: 5000 }).catch(() => null);
  const all = await page.evaluate(() => document.querySelectorAll('#view details.fold tbody tr').length);
  check('the full driver table opens on a click', all === p.drivers.length, `${all} ${p.drivers.length}`);
  await ctx.close();
}
/* THE STRIP'S NET REVENUE STANDS ON THE GROSS BESIDE IT. Taken from today's
   own Income Statement it covered the priced trips only, beside a Gross that
   values every trip, and was absent until a Bolt order settled (production,
   2026-12-25 11:20 Dubai: Gross 5,640.33, Net absent). REVERSION: print
   today's own statement again and the first check fails. */
{
  const stmt = (q) => ({ from: q.from, to: q.to, gross_revenue: q.from === q.to ? 100 : 200000,
    net_revenue: q.from === q.to ? null : 158000, net_revenue_absent_reason: q.from === q.to ? 'no Bolt order yet' : null });
  const strip = async (fixtures) => {
    const { ctx, page } = await open('arkiv', 'compare', { fixtures });
    await page.waitForSelector('#todayNow .tn-f', { timeout: 15000 });
    const r = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#todayNow .tn-f')].map((f) => [
      f.querySelector('.lb-l').textContent.trim(), { v: f.querySelector('b').textContent.trim(), t: f.title }])));
    await ctx.close(); return r;
  };
  const n = (x) => Number(String(x).replace(/[^\d.]/g, ''));
  const seen = [];
  const a = await strip({ '/api/finance/income-statement': (q) => { seen.push([q.from, q.to]); return stmt(q); } });
  const g = Object.entries(a).find(([k]) => /^Gross Revenue/.test(k))?.[1];
  check('the strip\'s Net Revenue is the Gross beside it times the share kept', !!g && Math.abs(n(a['Net Revenue (est.)']?.v) - n(g.v) * 0.79) < 0.011, JSON.stringify(a));
  check('…and says the share, the days it was measured on and what is in it', /^79% of Gross Revenue: what the fleet kept from .+ to .+, after each platform’s commission and with tips and tolls$/.test(a['Net Revenue (est.)']?.t || ''), a['Net Revenue (est.)']?.t);
  check('…over 14 days that end the day before yesterday', seen.some(([f, t]) => (Date.parse(t) - Date.parse(f)) / 864e5 === 13
    && Math.round((Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date())) - Date.parse(t)) / 864e5) === 2), JSON.stringify(seen));
  const b = await strip({ '/api/finance/income-statement': (q) => ({ ...stmt(q), net_revenue: null, net_revenue_absent_reason: 'Bolt orders are missing' }) });
  check('no share to measure: a dash with the reason, never a figure', b['Net Revenue (est.)']?.v === '—' && /Bolt orders are missing/.test(b['Net Revenue (est.)']?.t), JSON.stringify(b['Net Revenue (est.)']));
}
/* A waiting time is null below two bookings: one side measured and the other
   not is not a change of the measured side's size. */
{
  const { ctx, page } = await open('arkiv', 'compare', { fixtures: { '/api/compare': (_q, real) => ({ ...real,
    drivers: real.drivers.map((d, i) => (i ? d : { ...d, a: { ...d.a, wait_min: 90 }, b: { ...d.b, wait_min: null } })) }) } });
  await page.click('#view details.fold > summary');
  await page.waitForSelector('#view details.fold tbody tr', { timeout: 5000 }).catch(() => null);
  const waits = await page.evaluate(() => [...document.querySelectorAll('#view details.fold tbody tr')].map((r) => r.children[4].textContent.replace(/\s+/g, ' ').trim()));
  check('a waiting time measured on one day only prints no change beside it', waits.some((w) => /^1\.5 h vs —$/.test(w)), JSON.stringify(waits));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'compare', { width: 390 });
  const s = await shape(page);
  check('#compare at 390: no sideways scroll', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}

/* ══ #analyst ══════════════════════════════════════════════════════════════ */
console.log('\n#analyst');
const anRead = (page) => page.evaluate(() => {
  const v = document.querySelector('#view');
  const txt = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
  return {
    tabs: v.querySelectorAll('.tabs a').length,
    toned: v.querySelectorAll('.finding[class*="t-"]').length,
    chips: [...v.querySelectorAll('.an-chip')].map(txt),
    when: v.querySelectorAll('[data-panel="an-cards"] .an-when').length,
    cards: v.querySelectorAll('[data-panel="an-cards"] .an-claim').length,
    older: [...v.querySelectorAll('.an-older')].map((d) => ({ n: d.querySelectorAll('.finding').length,
      why: d.querySelectorAll('.fwhy').length, sum: txt(d.querySelector('summary')) })),
    times: [...v.querySelectorAll('.an-times')].map(txt),
    na: [...v.querySelectorAll('[data-panel="an-cards"] .an-na')].map(txt),
    fate: [...v.querySelectorAll('[data-panel="an-fate"] .hb[data-click]')].length,
    note: /kept rather than hidden/.test(v.textContent),
  };
});
{
  const { ctx, page, answer } = await open('arkiv', 'analyst');
  const s = await shape(page);
  const r = await anRead(page);
  const d = answer('/api/analyst/findings');
  const keys = new Set(d.findings.map((f) => [f.dimension, f.segment, f.metric, f.direction].join('|')));
  check('confirmed: 00, the fate of every claim, above/below, per pass and by cut, the cards, †',
    JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'What became of every claim', 'Segments above the rest of the fleet',
      'Segments below the rest of the fleet', 'Confirmed judgements per pass', 'Which cut the model found things in',
      'Every claim, latest judgement first', '† What this page does not know']), JSON.stringify(s.heads));
  check('the tab bar keeps its five addresses', r.tabs === 5, String(r.tabs));
  check('the hero counts DISTINCT claims, the judgements under it', s.hero === 'Survived the check — distinct claims'
    && s.values[s.hero] === String(keys.size) && s.subs[s.hero].startsWith(`${d.findings.length} judgement`), JSON.stringify([s.values, s.subs[s.hero]]));
  check('five tiles, none toned (a verdict is not better or worse)', s.glance === 5
    && !(await page.evaluate(() => document.querySelectorAll('#view .kpis.glance .kpi[class*=" t-"]').length)), String(s.glance));
  check('01: the four verdicts as bars, each an address of its tab', r.fate === 4, String(r.fate));
  check('cards: one per claim, each chip ink with its glyph, each naming its window and pass, none toned',
    r.cards === keys.size && r.chips.every((c) => c.startsWith('✓')) && r.when === keys.size && r.toned === 0,
    JSON.stringify([r.cards, r.chips, r.when, r.toned]));
  check('the † band: window, property rows, whether anyone acted, worth in money', s.abs.length === 4
    && s.abs[2].fig === 'Not recorded' && s.abs[3].fig === 'Not priced' && /of/.test(s.abs[0].fig), JSON.stringify(s.abs.map((c) => c.fig)));
  check('two highlights', s.hl === 2, String(s.hl));
  await ctx.close();
}
/* The same claim judged by three passes: one card, the older two folded
   beneath it in FULL (the review's correction — rule 1). */
{
  const { ctx, page } = await open('arkiv', 'analyst', { fixtures: { '/api/analyst/findings': (_q, real) => {
    const f = real.findings[0];
    const older = [1, 2].map((k) => ({ ...f, id: 90 + k, measured_value: f.measured_value - k,
      created_at: new Date(Date.parse(f.created_at) - k * 864e5).toISOString() }));
    return { ...real, findings: [...real.findings, ...older] };
  } } });
  const r = await anRead(page);
  const s = await shape(page);
  check('three judgements of one claim are ONE card, "judged 3 times", the measured range stated',
    r.cards === 2 && r.times.length === 1 && /^Judged 3 times, .* measured 68\.2% – 70\.2%\.$/.test(r.times[0]), JSON.stringify(r.times));
  check('…and the two earlier judgements fold beneath it as full cards, each with its why', r.older.length === 1
    && r.older[0].n === 2 && r.older[0].why === 2 && /2 earlier judgements/.test(r.older[0].sum), JSON.stringify(r.older));
  check('…the hero still counts claims, not judgements', s.values[s.hero] === '2', s.values[s.hero]);
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'analyst/refuted');
  const s = await shape(page); const r = await anRead(page);
  check('refuted: its hero, how far the model was off, the kept-not-hidden note', s.hero === 'Contradicted by the data — distinct claims'
    && s.heads.includes('How far the model was off') && r.note && r.chips.every((c) => c.startsWith('✗')), JSON.stringify([s.hero, s.heads]));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'analyst/immaterial');
  const s = await shape(page);
  const cap = await page.evaluate(() => document.querySelector('[data-panel="an-small"] .cap')?.textContent || '');
  check('immaterial: each claim against the materiality floor, and which floor it is under', s.hero === 'True but too small to act on — distinct claims'
    && /The floor is a \d+% difference/.test(cap) && /under the difference floor/.test(cap), cap);
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'analyst/unsupported');
  const r = await anRead(page);
  check('unsupported: a value the database could not measure says "not measured", never a bare dash',
    r.na.length === 3 && r.na.every((x) => x === 'not measured') && r.chips.every((c) => c.startsWith('?')), JSON.stringify(r.na));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'analyst/rules');
  const s = await shape(page);
  const sw = await page.evaluate(() => [...document.querySelectorAll('[data-panel="an-pick"] tbody tr')]
    .map((tr) => tr.querySelectorAll('.chn .sw').length));
  check('rules: the three thresholds as the 00 band, the four tables kept', s.glance === 3
    && JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Numbers the model can check', 'Groups the model can compare',
      'What the model could pick from, this window', 'Minimum absolute difference, by unit']), JSON.stringify(s.heads));
  check('…a metric carried by one platform names it with its swatch, not coloured text', JSON.stringify(sw) === '[2,1]', JSON.stringify(sw));
  await ctx.close();
}
/* TWO CACHED ANSWERS OF TWO AGES. The tile and the statement under it are two
   routes, each cached on its own clock: a minute after a collection production
   printed Gross Revenue AED 480.37 apart on one screen. The table of platforms
   had it too (17,819 bookings under a tile of 17,830), so the whole set is
   asked again. REVERSION: drop the second asking from overview.js and the
   first check fails. */
{
  let asked = 0;
  const fresh = 123456.78;
  const { ctx, page } = await open('arkiv', 'overview', { fixtures: {
    '/api/kpis': (q, real) => ({ ...real, trips: 1000, revenue: String(fresh) }),
    '/api/mix': (q, real) => (q.by === 'platform' ? [{ label: 'uber', n: q.t ? 900 : 889, revenue: null, priced_n: 0 }, { label: 'hotel', n: 100, revenue: 9073, priced_n: 100 }] : real),
    '/api/finance/income-statement': (q, real) => { if (q.t) asked += 1; return { ...real, gross_revenue: q.t ? fresh : fresh - 480.37 }; } } });
  const r = await page.evaluate(() => ({
    tile: document.querySelector('#view [data-kpi] .n') && [...document.querySelectorAll('#view .kpi')].find((k) => k.querySelector('.l')?.textContent.trim() === 'Gross Revenue')?.querySelector('.n')?.textContent.trim(),
    row: [...document.querySelectorAll('[data-panel="ov-revenue"] tr')].find((t) => /^Gross Revenue/.test(t.textContent.trim()))?.querySelector('td.num')?.textContent.trim(),
    all: document.querySelector('[data-panel="ov-channel"] tfoot tr')?.textContent.replace(/\s+/g, ' ').trim() }));
  check('the table of platforms totals the tile above it', /1,000/.test(r.all || ''), r.all);
  check('the Gross Revenue tile and the statement under it are one figure, asked again when they were not', r.tile === 'AED 123,456.78' && r.row === r.tile, JSON.stringify(r));
  check('…once, not in a loop', asked === 1, String(asked));
  await ctx.close();
}

/* The Classic screen was removed (2026-12-25): the old skin's page is no
   longer reachable (index.html stamps Arkiv on every load), so its check
   went with it. */

/* ══ #action ═══════════════════════════════════════════════════════════════ */
console.log('\n#action');
{
  /* The rule writes metric 0 for every idle car (src/insights.js); the mock's
     row leaves it out. */
  const { ctx, page } = await open('arkiv', 'action/idle_vehicle/L46207', { fixtures: {
    '/api/insights': (_q, real) => ({ ...real, insights: real.insights.map((x) => (x.code === 'idle_vehicle' ? { ...x, metric: 0 } : x)) }) } });
  const s = await shape(page);
  const hero = await page.evaluate(() => ({ sw: !!document.querySelector('#view .kpis.glance .is-hero .n .sw-proj'),
    title: document.querySelector('#viewTitle')?.textContent || '' }));
  /* "Who is on it" (REV, 2026-11-12): the finding-owner panel sits between
     the actions and the † band; a visitor is told it is for signed-in people. */
  check('00, what we found and what to do side by side, who is on it, †', JSON.stringify(s.heads)
    === JSON.stringify(['At a glance', 'What we found', 'What to do', 'Who is on it', '† What this page does not know']), JSON.stringify(s.heads));
  check('a modelled size is the hero, with the hatch swatch and its label', s.hero === 'Sized at'
    && s.values['Sized at'] === 'AED 1,680.00' && hero.sw && /modelled holding cost/.test(s.subs['Sized at']), JSON.stringify(s.values));
  check('the figure the rule fired on says what it is, per rule', s.subs['Measured at'] === 'bookings in the last 14 days',
    s.subs['Measured at']);
  check('a tile for the same rule elsewhere, zero said as such', s.values['The same rule elsewhere'] === '0'
    && /no other open finding/.test(s.subs['The same rule elsewhere']), JSON.stringify(s.subs));
  /* "Whether anyone acted — not recorded" stopped being true when findings
     gained owners (REV): who took one and how it closed is now recorded, under
     Who is on it. What is still unknown is whether the fix WORKED. */
  check('the † band: parked on purpose, where the AED comes from, whether the fix worked, what the figure is not',
    JSON.stringify(s.abs.map((c) => c.label)) === JSON.stringify(['Whether the car is parked on purpose', 'Where the AED comes from',
      'Whether the fix worked', 'What the figure is not']) && s.abs[1].fig === 'An assumption'
      && /recorded under Who is on it/.test(s.abs[2].why || ''), JSON.stringify(s.abs));
  check('the page is still titled by the finding', /L46207 is reporting but has not earned/.test(hero.title), hero.title);
  await ctx.close();
}
{
  const stale = [['L82923', 38], ['L11111', 120], ['L22222', 7]].map(([p, h]) => ({ code: 'stale_tracker', severity: h > 72 ? 'critical' : 'warning',
    category: 'data', entity_type: 'vehicle', entity_id: p, title: `${p} has not reported a position for ${h}h`,
    detail: 'd', action: 'a', impact_aed: null, metric: h, computed_at: '2026-08-21T09:00:00Z', window_start: null }));
  const { ctx, page } = await open('arkiv', 'action/stale_tracker/L82923', { fixtures: {
    '/api/insights': (_q, real) => ({ ...real, insights: [...real.insights.filter((x) => x.code !== 'stale_tracker'), ...stale] }) } });
  const s = await shape(page);
  const r = await page.evaluate(() => ({
    bars: [...document.querySelectorAll('[data-panel="act-every"] .hb .k')].map((k) => k.textContent),
    sib: document.querySelectorAll('[data-panel="act-siblings"] tbody tr').length }));
  check('with no size, the figure the rule fired on is the hero, in its own unit', s.hero === 'Measured at'
    && s.values['Measured at'] === '38 h' && s.subs['Measured at'] === 'hours since the tracker last filed a position', JSON.stringify(s.values));
  check('02: the same rule on every entity, largest first, this one marked', JSON.stringify(r.bars)
    === JSON.stringify(['L11111', 'L82923 · this finding', 'L22222']), JSON.stringify(r.bars));
  check('03: every sibling in the table', r.sib === 2, String(r.sib));
  check('an unpriced rule says so in the band, never a nought', s.abs.some((c) => c.label === 'What it would cost' && c.fig === 'Not priced'));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'action/nope/-');
  const t = await page.evaluate(() => document.querySelector('#view').textContent);
  check('a finding that is not open says so, as before', /no longer open/.test(t), t.slice(0, 120));
  await ctx.close();
}
/* The Classic screen was removed (2026-12-25): the old skin's page is no
   longer reachable (index.html stamps Arkiv on every load), so its check
   went with it. */

await done();
