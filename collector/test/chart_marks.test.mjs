/* The chart marks, under both skins — STEP 2 of the reskin.
   ═══════════════════════════════════════════════════════════════════════════
   docs/UI-REDESIGN-PLAN.md §3 "Charts" and SPEC §4-§5, and the operator's
   ground rule for every reskin step: production keeps today's look until the
   flip, so the old skin must draw exactly what it drew, and Arkiv must draw
   the spec. One charts.js serves both.

   HOW ONE FILE DRAWS TWO SKINS, and what this file holds down:

   0. THE FORM IS A TOKEN. app.css declares the old skin's --mk-* (today's
      forms, value for value); the Arkiv block declares SPEC's, generated from
      tokens.js MARK; charts.js markForm() reads whichever is in force, and
      reads a token, never the skin. With no stylesheet it falls back to the
      old skin's forms, which is what production draws.
   1. barChart — SPEC §4: at most 24px thick, the DATA end rounded 4px and the
      baseline square (a path; a rect's rx rounds all four corners), a 2px gap
      between touching bars. A projection is a HATCH in its own colour (§5),
      and #forecast's caption, which said "Hatched bars are forecast" over
      solid bars, now names what is drawn in either skin. The old skin: the
      <rect> with rx ≤ 3 it always drew, solid forecast bars.
   2. gapBars — THE SWAP (SPEC §5). Not measured is an OUTLINE (1px grey-2, no
      fill, the same data end, the full height); an unfinished period (today,
      a clipped week) is a HATCH in its own colour; a second measure behind
      the bar is a WASH, because under Arkiv an outline means "not measured".
      The old skin keeps the hatched void, the hollow dashed bar and the
      outline behind. And every sentence that names a treatment — gapBars'
      own three, #overview's two, #demand's three, #causes', the driver
      Record's four — prints the word for what is drawn, in either skin.

   THE CLASSIC SCREEN WAS REMOVED on 2026-12-25 (the operator: "Remove
   classic screen"). index.html stamps Arkiv for everyone and no longer reads
   ?skin, so every page this file opened under ?skin=classic drew Arkiv, and
   each "old skin:" check asserted marks no reader can be shown. The browser
   half now draws under Arkiv alone: the old-skin checks are deleted where
   they stood, and a check that held both skins keeps its Arkiv half. The
   source checks in section 0 stay — app.css still declares the old --mk-*
   and charts.js still falls back to CLASSIC_FORM with no stylesheet; those
   branches go when the modules lose theirs (docs/REVAMP-PLAN.md R9).

   Synthetic data only. The browser half renders against mockapi.mjs. */
import { readFileSync, readdirSync } from 'node:fs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const PUB = new URL('../api/public/', import.meta.url);
const read = (f) => readFileSync(new URL(f, PUB), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
const T = await import('../api/public/tokens.js');
const app = read('app.css');
const charts = read('charts.js');

/* ══ 0 · the form is a token ══════════════════════════════════════════════ */
console.log('\n0 · the chart form is a token, in both skins');
const oldRoot = (() => {
  const s = strip(app);
  return s.slice(s.indexOf(':root{'), s.indexOf('@media (prefers-color-scheme: dark)'));
})();
const valueIn = (css, name) => (css.match(new RegExp(`(?:^|[;{\\s])${name}:([^;]+);`)) || [])[1]?.trim();
const OLD = { '--mk-fit': '0', '--mk-max': '96', '--mk-end': '3', '--mk-base': '3', '--mk-gap': '0',
  '--mk-steps': '7', '--mk-absent': 'hatch', '--mk-unfinished': 'hollow', '--mk-projected': 'solid' };
for (const [k, v] of Object.entries(OLD))
  check(`the old skin declares ${k}:${v} — today's form`, valueIn(oldRoot, k) === v, String(valueIn(oldRoot, k)));
const genLight = (() => {
  const b = app.indexOf('/* ═══ BEGIN GENERATED TOKENS ═══ */');
  const s = strip(app.slice(b));
  return s.slice(s.indexOf(':root[data-skin="arkiv"]{'), s.indexOf('}', s.indexOf(':root[data-skin="arkiv"]{')));
})();
const SPEC = { '--mk-fit': '1', '--mk-max': '24', '--mk-end': '4', '--mk-base': '0', '--mk-gap': '2',
  '--mk-steps': '6', '--mk-absent': 'outline', '--mk-unfinished': 'hatch', '--mk-projected': 'hatch',
  '--mk-hatch-pitch': '4', '--mk-hatch-angle': '45' };
for (const [k, v] of Object.entries(SPEC))
  check(`the Arkiv block declares ${k}:${v} — SPEC §4-§5`, valueIn(genLight, k) === v, String(valueIn(genLight, k)));
check('the generated values come from tokens.js MARK',
  T.markDeclarations().every((d) => genLight.includes(d + ';')), T.markDeclarations().join(' '));
check('six graphite steps, the length of SEQUENTIAL', T.MARK.steps === String(T.SEQUENTIAL.length));
check('charts.js reads the form from the tokens, never from the skin',
  /getPropertyValue\(k\)/.test(charts) && !/dataset\.skin|data-skin|fleet\.skin/.test(strip(charts)));
check('…and falls back to the old skin’s form when no stylesheet answers',
  /CLASSIC_FORM = Object\.freeze\(\{ fit: false, max: 96, end: 3, base: 3, gap: 0, steps: 7,\s*absent: 'hatch', unfinished: 'hollow', projected: 'solid'/.test(charts));
check('sequentialOf and sequentialIndex are one pick',
  [0, 0.1, 0.33, 0.5, 0.51, 0.9, 1].every((t) => T.sequentialOf(t) === T.SEQUENTIAL[T.sequentialIndex(t)]));
check('…and absence is not step 0 in either', T.sequentialIndex(null) === null && T.sequentialOf(null) === null);
check('a label a reader sees finds its channel: FMS telematics, Uber fleet',
  T.channelKey('FMS telematics') === 'fms' && T.channelKey('Uber fleet') === 'uber' && T.channelKey('uber_fleet') === 'uber');

/* ══ the browser half ═════════════════════════════════════════════════════ */
const srv = mock.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const errors = [];
/* One page, on a quiet route, with charts.js imported into it. index.html
   stamps the attribute and loads arkiv.css before first paint for every
   reader; ?skin= is no longer read (2026-12-25), so `skin` only names the
   page in an error. */
async function open(skin, { scheme = 'light', width = 1440 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme,
    serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${skin}: ${String(e.message).slice(0, 160)}`));
  await page.goto(`${base}/?ui=desktop&skin=${skin}#settings`, { waitUntil: 'load' });
  await page.waitForSelector('#nav a');
  return { ctx, page };
}
/* Render with the real charts.js into a host of a known width. */
const RENDER = async ([fn, width, data, opts]) => {
  const c = await import('/charts.js');
  document.querySelector('#chost')?.remove();
  const host = document.createElement('div');
  host.id = 'chost'; host.className = 'panel';
  host.style.cssText = `width:${width}px;position:absolute;left:0;top:0;background:var(--surface)`;
  document.body.append(host);
  const o = { ...opts };
  if (o.projectedKey) { const k = o.projectedKey; o.projected = (d) => !!d[k]; delete o.projectedKey; }
  if (o.hatchIfKey) { const k = o.hatchIfKey; o.hatchIf = (d) => !!d[k]; delete o.hatchIfKey; }
  const today = (await import('/tz.js')).dubaiDay();
  c[fn](host, data.map((d) => (d.d === 'TODAY' ? { ...d, d: today } : d)), o);
  const svg = host.querySelector('svg');
  const marks = [...host.querySelectorAll('svg > rect[data-rise], svg > path[data-rise]')].map((m) => {
    const b = m.getBBox(), cs = getComputedStyle(m);
    return { tag: m.tagName, x: b.x, w: b.width, h: b.height, rx: m.getAttribute('rx'),
      d: m.getAttribute('d') || '', fill: m.getAttribute('fill'), stroke: m.getAttribute('stroke'),
      paintFill: cs.fill };
  });
  const pats = [...host.querySelectorAll('pattern')].map((p) => ({ id: p.id, w: p.getAttribute('width'),
    rot: p.getAttribute('patternTransform'),
    line: (() => { const l = p.querySelector('line'); return l && { stroke: l.getAttribute('stroke'),
      op: l.getAttribute('stroke-opacity'), sw: l.getAttribute('stroke-width'),
      opNow: getComputedStyle(l).strokeOpacity }; })() }));
  const attrs = (m) => Object.fromEntries([...m.attributes].map((a) => [a.name, a.value]));
  const absent = [...host.querySelectorAll('svg > [data-absent], svg > rect[fill^="url(#gh"]')].map((m) => {
    const b = m.getBBox(); return { tag: m.tagName, w: b.width, h: b.height, ...attrs(m) }; });
  const behind = [...host.querySelectorAll('svg > [data-behind], svg > rect[fill="none"][stroke="var(--rule-strong)"]')]
    .map((m) => { const b = m.getBBox(); return { tag: m.tagName, w: b.width, h: b.height, ...attrs(m) }; });
  const all = marks.map((m, i) => ({ ...m, ...attrs(host.querySelectorAll('svg > rect[data-rise], svg > path[data-rise]')[i]) }));
  const plot = (() => { const g = [...host.querySelectorAll('line.gl')]; if (!g.length) return null;
    const ys = g.map((l) => +l.getAttribute('y1')); return { top: Math.min(...ys), base: Math.max(...ys) }; })();
  return { form: c.markForm(), words: { projected: c.drawnAs('projected'), absent: c.drawnAs('absent'),
    unfinished: c.drawnAs('unfinished'), behind: c.drawnNoun('behind') },
    vb: svg?.getAttribute('viewBox'), marks, all, pats, absent, behind, plot,
    caps: [...host.querySelectorAll('p.cap')].map((p) => p.textContent) };
};

const nine = Array.from({ length: 9 }, (_, i) => ({ d: `2026-08-${String(i + 1).padStart(2, '0')}`, n: 40 + i * 7 }));
const dense = Array.from({ length: 90 }, (_, i) => ({ d: `2026-06-${i}`, n: 10 + (i % 13) }));
const fc = [...nine.slice(0, 6), ...[{ d: 'Oct', n: 90, proj: 1, lo: 70, hi: 110 }, { d: 'Nov', n: 95, proj: 1, lo: 72, hi: 118 }]];

/* A month of days: one nobody collected, one with a silent source, a second
   measure behind every bar, and the last bar TODAY (still being collected). */
const month = Array.from({ length: 14 }, (_, i) => ({ d: `2026-08-${String(i + 10).padStart(2, '0')}`,
  trips: 30 + (i % 5) * 9, tj: 60 + (i % 4) * 11 }));
month[5] = { d: '2026-08-15', uncollected: true };
month[8].sources_silent = 1;
month.push({ d: 'TODAY', trips: 12, tj: 20 });
const weeks = [{ w: '2026-07-06', n: 50, m: 40 }, { w: '2026-07-13', n: 60, m: 45 },
  { w: '2026-07-20', n: 20, m: 30, partial: true, days: 3, of_days: 7 }];
const GAP = { x: 'd', y: 'trips', label: 'bookings', secondary: 'tj', secondaryLabel: 'telematics journeys' };
/* A day of hours, the last three not yet reached (#compare under the contract). */
/* Four days, the third derived rather than filed (#finance's open week). */
const derivedDays = [{ d: '2026-09-01', n: 40 }, { d: '2026-09-02', n: 44 }, { d: '2026-09-03', n: 41, der: true }, { d: '2026-09-04', n: 39 }];
const hours = Array.from({ length: 24 }, (_, i) => ({ h: `${String(i).padStart(2, '0')}:00`, n: i < 21 ? 3 + (i % 4) : 0, gap: i >= 21 }));

const S = {};
{
  const skin = 'arkiv';
  const { ctx, page } = await open(skin);
  S[skin] = {
    gap: await page.evaluate(RENDER, ['gapBars', 1090, month, GAP]),
    wk: await page.evaluate(RENDER, ['gapBars', 700, weeks, { x: 'w', y: 'n', secondary: 'm', inProgress: false }]),
    nine: await page.evaluate(RENDER, ['barChart', 1090, nine, { x: 'd', y: 'n' }]),
    dense: await page.evaluate(RENDER, ['barChart', 515, dense, { x: 'd', y: 'n' }]),
    fc: await page.evaluate(RENDER, ['barChart', 900, fc, { x: 'd', y: 'n', lo: 'lo', hi: 'hi', projectedKey: 'proj' }]),
    hr: await page.evaluate(RENDER, ['gapBars', 900, hours, { x: 'h', y: 'n', gapKey: 'gap', inProgress: false,
      bucketNoun: 'hours', gapLabel: 'not yet reached' }]),
    der: await page.evaluate(RENDER, ['gapBars', 700, derivedDays, { x: 'd', y: 'n', inProgress: false,
      hatchIfKey: 'der', hatchNote: 'derived from the day’s own fares' }]),
  };
  await ctx.close();
}

console.log('\n0 · gapBars counts its absent bars in the unit it is drawn in');
/* "in both skins" until the Classic screen was removed (2026-12-25). */
check('bucketNoun: an hour chart says "3 of 24 hours"',
  S.arkiv.hr.caps.some((c) => c.startsWith('3 of 24 hours: not yet reached')), JSON.stringify(S.arkiv.hr.caps));
check('…and every caller that does not ask still says days',
  S.arkiv.gap.caps.some((c) => /^1 of 15 days: /.test(c)), JSON.stringify(S.arkiv.gap.caps));

console.log('\n0 · gapBars hatches a bar measured differently from its neighbours');
check('hatchIf: the derived day is drawn as the unfinished form, every other bar solid',
  (() => {
    const m = S.arkiv.der.all;
    const solid = (x) => /^var\(/.test(x.fill || '') && !x['stroke-dasharray'];
    return m.length === 4 && solid(m[0]) && solid(m[1]) && solid(m[3]) && !solid(m[2]);
  })(), JSON.stringify(S.arkiv.der.all.map((x) => [x.fill, x['stroke-dasharray'] || ''])));

console.log('\n1 · barChart');
/* The old skin's half of this section — the old form read, the <rect> with
   rx ≤ 3, the 96px ceiling, the old spacing, the solid forecast bar — is
   deleted: the Classic screen was removed (2026-12-25). */
const A = S.arkiv;
check('Arkiv reads SPEC’s', A.nine.form.fit === true && A.nine.form.max === 24 && A.nine.form.end === 4
  && A.nine.form.base === 0 && A.nine.form.gap === 2 && A.nine.form.absent === 'outline'
  && A.nine.form.unfinished === 'hatch' && A.nine.form.projected === 'hatch', JSON.stringify(A.nine.form));
check('Arkiv: every bar is a path with its data end rounded', A.nine.marks.length === 9
  && A.nine.marks.every((m) => m.tag === 'path' && /Q/.test(m.d)), JSON.stringify(A.nine.marks.map((m) => m.tag)));
/* Square at the baseline: the path leaves the baseline straight up, and the
   only curves are the two at the top. */
check('Arkiv: …and square at the baseline (exactly two curves, both at the top)', A.nine.marks.every((m) => {
  const q = [...m.d.matchAll(/Q([\d.]+) ([\d.]+)/g)].map((x) => +x[2]);
  const top = Math.min(...[...m.d.matchAll(/[MVQH ]([\d.]+) ([\d.]+)/g)].map((x) => +x[2]));
  return q.length === 2 && q.every((y) => Math.abs(y - top) < 0.01);
}), A.nine.marks[0]?.d);
check('Arkiv: no bar is thicker than 24px', A.nine.marks.every((m) => m.w <= 24.001),
  JSON.stringify(A.nine.marks.map((m) => +m.w.toFixed(1))));
const gaps = (ms) => ms.slice(1).map((m, i) => m.x - (ms[i].x + ms[i].w));
check('Arkiv: ninety bars in 515px keep a 2px surface gap between touching marks',
  gaps(A.dense.marks).every((g) => g >= 1.999 || A.dense.marks.every((m) => m.w <= 1.5)),
  JSON.stringify(gaps(A.dense.marks).slice(0, 5).map((g) => +g.toFixed(2))));
check('Arkiv: a data end on the axis still reads as the value (the path spans the bar’s height)',
  A.nine.marks.every((m, i) => i === 0 || m.h >= A.nine.marks[i - 1].h - 0.01));

const aProj = A.fc.marks.slice(6);
check('Arkiv: a forecast bar is HATCHED, in its own colour, with a 1px edge in that colour',
  aProj.length === 2 && aProj.every((m) => /^url\(#/.test(m.fill) && m.stroke === 'var(--b400)'),
  JSON.stringify(aProj.map((m) => [m.fill, m.stroke])));
check('Arkiv: …and an observed bar beside it is not', A.fc.marks.slice(0, 6).every((m) => m.fill === 'var(--b400)'));
const pat = A.fc.pats[0];
check('the hatch is SPEC §5: 4px pitch, 45°, a 1px line in the series colour at --hatch-a',
  A.fc.pats.length === 1 && pat.w === '4' && pat.rot === 'rotate(45)' && pat.line.stroke === 'var(--b400)'
  && pat.line.op === 'var(--hatch-a)' && pat.line.sw === '1' && Math.abs(+pat.line.opNow - 0.45) < 0.001,
  JSON.stringify(A.fc.pats));
check('the words follow the form: hatched in Arkiv',
  A.fc.words.projected === 'hatched', JSON.stringify(A.fc.words));
{
  const { ctx, page } = await open('arkiv', { scheme: 'dark' });
  const dk = await page.evaluate(RENDER, ['barChart', 900, fc, { x: 'd', y: 'n', projectedKey: 'proj' }]);
  // 0.56 on the grey paper (2026-10-22; it was 0.53 on #111113): tokens.js HATCH.dark.
  check('dark: the hatch line takes the dark opacity (0.56)', Math.abs(+dk.pats[0]?.line.opNow - 0.56) < 0.001,
    JSON.stringify(dk.pats[0]));
  await ctx.close();
}

console.log('\n2 · gapBars: not measured is an outline, unfinished is a hatch');
{
  /* The old skin's checks here (the 720 × 240 box, the hatched void, the
     hollow today, the outline behind, production's captions) are deleted:
     the Classic screen was removed (2026-12-25). */
  const a = S.arkiv.gap;
  check('Arkiv: drawn at the size it is seen at (the host’s 1,090px)', /^0 0 1090 /.test(a.vb), a.vb);
  const ab = a.absent[0] || {};
  check('Arkiv: the uncollected day is an OUTLINE — 1px abs-outline, no fill, hoverable inside',
    a.absent.length === 1 && ab.tag === 'path' && ab.fill === 'none' && ab.stroke === 'var(--abs-outline)'
    && ab['stroke-width'] === '1' && ab['pointer-events'] === 'all', JSON.stringify(a.absent));
  check('Arkiv: …the width of a bar with the same data end, the full height of the plot',
    ab.w <= 24 && /Q/.test(ab.d || '') && Math.abs(ab.h - (a.plot.base - a.plot.top)) < 1.01,
    JSON.stringify([ab.w, ab.h, a.plot]));
  check('Arkiv: …and the old void pattern is not drawn at all', !a.pats.some((p) => /^gh/.test(p.id)));
  const aLive = a.all[a.all.length - 1];
  check('Arkiv: today’s bar is a HATCH in its own colour, with a 1px edge in that colour',
    aLive.tag === 'path' && /^url\(#ht/.test(aLive.fill) && aLive.stroke === 'var(--b400)'
    && aLive['stroke-width'] === '1' && !aLive['stroke-dasharray'], JSON.stringify(aLive));
  const hp = a.pats.find((p) => aLive.fill === `url(#${p.id})`);
  check('Arkiv: …the SPEC hatch: 4px, 45°, the series colour at --hatch-a',
    hp && hp.w === '4' && hp.rot === 'rotate(45)' && hp.line.stroke === 'var(--b400)' && hp.line.op === 'var(--hatch-a)',
    JSON.stringify(hp));
  check('Arkiv: every other bar is solid, a path with its data end rounded',
    a.all.slice(0, -1).every((m) => m.tag === 'path' && m.fill === 'var(--b400)'), JSON.stringify(a.all.map((m) => m.fill)));
  check('Arkiv: the measure behind is a WASH (14% of the series colour), never an outline',
    a.behind.length === 14 && a.behind.every((m) => m.tag === 'path' && m.fill === 'var(--b400)'
      && +m['fill-opacity'] === 0.14 && !m.stroke), JSON.stringify(a.behind[0]));
  const ac = a.caps.join(' | ');
  check('Arkiv: the captions name what Arkiv draws',
    /It is drawn hatched rather than solid so it is not read as a fall\./.test(ac)
    && /days: nothing was collected — drawn as an empty outline, not as zero\./.test(ac)
    && !/hollow|hatched band/.test(ac), ac);
  const aw = S.arkiv.wk;
  check('a clipped week: hatched under Arkiv, and the caption says so',
    /^url\(#ht/.test(aw.all[2].fill) && /Drawn hatched, because a part-week/.test(aw.caps.join(' ')),
    JSON.stringify([aw.all[2].fill, aw.caps]));
  check('the words: outline/hatch/pale bar under Arkiv',
    a.words.absent === 'outlined' && a.words.unfinished === 'hatched' && a.words.behind === 'a pale bar',
    JSON.stringify(a.words));
}

/* Every caption the plan and the review listed, as a scan of the page code:
   no string names a chart treatment in a literal any more. Each phrase is
   one the product printed; any of them coming back is a caption that says
   "hatched" under an outline (or "hollow" under a hatch) in one of the skins. */
{
  const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  const OLD = [
    ['app.js', /nobody collected is hatched, not zero/], ['app.js', /missing ones are drawn hatched rather/],
    ['app.js', /is '\s*\+\s*'hatched rather than drawn as zero/], ['app.js', /draws its bar hollow/],
    ['app.js', /day is drawn hatched rather than as zero/], ['causes.js', /Hatched columns are months we hold no data/],
    ['driverrecord.js', /drawn as an outline behind each/], ['driverrecord.js', /The outline behind each bar/],
    ['driverrecord.js', /and the outline behind it their position/], ['driverrecord.js', /is drawn hollow and given no verdict/],
    ['charts.js', /Drawn hollow, because a part-week/], ['charts.js', /It is drawn hollow rather than filled/],
    ['charts.js', /drawn as a hatched band, not as zero/], ['forecast.js', /'Hatched bars are forecast\. The months/],
  ];
  const back = OLD.filter(([f, re]) => re.test(code(f))).map(([f, re]) => `${f} ${re}`);
  check(`no caption names a chart treatment in a literal (${OLD.length} phrases, 6 files)`, back.length === 0, back.join(' · '));
}

/* ── 1c · drawn at the size it is seen at, and ticks that fit ─────────────
   #payouts builds its panel, draws the chart, and only then appends the
   panel, so the host measured 0 and the chart was drawn at the 720-unit
   fallback and stretched: ticks at 1.5×, and twelve "23 Dec 2024" labels
   running into each other. Under Arkiv the chart redraws once the host has a
   width, and the tick count follows the width of the labels. */
console.log('\n1c · a chart drawn before its panel is on the page, and ticks that fit');
const DETACHED = async ([fn, width, data, opts]) => {
  const c = await import('/charts.js');
  document.querySelector('#dhost')?.remove();
  const host = document.createElement('div'); host.id = 'dhost';
  c[fn](host, data, opts);                          // drawn while detached
  host.style.cssText = `width:${width}px;position:absolute;left:0;top:0`;
  document.body.append(host);                       // …then put on the page
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50))));
  const svg = host.querySelector('svg');
  const boxes = [...svg.querySelectorAll('text.axis')].filter((t) => t.getAttribute('text-anchor') === 'middle')
    .map((t) => t.getBoundingClientRect()).map((b) => [b.left, b.right]).sort((a, b) => a[0] - b[0]);
  const overlaps = boxes.slice(1).filter((b, i) => b[0] < boxes[i][1] - 0.5).length;
  return { vb: svg.getAttribute('viewBox'), labels: boxes.length, overlaps };
};
const payDays = Array.from({ length: 91 }, (_, i) => {
  const t = new Date(Date.UTC(2024, 11, 23) + i * 7 * 864e5);
  return { day: t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), v: 1000 + (i % 9) * 900 };
});
/* "old skin: a chart drawn detached keeps the 720 fallback" — deleted: the
   Classic screen was removed (2026-12-25). */
{
  const { ctx, page } = await open('arkiv');
  const r = await page.evaluate(DETACHED, ['barChart', 1090, payDays, { x: 'day', y: 'v' }]);
  const g = await page.evaluate(DETACHED, ['gapBars', 1090, payDays, { x: 'day', y: 'v', inProgress: false }]);
  const narrow = await page.evaluate(DETACHED, ['barChart', 515, payDays, { x: 'day', y: 'v' }]);
  check('Arkiv: barChart drawn detached is drawn again at the host’s 1,090px once it is on the page',
    r.vb.startsWith('0 0 1090 '), r.vb);
  check('Arkiv: …and so is gapBars', g.vb.startsWith('0 0 1090 '), g.vb);
  check('Arkiv: 91 "23 Dec 2024"-long labels print as many as fit, and none overlaps',
    r.labels >= 6 && r.overlaps === 0 && g.overlaps === 0, JSON.stringify([r, g]));
  /* Twelve fit at 1,090px; at a two-up panel's 515px they do not, and the
     old fixed twelve ran together there. */
  check('Arkiv: …and at a two-up panel’s 515px, fewer labels and still none overlapping',
    narrow.labels < 12 && narrow.labels >= 3 && narrow.overlaps === 0, JSON.stringify(narrow));
  await ctx.close();
}

/* ── 3 · areaChart ───────────────────────────────────────────────────── */
console.log('\n3 · areaChart: a 10% wash, a gap that is a gap, the endpoint labelled');
const AREA = async ([width, data]) => {
  const c = await import('/charts.js');
  document.querySelector('#ahost')?.remove();
  const host = document.createElement('div'); host.id = 'ahost'; host.className = 'panel';
  host.style.cssText = `width:${width}px;position:absolute;left:0;top:0`;
  document.body.append(host);
  c.areaChart(host, data, { x: 'd', y: 'v', valueFmt: (v) => `${v} trips` });
  const svg = host.querySelector('svg'), cs = (e) => getComputedStyle(e);
  const end = svg.querySelector('.ar-end');
  const vbw = +svg.getAttribute('viewBox').split(' ')[2];
  return { vb: svg.getAttribute('viewBox'),
    stops: [...svg.querySelectorAll('.ar-wash stop')].map((e) => +cs(e).stopOpacity),
    bridge: [...svg.querySelectorAll('.ar-bridge')].map((e) => cs(e).display),
    dots: [...svg.querySelectorAll('.ar-dot')].map((e) => cs(e).r),
    end: end && { shown: cs(end).display !== 'none', text: end.textContent,
      inside: end.getBBox().x >= 0 && end.getBBox().x + end.getBBox().width <= vbw + 0.5 },
    line: [...svg.querySelectorAll('path[stroke]')].map((p) => [p.getAttribute('stroke-width'), p.getAttribute('stroke-linejoin')]) };
};
const series = [{ d: 'a', v: 10 }, { d: 'b', v: 14 }, { d: 'c', v: null }, { d: 'd', v: 12 }, { d: 'e', v: 19 }];
/* "old skin: the 720 box, the 30% → 0 gradient, the dashed bridge…" —
   deleted: the Classic screen was removed (2026-12-25). */
{
  const { ctx, page } = await open('arkiv');
  const r = await page.evaluate(AREA, [800, series]);
  check('Arkiv: drawn at the host’s width', r.vb.startsWith('0 0 800 '), r.vb);
  check('Arkiv: the area is a flat 10% wash', r.stops.length === 2 && r.stops.every((o) => Math.abs(o - 0.1) < 1e-6),
    JSON.stringify(r.stops));
  check('Arkiv: a gap is a gap — no bridge across the hole', r.bridge.length === 1 && r.bridge[0] === 'none',
    JSON.stringify(r.bridge));
  check('Arkiv: markers are r 4', r.dots.length >= 1 && r.dots.every((x) => x === '4px'), JSON.stringify(r.dots));
  check('Arkiv: the endpoint carries its value, inside the drawing', r.end && r.end.shown && r.end.text === '19 trips'
    && r.end.inside, JSON.stringify(r.end));
  check('arkiv: lines stay 2px with round joins', r.line.length === 2 && r.line.every(([w, j]) => w === '2' && j === 'round'),
    JSON.stringify(r.line));
  await ctx.close();
}

/* ── 4 · hbars ─────────────────────────────────────────────────────────── */
console.log('\n4 · hbars: ink, grey deductions, no track ground, a channel row’s gutter marker');
const HB = async ([rows, withColor]) => {
  const c = await import('/charts.js');
  document.querySelector('#hhost')?.remove();
  const host = document.createElement('div'); host.id = 'hhost'; host.className = 'panel';
  host.style.cssText = 'width:700px;position:absolute;left:0;top:0';
  document.body.append(host);
  c.hbars(host, rows, withColor ? { colorFor: (d) => (d.plat ? `--c-${d.plat}` : null) } : {});
  const cs = (e) => getComputedStyle(e);
  return {
    rows: [...host.querySelectorAll('.hb')].map((r) => {
      const f = r.querySelector('.fill'), t = r.querySelector('.track'), m = r.querySelector('.hb-mk'), k = r.querySelector('.k');
      return { label: k.textContent, fill: cs(f).backgroundColor, radius: cs(f).borderRadius,
        track: cs(t).backgroundColor, trackH: t.getBoundingClientRect().height, v: r.querySelector('.v').textContent,
        trackBox: [Math.round(t.getBoundingClientRect().left), Math.round(t.getBoundingClientRect().width)],
        mark: m ? { shown: cs(m).display !== 'none', bg: cs(m).backgroundColor, w: m.getBoundingClientRect().width } : null,
        kColor: cs(k).color, kLeft: (() => { const g = document.createRange(); g.selectNodeContents(k);
          return Math.round(g.getBoundingClientRect().left - r.getBoundingClientRect().left); })() };
    }),
    legend: [...host.querySelectorAll('.legend .sw')].map((e) => cs(e).backgroundColor),
  };
};
const hbRows = [{ label: 'Uber', n: 50 }, { label: 'Earnings', n: 30 }, { label: 'Cash already taken', n: -20 },
  { label: 'A long value', n: 123456789.5 }];
const hbPlat = [{ label: 'Bolt · Comfort', plat: 'bolt', n: 9 }, { label: 'Something else', n: 4 }];
const rgb = (h) => `rgb(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ')})`;
/* The old skin's three here (the --b400 fill and --s2 deduction on the old
   track, no gutter marker, its legend) are deleted: the Classic screen was
   removed (2026-12-25). */
{
  const { ctx, page } = await open('arkiv');
  const r = await page.evaluate(HB, [hbRows, false]);
  const p = await page.evaluate(HB, [hbPlat, true]);
  const [uber, earn, cash] = r.rows;
  check('Arkiv: the default fill is INK', earn.fill === rgb(T.NEUTRAL.ink), earn.fill);
  check('Arkiv: a deduction is GREY, with its − sign', cash.fill === rgb(T.NEUTRAL.grey) && /^−/.test(cash.v),
    JSON.stringify(cash));
  check('Arkiv: no track ground, a bar at most 14px', earn.track === 'rgba(0, 0, 0, 0)' && earn.trackH <= 14,
    JSON.stringify([earn.track, earn.trackH]));
  check('Arkiv: the data end is rounded 4px — the right end, or the left for a deduction',
    earn.radius === '0px 4px 4px 0px' && cash.radius === '4px 0px 0px 4px', JSON.stringify([earn.radius, cash.radius]));
  check('Arkiv: a row labelled with a channel carries that channel’s 3px gutter marker',
    uber.mark && uber.mark.shown && uber.mark.bg === rgb(T.CHANNEL.uber) && uber.mark.w === 3 && uber.kLeft >= 10,
    JSON.stringify(uber));
  check('Arkiv: …so does a row coloured by channel, and a row that is no channel has none',
    p.rows[0].mark?.shown && p.rows[0].mark.bg === rgb(T.CHANNEL.bolt) && !p.rows[1].mark && !earn.mark,
    JSON.stringify(p.rows));
  check('Arkiv: the label stays ink — text never wears the channel', uber.kColor === rgb(T.NEUTRAL.ink), uber.kColor);
  check('Arkiv: every row’s track is one width, however wide its value, so bar lengths compare',
    new Set(r.rows.map((x) => x.trackBox.join())).size === 1, JSON.stringify(r.rows.map((x) => x.trackBox)));
  check('Arkiv: the default legend matches its bars (ink added, grey deducted)',
    r.legend[0] === earn.fill && r.legend[1] === cash.fill, JSON.stringify(r.legend));
  await ctx.close();
}
/* Every caller that drew the default bars under its own key named --b400
   and --s2, which the skin now paints differently from the bars: the key
   must name the job tokens the bars are drawn with. */
{
  const keys = readdirSync(new URL('../api/public/', import.meta.url)).filter((f) => f.endsWith('.js')).flatMap((f) =>
    [...read(f).matchAll(/legend: \[\['(--[a-z0-9-]+)', '[^']*'\], \['(--[a-z0-9-]+)'/g)].map((m) => `${f} ${m[1]} ${m[2]}`));
  /* Every page is read, so a new caller is held to the rule without being
     listed here. One is left: the driver page's two sets came out with its
     eight rebuilt tabs (2026-12-25). Before that, three of the five STEP 2 found (#finance's two sets of
     bars became statements with a total, #reconcile's came out of app.js, and
     #safety's driving-and-faults bars became two tables, all 2026-12-25) — a floor, so the check is known to be
     looking at something. Not an exact count: the page phase adds callers
     (#platforms' completion bars were the sixth), and each new one is held to
     the same rule rather than turning this red for existing. */
  check(`every hbars key over default bars names --mk-fill and --mk-neg (${keys.length})`,
    keys.length >= 1 && keys.every((k) => / --mk-fill --mk-neg$/.test(k)), keys.join(' · '));
}

/* ── 5 · donut: colour by name, distinct slots, and the `as` option ─────── */
console.log('\n5 · donut: by name, distinct slots, and ranked bars or a 100% bar on request');
const DN = async ([data, opts]) => {
  const c = await import('/charts.js');
  document.querySelector('#nhost')?.remove();
  const host = document.createElement('div'); host.id = 'nhost'; host.className = 'panel';
  host.style.cssText = 'width:900px;position:absolute;left:0;top:0';
  document.body.append(host);
  const clicked = [];
  const o = { ...opts };
  if (o.clickAll) { delete o.clickAll; o.onClick = (d) => clicked.push(d.label); }
  if (o.nullColor) { delete o.nullColor; o.colorFor = () => null; }
  const form = c.donut(host, data, o);
  const cs = (e) => getComputedStyle(e);
  const arcs = [...host.querySelectorAll('svg.donut path')].map((p) => ({ attr: p.getAttribute('fill'), fill: cs(p).fill }));
  const keys = [...host.querySelectorAll('.dnut-keys .dk')].map((k) => ({
    label: k.querySelector('.dk-l').textContent, sw: cs(k.querySelector('.sw')).backgroundColor }));
  const rows = [...host.querySelectorAll('.hbars .hb')].map((r) => ({ label: r.querySelector('.k').textContent,
    v: r.querySelector('.v').textContent, click: r.hasAttribute('data-click'),
    mark: !!r.querySelector('.hb-mk') && cs(r.querySelector('.hb-mk')).display !== 'none' }));
  for (const r of host.querySelectorAll('.hbars .hb[data-click]')) r.click();
  const segs = [...host.querySelectorAll('svg:not(.donut) rect[data-fade]')].length;
  return { arcs, keys, rows, clicked, segs, ring: !!host.querySelector('svg.donut'), form };
};
const chans = [{ label: 'FMS telematics', n: 611 }, { label: 'Uber', n: 487 }, { label: 'Bolt', n: 21 },
  { label: 'Hotel', n: 20 }, { label: 'Yango', n: 1 }];
const kinds = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'].map((label, i) => ({ label, n: 60 - i * 8 }));
const nineKinds = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((label, i) => ({ label, n: 90 - i * 9 }));
const D = {};
{
  const skin = 'arkiv';
  const { ctx, page } = await open(skin);
  D[skin] = {
    chans: await page.evaluate(DN, [chans, {}]),
    kinds: await page.evaluate(DN, [kinds, {}]),
    nine: await page.evaluate(DN, [nineKinds, {}]),
    unmapped: await page.evaluate(DN, [[{ label: 'Careem', n: 5 }, { label: 'Uber', n: 9 }], { nullColor: true }]),
    bars: await page.evaluate(DN, [[...chans, { label: 'Careem', n: 3 }], { as: 'bars', clickAll: true, max: 5 }]),
    bar100: await page.evaluate(DN, [kinds, { as: 'bar100' }]),
  };
  await ctx.close();
}
{
  /* The old skin's checks here (the five --s slots by position, the grey
     "Other" ring of nine, "the old skin never measures", its slot for an
     unmapped channel) are deleted, and the checks that held both skins keep
     their Arkiv half: the Classic screen was removed (2026-12-25). */
  const a = D.arkiv;
  const CH = ['fms', 'uber', 'bolt', 'hotel', 'yango'].map((k) => rgb(T.CHANNEL[k]));
  check('Arkiv: the same donut paints each channel in its identity, by NAME',
    JSON.stringify(a.chans.arcs.map((x) => x.fill)) === JSON.stringify(CH), JSON.stringify(a.chans.arcs.map((x) => x.fill)));
  const kf = a.kinds.arcs.map((x) => x.fill);
  check('Arkiv: six categories that are not channels are six DISTINCT neutral steps, not one ink',
    new Set(kf).size === 6 && kf.every((f) => [...T.SEQUENTIAL].map(rgb).includes(f)), JSON.stringify(kf));
  const lum = (f) => { const [r, g, b] = f.match(/\d+/g).map(Number); return T.oklch('#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')).L * 100; };
  const kl = kf.map(lum);
  check('Arkiv: …neighbours on the ring at least 20 apart in lightness, and the ring closes at least 10 apart',
    kl.every((l, i) => Math.abs(l - kl[(i + 1) % kl.length]) >= 10) && kl.slice(1).every((l, i) => Math.abs(l - kl[i]) >= 20),
    JSON.stringify(kl.map((x) => x.toFixed(0))));
  /* The reskin review's finding 2: under Arkiv, eight graphite slots on one
     axis repeat (slot 7 is slot 4) and slot 5 is 1.3 ΔE from the fold, so a
     nine-category ring would name nothing. It is drawn as labelled bars, the
     tail still folded into a grey "Other", and donut() says so. */
  check('Arkiv: nine categories, whose slots would repeat, are drawn as bars — and donut() returns "bars"',
    !a.nine.ring && a.nine.form === 'bars' && a.nine.rows.length === 8 && a.nine.rows[7].label === 'Other (2)',
    JSON.stringify({ form: a.nine.form, rows: a.nine.rows.map((r) => r.label) }));
  check('Arkiv: six distinct categories stay a ring, and so do the channels and the unmapped pair',
    a.kinds.form === 'ring' && a.chans.form === 'ring' && a.unmapped.form === 'ring',
    JSON.stringify([a.kinds.form, a.chans.form, a.unmapped.form]));
  check('Arkiv: a channel the caller could not map is unidentified grey',
    a.unmapped.arcs.find((x, i) => a.unmapped.keys[i].label === 'Careem').fill === rgb(T.NEUTRAL.grey),
    JSON.stringify(a.unmapped.arcs));
  check('every key swatch is the colour of its arc',
    [a.chans, a.kinds, a.nine].every((d) => d.keys.every((k, i) => k.sw === d.arcs[i].fill)));
  const b = a.bars;
  check('as:"bars" draws ranked bars and no ring', !b.ring && b.rows.length === 6
    && b.rows.map((r) => r.label).join() === 'FMS telematics,Uber,Bolt,Hotel,Careem,Other (1)', JSON.stringify(b.rows));
  check('as:"bars" prints the count AND the share on every row', b.rows.every((r) => /^[\d,]+ (\d+(\.\d)?%|<0\.1%)$/.test(r.v))
    && b.rows[0]?.v === '611 53%' && b.rows[5]?.v === '1 0.1%', JSON.stringify(b.rows.map((r) => r.v)));
  check('as:"bars" keeps the clicks, and the fold never navigates',
    JSON.stringify(b.clicked) === JSON.stringify(['FMS telematics', 'Uber', 'Bolt', 'Hotel', 'Careem']) && b.rows[5] && !b.rows[5].click,
    JSON.stringify(b.clicked));
  check('Arkiv: …a channel row carries its marker, a row that is not a channel has none',
    b.rows.length === 6 && b.rows.slice(0, 4).every((r) => r.mark) && !b.rows[4].mark && !b.rows[5].mark,
    JSON.stringify(b.rows.map((r) => r.mark)));
  check('as:"bar100" draws one 100% bar with its key, and no ring', !a.bar100.ring && a.bar100.segs === 6,
    JSON.stringify(a.bar100.segs));
}

/* ── 5b · the ring in the dark, and the live map's stale pin ───────────────
   The reskin review's finding 2. The ring threshold is measured, not chosen
   (charts.js RING_MIN_DE): in dark, adjacent graphite steps are 9.9-10.2 ΔE
   apart, so a threshold of 10 would have drawn the same six categories as a
   ring on white and as bars on black. And on the live map "moving, no seat
   reading" (--b300) and "stale" (--grey) are the same lightness under the
   skin, so a stale fix there is a hollow ring, not a fainter fill. */
console.log('\n5b · the ring holds in the dark; a stale pin is hollow under the skin');
{
  const { ctx, page } = await open('arkiv', { scheme: 'dark' });
  const k = await page.evaluate(DN, [kinds, {}]);
  const n = await page.evaluate(DN, [nineKinds, {}]);
  check('Arkiv dark: six distinct categories are still a ring', k.form === 'ring' && k.arcs.length === 6,
    JSON.stringify({ form: k.form, arcs: k.arcs.length }));
  check('Arkiv dark: …and nine, whose slots repeat, are still bars', n.form === 'bars' && !n.ring, n.form);
  await ctx.close();
}
const PINS = async () => {
  const m = await import('/map.js');
  document.querySelector('#mhost')?.remove();
  const host = document.createElement('div'); host.id = 'mhost';
  host.style.cssText = 'width:400px;height:300px;position:absolute;left:0;top:0';
  document.body.append(host);
  const map = await m.makeMap(host);
  const { carsOf } = await import('/live_model.js');
  const car = (plate, lat, lng, age, speed) => ({ plate, position: { source: 'fms', lat, lng, at: null, age_min: age }, platform_status: null,
    tracker: { source: 'fms', status: 'x', at: null, age_min: age, checked_min: 1, lock: true, speed, seat_occupied: null } });
  m.renderLive(map, carsOf([car('SYN1', 25.2, 55.3, 900, 0), car('SYN2', 25.25, 55.35, 4, 30)]));
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim().toLowerCase();
  const p = [...host.querySelectorAll('path.leaflet-interactive')].map((x) => ({
    stroke: String(x.getAttribute('stroke')).toLowerCase(), fillOpacity: x.getAttribute('fill-opacity'),
    fill: String(x.getAttribute('fill')).toLowerCase(), width: x.getAttribute('stroke-width') }));
  return { p, grey: css('--grey'), ring: css('--pin-ring'), b300: css('--b300'), outline: css('--abs-outline'),
    fms: css('--c-fms-engaged'), ink: css('--ink') };
};
/* "old skin: a stale pin keeps its faded fill and its white ring" —
   deleted: the Classic screen was removed (2026-12-25). */
{
  const { ctx, page } = await open('arkiv');
  const r = await page.evaluate(PINS);
  const [stale, moving] = r.p;
  /* A stale pin is the ABSENCE outline, hollow. A moving one is a thick ring in
     its feed's own color over the paper (2026-12-25, S7B: the states were three
     steps of one hue, which half the readers could not tell apart). */
  check('Arkiv: a stale pin is a hollow ring in the absence outline',
    stale && stale.fillOpacity === '0' && stale.stroke === r.outline, JSON.stringify(r));
  check('Arkiv: …while a moving one is a ring in its feed\'s color, filled with the paper', moving && moving.fillOpacity === '1'
    && moving.stroke === r.fms && moving.fill === r.ring && moving.width === '3', JSON.stringify([moving, r.fms, r.ring]));
  await ctx.close();
}
{
  /* The legend is drawn by the function that draws the pins, so the two cannot part. */
  const mapSrc = readFileSync(new URL('../api/public/map.js', import.meta.url), 'utf8');
  check('the map\'s legend draws each swatch with the pin\'s own rule', /const dot = \(state\) => \{ const m = markOf\(\{ state, source: one \}\)/.test(mapSrc) && /circleMarker\(at, \{ \.\.\.markOf\(c\)/.test(mapSrc));
}

/* ── 6 · heatmap ───────────────────────────────────────────────────────── */
console.log('\n6 · heatmap: graphite, the outline for no reading, a strip for a key');
const HM = async ([rows]) => {
  const c = await import('/charts.js');
  document.querySelector('#mhost')?.remove();
  const host = document.createElement('div'); host.id = 'mhost'; host.className = 'panel';
  host.style.cssText = 'width:1000px;position:absolute;left:0;top:0';
  document.body.append(host);
  c.heatmap(host, rows, { unit: 'trips' });
  const cs = (e) => getComputedStyle(e);
  const cells = [...host.querySelectorAll('svg rect')].map((r) => ({ fill: r.getAttribute('fill'), stroke: r.getAttribute('stroke'),
    paint: cs(r).fill }));
  const key = host.querySelector('.legend');
  return { vb: host.querySelector('svg').getAttribute('viewBox'), cells, keyClass: key.className,
    steps: [...key.querySelectorAll('.hm-step')].map((e) => cs(e).backgroundColor),
    ends: [...key.querySelectorAll('.hm-end')].map((e) => e.textContent),
    swatches: key.querySelectorAll('.sw').length, text: key.textContent };
};
/* Monday at 08:00 is the busiest hour; Tuesday runs a gradient; Wednesday
   at 03:00 was measured at nought; nothing else was recorded at all. */
const hmRows = [{ dow: 1, h: 8, trips: 60 }, ...[0, 1, 2, 3, 4, 5].map((k) => ({ dow: 2, h: 10 + k, trips: 1 + k * 10 })),
  { dow: 3, h: 3, trips: 0 }];
const at = (d, h) => d * 24 + h;
const H6 = {};
for (const [skin, scheme] of [['arkiv', 'light'], ['arkiv', 'dark']]) {
  const { ctx, page } = await open(skin, { scheme });
  H6[`${skin}-${scheme}`] = await page.evaluate(HM, [hmRows]);
  await ctx.close();
}
{
  /* "old skin: the blue ramp, a zero and an unrecorded hour drawn alike…" —
     deleted: the Classic screen was removed (2026-12-25). */
  const a = H6['arkiv-light'], k = H6['arkiv-dark'];
  check('Arkiv: drawn at the host’s width', a.vb === '0 0 1000 208', a.vb);
  const tue = [0, 1, 2, 3, 4, 5].map((q) => a.cells[at(2, 10 + q)].fill);
  check('Arkiv: graphite, --seq-0 … --seq-5 as sequentialIndex picks, the busiest hour the darkest step',
    a.cells[at(1, 8)].fill === 'var(--seq-5)'
    && JSON.stringify(tue) === JSON.stringify([1, 11, 21, 31, 41, 51].map((v) => `var(--seq-${T.sequentialIndex(v / 60)})`)),
    JSON.stringify([a.cells[at(1, 8)].fill, tue]));
  check('Arkiv: an hour with NO READING is the absence outline, never step 0 and never a fill',
    a.cells[at(0, 0)].fill === 'none' && a.cells[at(0, 0)].stroke === 'var(--abs-outline)', JSON.stringify(a.cells[at(0, 0)]));
  check('Arkiv: an hour measured at nought is a third thing: an empty paper-2 cell',
    a.cells[at(3, 3)].fill === 'var(--paper-2)' && a.cells[at(3, 3)].stroke === 'var(--hair)', JSON.stringify(a.cells[at(3, 3)]));
  check('Arkiv: the key is one strip of the six steps, labelled 0 and 60 at its ends',
    /hm-key/.test(a.keyClass) && a.steps.length === 6
    && JSON.stringify(a.steps) === JSON.stringify(T.SEQUENTIAL.map(rgb)) && a.ends.join() === '0,60', JSON.stringify(a));
  check('Arkiv: …and names the outline and the empty cell in words, because both are on this grid',
    /nothing recorded/.test(a.text) && /none, measured/.test(a.text), a.text);
  check('Arkiv dark: the same steps from the dark graphite ramp',
    JSON.stringify(k.steps) === JSON.stringify(T.SEQUENTIAL_DARK.map(rgb)), JSON.stringify(k.steps));
}
{
  /* The key names what an absent cell MEANS for the measure, where the
     caller says (a rate with no hours under it). */
  const { ctx, page } = await open('arkiv');
  const g = await page.evaluate(async () => {
    const c = await import('/charts.js');
    const host = document.createElement('div'); host.style.width = '900px'; document.body.append(host);
    c.heatmap(host, [{ dow: 1, h: 8, trips: 2.5 }, { dow: 1, h: 9, trips: null }],
      { unit: 'jobs per online hour', gapLabel: 'nobody was online in this hour, so there is no rate' });
    return host.querySelector('.legend').textContent;
  });
  check('a caller’s own reason for an absent cell is the one the key prints',
    /nobody was online in this hour, so there is no rate/.test(g) && !/nothing recorded/.test(g), g);
  await ctx.close();
  /* The callers that handed an absent cell in as a nought, and the captions
     that named a shade that is only darker on a light page. */
  const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, ' ');
  check('no heatmap caller turns an unmeasured cell into 0 (capacity ?? 0, optimise Number(null))',
    !/drivers_needed \?\? 0/.test(code('capacity.js')) && !/trips: Number\(c\.jobs_per_online_h\)/.test(code('optimise.js')));
  const dark = ['app.js', 'capacity.js', 'optimise.js'].filter((f) => /Darker (=|means|is)/.test(code(f)));
  check('no heatmap caption says "darker" — in dark mode the busiest cell is the lightest', dark.length === 0, dark.join(' '));
}

/* ── 7 · scatter ───────────────────────────────────────────────────────── */
console.log('\n7 · scatter: solid markers in a 2px ring, a solid reference line');
const SC = async ([w]) => {
  const c = await import('/charts.js');
  document.querySelector('#shost')?.remove();
  const host = document.createElement('div'); host.id = 'shost'; host.className = 'panel';
  host.style.cssText = `width:${w}px;position:absolute;left:0;top:0`;
  document.body.append(host);
  c.scatter(host, Array.from({ length: 12 }, (_, i) => ({ p: `P${i}`, km: 100 + i * 37, money: 900 + (i % 5) * 410 })),
    { x: 'km', y: 'money', label: 'p', xLabel: 'km', yLabel: 'money in (AED)', refLine: { slope: 2.1 },
      yFmt: (v) => `AED ${Number(v).toLocaleString('en-GB')}` });
  const svg = host.querySelector('svg'), cs = (e) => getComputedStyle(e);
  const dots = [...svg.querySelectorAll('circle')].map((d) => ({ op: cs(d).fillOpacity, sw: cs(d).strokeWidth, r: +d.getAttribute('r') }));
  const ref = svg.querySelector('.sc-ref');
  /* Client rects, not getBBox: a bbox is taken before the rotate() that
     stands the y label up, so it would measure the label lying down. */
  const sb = svg.getBoundingClientRect();
  const out = [...svg.querySelectorAll('text')].map((t) => t.getBoundingClientRect())
    .filter((b) => b.left < sb.left - 0.5 || b.right > sb.right + 0.5).map((b) => [b.left - sb.left, b.right - sb.right]);
  return { vb: svg.getAttribute('viewBox'), dots, ref: ref && cs(ref).strokeDasharray, inside: out.length === 0, out };
};
/* A reference line steeper than the box. It was drawn to the right edge with
   its height clamped to the top — a different slope (#unit/assets drew AED
   3.09 a km at 2.50). Measured in the chart's own coordinates: the line's
   end must sit on the slope it was given, whichever edge it leaves by. */
const STEEP = async ([w]) => {
  const c = await import('/charts.js');
  document.querySelector('#rhost')?.remove();
  const host = document.createElement('div'); host.id = 'rhost'; host.className = 'panel';
  host.style.cssText = `width:${w}px;position:absolute;left:0;top:0`;
  document.body.append(host);
  const pts = [{ p: 'A', km: 8000, money: 4000 }, { p: 'B', km: 1000, money: 20000 }];
  c.scatter(host, pts, { x: 'km', y: 'money', label: 'p', xLabel: 'km', yLabel: 'AED', refLine: { slope: 5 } });
  const svg = host.querySelector('svg');
  const ref = svg.querySelector('.sc-ref');
  const dot = (p) => [...svg.querySelectorAll('circle')].map((d) => [+d.getAttribute('cx'), +d.getAttribute('cy')])[p];
  /* Two dots fix both axes' scales: A = (8000, 4000), B = (1000, 20000). */
  const [ax, ay] = dot(0), [bx, by] = dot(1);
  const pxPerKm = (ax - bx) / 7000, pxPerAed = (ay - by) / 16000;
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((k) => +ref.getAttribute(k));
  const slope = ((y1 - y2) / pxPerAed) / ((x2 - x1) / pxPerKm); // screen y runs down
  return { slope: Math.round(slope * 100) / 100, topY: Math.min(...[...svg.querySelectorAll('.gl')].map((g) => +g.getAttribute('y1'))), y2 };
};
{
  const skin = 'arkiv';
  const { ctx, page } = await open(skin);
  const st = await page.evaluate(STEEP, [860]);
  check(`${skin}: a reference line steeper than the box keeps its slope and ends on the top edge`,
    st.slope === 5 && Math.abs(st.y2 - st.topY) < 0.5, JSON.stringify(st));
  await ctx.close();
}
/* "old skin: the 720 × 280 box, 60% dots in a 1.5px ring, a dashed
   reference line" — deleted: the Classic screen was removed (2026-12-25). */
{
  const { ctx, page } = await open('arkiv');
  const r = await page.evaluate(SC, [860]);
  check('Arkiv: drawn at the host’s width', r.vb.startsWith('0 0 860 '), r.vb);
  check('Arkiv: every marker solid, r ≥ 4, inside a 2px surface ring',
    r.dots.length === 12 && r.dots.every((d) => d.op === '1' && d.sw === '2px' && d.r >= 4), JSON.stringify(r.dots[0]));
  check('Arkiv: the reference line is solid', r.ref === 'none', r.ref);
  check('Arkiv: every label, the rotated y label included, inside the drawing', r.inside, JSON.stringify(r.out));
  await ctx.close();
}
/* #unit/assets told the reader to look "well below that line" over a scatter
   that has never been given one. */
check('#unit/assets names no line its scatter does not draw',
  !/below that line/.test(read('economics.js').replace(/\/\*[\s\S]*?\*\//g, ' '))
  || /refLine/.test(read('economics.js').replace(/\/\*[\s\S]*?\*\//g, ' ')));

/* ── 8 · stackedBar ────────────────────────────────────────────────────── */
console.log('\n8 · stackedBar: 2px gaps, the data end, colour by name, a label that reads');
const SB = async ([data, w]) => {
  const c = await import('/charts.js');
  document.querySelector('#bhost')?.remove();
  const host = document.createElement('div'); host.id = 'bhost'; host.className = 'panel';
  host.style.cssText = `width:${w}px;position:absolute;left:0;top:0`;
  document.body.append(host);
  c.stackedBar(host, data);
  const svg = host.querySelector('svg'), cs = (e) => getComputedStyle(e);
  const segs = [...svg.querySelectorAll('g > rect')].map((r) => ({ x: +r.getAttribute('x'), w: +r.getAttribute('width'),
    fill: cs(r).fill, stroke: r.getAttribute('stroke') }));
  const labels = [...svg.querySelectorAll('g > text')].map((t) => ({ x: +t.getAttribute('x'), fill: cs(t).fill, size: cs(t).fontSize }));
  const clip = svg.querySelector('clipPath > *');
  return { vb: svg.getAttribute('viewBox'), segs, labels, clip: { tag: clip.tagName, d: clip.getAttribute('d'), rx: clip.getAttribute('rx') },
    keys: [...host.querySelectorAll('.legend .sw')].map((e) => cs(e).backgroundColor) };
};
const toHex = (c) => '#' + c.match(/\d+/g).slice(0, 3).map((x) => (+x).toString(16).padStart(2, '0')).join('');
const outcome = [{ label: 'Completed', n: 700 }, { label: 'Did not complete', n: 220 }, { label: 'Other / not reported', n: 80 }];
const byChan = [{ label: 'Uber', n: 800 }, { label: 'Bolt', n: 150 }, { label: 'Hotel', n: 50 }];
const SBR = {};
for (const [skin, scheme] of [['arkiv', 'light'], ['arkiv', 'dark']]) {
  const { ctx, page } = await open(skin, { scheme });
  SBR[`${skin}-${scheme}`] = { out: await page.evaluate(SB, [outcome, 640]), ch: await page.evaluate(SB, [byChan, 640]) };
  await ctx.close();
}
{
  /* "old skin: the 400 × 30 box, hairline strokes, the rx-5 clip…" —
     deleted, and the key-swatch check below keeps its Arkiv half: the
     Classic screen was removed (2026-12-25). */
  const a = SBR['arkiv-light'], d = SBR['arkiv-dark'];
  check('Arkiv: drawn 24px tall at the host’s width', a.out.vb === '0 0 640 24', a.out.vb);
  const gapsA = a.out.segs.slice(1).map((x, i) => +(x.x - (a.out.segs[i].x + a.out.segs[i].w)).toFixed(3));
  check('Arkiv: a 2px surface gap between segments, and no stroke around any',
    gapsA.every((g) => g === 2) && a.out.segs.every((x) => !x.stroke), JSON.stringify(gapsA));
  check('Arkiv: …the segments still add up to the whole width',
    Math.abs(a.out.segs.reduce((t, x) => t + x.w, 0) + 2 * (a.out.segs.length - 1) - 640) < 0.01);
  check('Arkiv: square at the baseline, 4px round at the data end',
    a.out.clip.tag === 'path' && /^M0 0 H636 Q640 0 640 4 V20 Q640 24 636 24 H0 Z$/.test(a.out.clip.d), a.out.clip.d);
  check('Arkiv: three outcomes are three distinct slots; three channels are their identities',
    new Set(a.out.segs.map((x) => x.fill)).size === 3
    && JSON.stringify(a.ch.segs.map((x) => x.fill)) === JSON.stringify(['uber', 'bolt', 'hotel'].map((k) => rgb(T.CHANNEL[k]))),
    JSON.stringify([a.out.segs.map((x) => x.fill), a.ch.segs.map((x) => x.fill)]));
  for (const [nm, r] of [['light', a], ['dark', d]]) {
    const pairs = [r.out, r.ch].flatMap((x) => x.labels.map((l) => {
      const seg = x.segs.find((sg) => l.x >= sg.x && l.x <= sg.x + sg.w);
      return T.contrast(toHex(l.fill), toHex(seg.fill));
    }));
    check(`Arkiv ${nm}: every share printed on a segment reads at 4.5:1 or more, at --t4`,
      pairs.length >= 4 && pairs.every((q) => q >= 4.5) && [r.out, r.ch].every((x) => x.labels.every((l) => l.size !== '14px')),
      JSON.stringify(pairs.map((q) => q.toFixed(2))));
  }
  check('light and dark: every key swatch is the colour of its segment',
    [a, d].every((r) => [r.out, r.ch].every((x) => x.keys.every((k, i) => k === x.segs[i].fill))));
}

/* The shift track's online layer (#driver/activity): app.css paints the bar
   with a literal rgba() blue where color-mix() is unsupported, and gives its
   key swatch no colour at all. Under the skin both are one graphite step. */
{
  const ark = read('arkiv.css').replace(/\/\*[\s\S]*?\*\//g, ' ');
  check('Arkiv paints the shift track’s online layer and its key with one token',
    /:root\[data-skin="arkiv"\] \.sh-track>i\.o,:root\[data-skin="arkiv"\] \.lgnd \.sw\.o\{background:var\(--seq-1\)\}/.test(ark));
}

/* #forecast itself: the caption names the treatment the chart draws. */
console.log('\n1b · #forecast says what it draws');
/* "old skin: nothing is hatched, and the caption no longer says it is" —
   deleted: the Classic screen was removed (2026-12-25). */
{
  const skin = 'arkiv';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${skin} #forecast: ${String(e.message).slice(0, 160)}`));
  await page.goto(`${base}/?ui=desktop#forecast`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#view [data-panel="fc-months"] table', { timeout: 30000 });
  const got = await page.evaluate(() => {
    const p = [...document.querySelectorAll('#view .panel')]
      .find((x) => /observed and forecast/.test(x.querySelector('h3')?.textContent || ''));
    if (!p) return null;
    const bars = [...p.querySelectorAll('svg > rect[data-rise], svg > path[data-rise]')];
    return { cap: p.querySelector('.cap')?.textContent || '',
      hatched: bars.filter((b) => /^url\(#/.test(b.getAttribute('fill') || '')).length, bars: bars.length,
      swProj: p.querySelectorAll('.legend .sw-proj').length };
  });
  check(`${skin}: the observed-and-forecast panel is on the page`, !!got);
  check('Arkiv: the forecast bars are hatched, and the caption says so',
    !!got && got.hatched > 0 && got.hatched < got.bars && /^Hatched bars are forecast: /.test(got.cap),
    got ? `${got.hatched} of ${got.bars} · ${got.cap}` : 'no panel');
  /* One, since 2026-12-25: the nine months past the forecast are no longer
     drawn, so their swatch went with them. */
  check(`${skin}: the key marks the projected series`, got?.swProj === 1, String(got?.swProj));
  await ctx.close();
}

/* The page captions that name gapBars' treatments, rendered on the mock. */
console.log('\n2b · the pages say what gapBars draws');
const capOf = async (page, route, re) => {
  await page.goto(`${base}/?ui=desktop&${route}`, { waitUntil: 'networkidle' });
  await page.waitForFunction((src) => [...document.querySelectorAll('#view .panel h3')]
    .some((h) => new RegExp(src, 'i').test(h.textContent)), re.source, { timeout: 30000 }).catch(() => {});
  return page.evaluate((src) => {
    const p = [...document.querySelectorAll('#view .panel')].find((x) => new RegExp(src, 'i').test(x.querySelector('h3')?.textContent || ''));
    return p ? p.querySelector('.cap')?.textContent || '' : null;
  }, re.source);
};
/* The old skin's three ("…is hatched", under "Trips per day") are deleted:
   the Classic screen was removed (2026-12-25). */
{
  const skin = 'arkiv';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${skin} pages: ${String(e.message).slice(0, 160)}`));
  const word = 'outlined';
  /* The Overview says it in the chart's own legend since 2026-12-25, and only
     when a day in the window has nothing collected: the mark is in the picture
     or it is not in the key. */
  const ovSrc = readFileSync(new URL('../api/public/overview.js', import.meta.url), 'utf8');
  check(`${skin}: #overview's legend names a day nobody collected, when there is one`,
    /daily\.some\(\(d\) => d\.uncollected\) \? \['lg-now', `Nothing was collected \$\{inPer\}: not zero`\] : null/.test(ovSrc));
  /* #demand's own chart prints the words under itself (gapBars), so the page no
     longer says them a second time in the panel's caption. */
  await page.goto('about:blank');
  await page.goto(`${base}/?ui=desktop#demand`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => /days: nothing was collected/.test(document.querySelector('[data-panel="demand-daily"]')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  const dm = await page.evaluate(() => document.querySelector('[data-panel="demand-daily"]')?.textContent.replace(/\s+/g, ' ') || '');
  check(`${skin}: #demand says the same`, /nothing was collected — drawn as an empty outline, not as zero/.test(dm), dm.slice(0, 300));
  /* #causes draws the same component, so the chart itself names both marks. The
     practice record has no hole in it, so one of its months is made one here. */
  await page.goto('about:blank');
  await page.route('**/api/trend/monthly*', async (route) => {
    const r = await route.fetch(), t = await r.json();
    Object.assign(t.months[4], { no_data: true, trips: 0, drivers: null, drivers_known: false, booking_platforms: [] });
    await route.fulfill({ response: r, json: t });
  });
  await page.goto(`${base}/?ui=desktop#causes`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => /no booking is held for this month/.test(document.querySelector('[data-panel="causes-trend"]')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  const cz = await page.evaluate(() => document.querySelector('[data-panel="causes-trend"]')?.textContent.replace(/\s+/g, ' ') || '');
  check(`${skin}: #causes names its outline and its hatch, the marks it draws`,
    /no booking is held for this month — drawn as an empty outline, not as zero/.test(cz) && /Hatched: only part of the month is held\./.test(cz), cz.slice(0, 400));
  await ctx.close();
}

check('no page error', errors.length === 0, errors.join(' | '));
await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
