/* The redesigned phone PWA, under the Arkiv skin.
   ─────────────────────────────────────────────────────────────────────────
   The operator's ruling of 2026-09-24: "Phone will have a redesigned pwa
   app" — with the standing instruction that every figure, every screen's
   purpose and every operational flow the phone has today survives
   (docs/UI-REDESIGN-PLAN.md, "Phone PWA — redesign"). The old skin's half
   was test/phone_classic.test.mjs, which held the old screens byte-identical;
   it was deleted when the Classic screen was removed (2026-12-25), and with
   it every check here that opened the old phone to compare against. This
   file holds the new screens, section by section as each landed:

     0. WHICH PHONE IS A TOKEN — --pg-phone, 0 in app.css and 1 in
        m/arkiv-m.css — and no module reads the skin attribute.
     1. THE SHEET — m/arkiv-m.css: scoped, hex-free, on the scale, every
        var() it asks for declared; written by the parser for a phone under
        the skin and for nobody else; precached by the service worker.
     2. THE SHELL — the wordmark or the back arrow, the control bar naming
        the window, channel and fleet (and saying which do not apply, in the
        desktop's words), the sheet, the footer with the principle, 44px
        targets, 360px, dark mode, and the browser chrome's colour.
     3. THE COMPONENTS — a card is a ruled, numbered section; the statement
        band; tiles with the hero, the highlight, ink figures, the reason in
        the value slot; the dot (ruling 1) on tiles, statements and rows;
        44px controls with an ink fill for the chosen one; ink share bars.
     9. EVERY SCREEN — nothing sideways at 390 or 360; every control at
        least 44px; no section head drawn through; no miss, no error.

   Static checks run on the source; the browser checks use the hermetic
   harness (test/phone_harness.mjs): the recorded API answers and a frozen
   clock, so a figure on screen can be compared with the answer it came from. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PUB, launch, phonePage, loadFixture, CLAIMS } from './phone_harness.mjs';

let pass = 0, fail = 0;
const j = JSON.stringify;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const read = (f) => readFileSync(join(PUB, f), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');

console.log('\n0 · which phone is a token');
const app = strip(read('app.css'));
/* The FIRST :root block is the old skin's light root; the theme blocks and
   the generated Arkiv block come later and must not move it. */
const firstRoot = app.slice(app.indexOf(':root{'), app.indexOf('}', app.indexOf(':root{')));
check('app.css declares --pg-phone:0 in the old skin’s :root', /--pg-phone:0;/.test(firstRoot));
check('…and nothing else in app.css declares it (no theme block moves it)',
  (app.match(/--pg-phone\s*:/g) || []).length === 1, String((app.match(/--pg-phone\s*:/g) || []).length));
const PREFIX = ':root[data-skin="arkiv"][data-ui="phone"]';
const mk = strip(read('m/arkiv-m.css'));
check('m/arkiv-m.css declares --pg-phone:1, under the skin, on the phone',
  new RegExp(`${PREFIX.replace(/[[\]()"]/g, '\\$&')}\\{[^}]*--pg-phone:1`).test(mk));
check('arkiv.css does not declare it (the 1 travels with the phone’s own rules)',
  !/--pg-phone/.test(strip(read('arkiv.css'))));
/* Code, not prose — the comments explain the attribute. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const mjs = ['m/app.js', 'm/ui.js', 'm/screens.js'].map((f) => [f, code(read(f))]);
check('no phone module reads the skin attribute',
  mjs.every(([, s]) => !/dataset\.skin|data-skin|fleet\.skin/.test(s)),
  mjs.filter(([, s]) => /dataset\.skin|data-skin|fleet\.skin/.test(s)).map(([f]) => f).join(' '));
/* phoneContract() chose between two phones. The Classic one was removed on
   2026-12-25, so there is nothing to choose and nothing may ask. */
check('no phone module chooses between two phones any more', mjs.every(([, s]) => !/phoneContract\(/.test(s)));

console.log('\n1 · the sheet: scoped, hex-free, on the scale, and loaded for the phone under the skin only');
{
  const hexes = mk.match(/#[0-9a-f]{3,8}\b/gi) || [];
  check('no hex', hexes.length === 0, hexes.join(' '));
  check('no rgb()/rgba()/hsl() literal', !/\b(?:rgba?|hsla?)\(/i.test(mk));
  const NAMED = /(?<![-\w"'])(?:white|black|red|green|blue|yellow|orange|purple|pink|gr[ae]y|silver|navy|teal|maroon|olive|lime|aqua|fuchsia)(?![-\w"'])/i;
  const decls = [...mk.matchAll(/\{([^{}]*)\}/g)].flatMap((m) => m[1].split(';')).map((d) => d.trim()).filter(Boolean);
  const named = decls.filter((d) => NAMED.test(d.split(':').slice(1).join(':')));
  check('no named colour', named.length === 0, named.join(' | '));
  const selectors = [];
  const body = mk.replace(/@media[^{]*\{/g, '').replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  for (const m of body.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    /* At the commas between selectors, not the ones inside :is(…). */
    let depth = 0, one = '';
    for (const ch of `${m[1]},`) {
      if (ch === '(') depth++; else if (ch === ')') depth--;
      if (ch === ',' && !depth) { if (one.trim()) selectors.push(one.trim()); one = ''; } else one += ch;
    }
  }
  /* :where(…) is the same scope at no weight, as in arkiv_skin.test.mjs. */
  const unscoped = selectors.filter((s) => !s.startsWith(PREFIX) && !s.startsWith(`:where(${PREFIX}) `));
  check(`every selector is scoped to ${PREFIX} (${selectors.length})`, selectors.length > 0 && unscoped.length === 0,
    unscoped.slice(0, 6).join(' | '));
  check('no @import', !/@import/i.test(mk));
  const sizes = decls.filter((d) => /^font-size\s*:/.test(d));
  check('every font-size is a step of app.css’s scale', sizes.every((d) => /^font-size\s*:\s*var\(--[td]\d\)$/.test(d)),
    sizes.filter((d) => !/var\(--[td]\d\)/.test(d)).join(' | '));
  /* A var() nobody declares renders the initial value with no error — the
     money form's --card/--line lesson (FIX-STATUS T5). */
  const all = [read('app.css'), read('arkiv.css'), read('m/m.css'), read('m/arkiv-m.css')].map(strip).join('\n');
  const declared = new Set([...all.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  ['--hl-wash', '--hl-rule'].forEach((n) => declared.add(n));      // ui.js highlight() sets these inline
  const asked = [...new Set([...mk.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1]))];
  const undeclared = asked.filter((n) => !declared.has(n));
  check('every var() it asks for is declared somewhere', undeclared.length === 0, undeclared.join(' '));
}
{
  const html = read('index.html');
  const appAt = html.indexOf('href="/app.css"');
  const arkAt = html.indexOf('/arkiv.css');
  const mAt = html.indexOf('/m/arkiv-m.css');
  check('index.html writes /m/arkiv-m.css after app.css and arkiv.css', appAt > 0 && arkAt > appAt && mAt > arkAt);
  check('…by document.write, so the parser inserts it',
    /document\.write\('<link rel="stylesheet" href="\/m\/arkiv-m\.css">'\)/.test(html));
  check('…only under the skin AND on the phone build',
    /if \(document\.documentElement\.dataset\.skin === 'arkiv' && document\.documentElement\.dataset\.ui === 'phone'\)\s*\n\s*document\.write\('<link rel="stylesheet" href="\/m\/arkiv-m\.css">'\)/.test(html));
  check('no static <link> loads it for everybody',
    !/<link[^>]+arkiv-m\.css/.test(html.replace(/document\.write\([^)]*\)/g, '')));
  const sw = read('sw.js');
  const shell = sw.slice(sw.indexOf('const SHELL_FILES'), sw.indexOf('self.addEventListener')).replace(/\/\*[\s\S]*?\*\//g, ' ');
  check('the service worker precaches /m/arkiv-m.css', /'\/m\/arkiv-m\.css'/.test(shell));
  /* A COLD OFFLINE OPEN needs every module the phone imports, not only the
     three it names: the redesign added ../shell.js (m/app.js) and
     ../tokens.js (m/ui.js) to the phone's graph, and a module the worker
     did not precache is a blank app on the first launch without a network.
     Walked from m/app.js through every static import, as the browser would. */
  const listed = new Set([...shell.matchAll(/'([^']+)'/g)].map((x) => x[1]));
  const graph = new Set();
  const walk = [ '/m/app.js' ];
  while (walk.length) {
    const f = walk.pop();
    if (graph.has(f)) continue;
    graph.add(f);
    const src = read(f.slice(1)).replace(/\/\*[\s\S]*?\*\//g, ' ');
    for (const im of src.matchAll(/^\s*import\s[^;]*?from\s+'([^']+)'/gm)) {
      walk.push(new URL(im[1], `http://x${f}`).pathname);
    }
  }
  const unlisted = [...graph].filter((f) => !listed.has(f));
  check(`…and every module in the phone’s static import graph (${graph.size}), so a cold offline open has them all`,
    graph.size > 10 && graph.has('/shell.js') && graph.has('/tokens.js') && !unlisted.length, unlisted.join(' '));
}

/* ══ the browser half ═════════════════════════════════════════════════════ */
const fixture = loadFixture();
check('the recorded API answers are on disk', !!fixture);
const browser = await launch();

console.log('\n1 · the sheet, in a browser');
{
  const asked = (p) => p.page.evaluate(() => performance.getEntriesByType('resource')
    .filter((e) => /arkiv-m\.css$/.test(e.name)).map((e) => e.renderBlockingStatus));
  const probe = (p) => p.page.evaluate(async () => ({
    links: [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => l.getAttribute('href')),
    sheets: [...document.styleSheets].map((s) => new URL(s.href || location.href).pathname),
    token: getComputedStyle(document.documentElement).getPropertyValue('--pg-phone').trim(),
  }));
  const on = await phonePage(browser, { skin: 'arkiv', fixture });
  await on.open('today');
  await on.page.waitForLoadState('load');
  const a = await probe(on);
  check('a phone under the skin gets /m/arkiv-m.css as its LAST stylesheet',
    a.links[a.links.length - 1] === '/m/arkiv-m.css' && a.links.indexOf('/arkiv.css') >= 0, a.links.join(' '));
  check('…applied after arkiv.css', a.sheets.indexOf('/m/arkiv-m.css') > a.sheets.indexOf('/arkiv.css')
    && a.sheets.indexOf('/arkiv.css') > a.sheets.indexOf('/app.css'), a.sheets.join(' '));
  check('--pg-phone reads 1', a.token === '1', a.token);
  await on.close();
  /* Render-blocking, measured by holding the sheet back: a parser-inserted
     sheet holds the first paint until it lands, and one a script appended
     would not (arkiv.css was measured the same way, FIX-STATUS K1). Resource
     timing cannot say it here — the harness answers from the router, and a
     routed response leaves no resource entry. */
  const slow = await phonePage(browser, { skin: 'arkiv', fixture, frozen: false, hold: { '/m/arkiv-m.css': 1500 } });
  await slow.open('today');
  const paint = await slow.page.evaluate(() => {
    const fcp = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint');
    const nav = performance.getEntriesByType('navigation')[0];
    return { fcp: fcp ? fcp.startTime : null, start: nav ? nav.startTime : 0 };
  });
  check('with the sheet held back 1.5s, nothing paints before it lands',
    paint.fcp != null && paint.fcp - paint.start >= 1400, JSON.stringify(paint));
  await slow.close();

  const desk = await phonePage(browser, { skin: 'arkiv', fixture, width: 1440, height: 900 });
  await desk.open('overview', { ui: 'desktop' });
  await desk.page.waitForLoadState('load');
  const d = await probe(desk);
  check('a DESKTOP reader under the skin never requests it', !d.links.includes('/m/arkiv-m.css')
    && (await asked(desk)).length === 0, d.links.join(' '));
  check('…and reads --pg-phone as 0', d.token === '0', d.token);
  await desk.close();
  /* The Classic screen was removed (2026-12-25): "a phone on the old skin
     never requests it" went with it — index.html stamps data-skin="arkiv" on
     every phone, so there is no such phone left to ask. */
}

console.log('\n2 · the shell: wordmark or back, the control bar, the sheet, the footer');
{
  const { appliesSentence } = await import('../api/public/shell.js');
  const { PRINCIPLE } = await import('../api/public/ui.js');
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  const shell = () => p.page.evaluate(() => {
    const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
    const box = (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; };
    const word = document.querySelector('.m-head .ak-word');
    const back = document.querySelector('.m-head .m-ico[title="Back"]');
    const deck = document.querySelector('.m-deck');
    const foot = deck?.querySelector(':scope > .pf-inline');
    return {
      word: vis(word), wordFace: word ? getComputedStyle(word).fontFamily : '', wordHref: word?.getAttribute('href'),
      back: vis(back), dots: !!document.querySelector('.m-head .m-ico[title="Window and channels"]'),
      ctl: [...document.querySelectorAll('.ak-ctl .ak-ctl-p')].map((s) => s.textContent),
      ctlBox: document.querySelector('.ak-ctl') ? box(document.querySelector('.ak-ctl')) : null,
      order: [...document.getElementById('m').children].map((c) => c.className.split(' ')[0]),
      first: deck?.firstElementChild?.className, firstText: deck?.firstElementChild?.textContent,
      last: deck?.lastElementChild === foot, principle: foot?.querySelector('.pf-principle')?.textContent,
      basis: !!foot?.querySelector('.pf-basis .srcline'),
      colophon: [...(foot?.querySelectorAll('.pf-colophon span') || [])].map((s) => s.textContent),
      small: [...document.querySelectorAll('.m-ico, .ak-word, .ak-ctl, .m-tab')].filter(vis)
        .filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; })
        .map((e) => `${e.className} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      meta: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content),
      paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),
    };
  });
  await p.open('today');
  let s = await shell();
  check('the header, the control bar, the deck and the tabs, in that order',
    s.order.join(' ') === 'm-head ak-ctl m-deck m-tabs', s.order.join(' '));
  check('at a tab’s root the wordmark stands where the back arrow would, and there is no back',
    s.word && !s.back, JSON.stringify({ word: s.word, back: s.back }));
  check('…the wordmark is Fraunces, the one serif left', /Fraunces/.test(s.wordFace), s.wordFace);
  check('…and it leads to Today, keeping the window in the address', /^#today\?/.test(s.wordHref || ''), s.wordHref);
  check('the ⋮ is gone: the control bar replaces it', !s.dots);
  check('the control bar names the window, the channel and the fleet',
    s.ctl.join(' | ') === 'Today, then this month | All platforms | Both fleets', s.ctl.join(' | '));
  check('…and is a target a thumb can hit', s.ctlBox && s.ctlBox.h >= 44, JSON.stringify(s.ctlBox));
  check('the deck ends with the footer', s.last);
  check('…which prints the house principle verbatim', s.principle === PRINCIPLE, s.principle);
  check('…the phone’s own source line as its basis', s.basis);
  check('…and a colophon naming the window and the clock',
    s.colophon[0] === 'This month · Dubai time' && s.colophon[1] === 'Ecosine & Egari', s.colophon.join(' | '));
  check('every header control, the bar and every tab is at least 44px square', !s.small.length, s.small.join(' · '));
  check('the browser chrome takes the paper the screen is drawn on (no hex written twice)',
    s.meta.length === 2 && s.meta.every((c) => c === s.paper) && s.paper.toLowerCase() === '#ffffff', `${s.meta} / ${s.paper}`);
  check('nothing pushes the page sideways at 390px', s.overflow <= 0, String(s.overflow));

  await p.open('driver/drv-0');
  s = await shell();
  check('deeper, the back arrow comes back and the wordmark steps aside', s.back && !s.word);
  check('…and a person’s screen says the platform and fleet are not applied',
    s.ctl.join(' | ') === 'This month | Platform and fleet not applied', s.ctl.join(' | '));
  check('…with the desktop’s own reason first in the deck',
    s.first === 'ak-applies' && s.firstText === appliesSentence('driver'), `${s.first}: ${s.firstText}`);

  await p.open('live');
  s = await shell();
  check('#live: no window, and the channel and fleet not applied',
    s.ctl.join(' | ') === 'The dates do not change this page | Platform and fleet not applied', s.ctl.join(' | '));
  check('…and the sentence says why, in the desktop’s words',
    s.firstText === appliesSentence('live'), s.firstText);
  await p.open('payouts');
  s = await shell();
  check('#payouts: no window, but the channel chips still govern it',
    s.ctl.join(' | ') === 'This page has its own dates | All platforms | Both fleets', s.ctl.join(' | '));
  check('…and it says the window does not apply, and why', s.firstText === appliesSentence('payouts'), s.firstText);
  await p.open('more');
  s = await shell();
  check('More reads no window and no channel, and the bar says so rather than naming one',
    s.ctl.join(' | ') === 'The dates do not change this page | Platform and fleet not applied', s.ctl.join(' | '));
  check('…and still closes on the principle, with no basis line (it describes no feed)',
    s.principle === PRINCIPLE && !s.basis);

  /* The sheet: opened from the bar, the same three groups, every choice a
     44px target, and a choice made there shows in the bar. */
  /* On a screen the sheet can still change (the settlements answer to the
     channel and the fleet). Where none of the three applies the bar is not
     drawn at all since 2026-12-25: a bar that said only what it could not do
     stood above the list of drivers to collect from. */
  check('on a screen none of the three applies to there is no bar', await p.page.evaluate(() => document.querySelector('.ak-ctl').hidden));
  await p.open('payouts');
  await p.page.click('.ak-ctl');
  await p.settle();
  await p.page.waitForTimeout(350);
  const sh = await p.page.evaluate(() => {
    const sheet = document.querySelector('.m-sheet');
    const vis = (e) => e.getBoundingClientRect().height > 0;
    return {
      open: !!sheet, head: sheet?.querySelector('.ak-sheet-h')?.textContent,
      applies: sheet?.querySelector('.ak-applies')?.textContent,
      groups: [...(sheet?.querySelectorAll('h3') || [])].map((h) => h.textContent),
      small: [...(sheet?.querySelectorAll('button, input') || [])].filter(vis)
        .filter((b) => b.getBoundingClientRect().height < 44)
        .map((b) => `${b.className || b.tagName}:${b.textContent.trim().slice(0, 12)} ${Math.round(b.getBoundingClientRect().height)}`),
      radius: sheet ? getComputedStyle(sheet).borderTopLeftRadius : null,
    };
  });
  check('the bar opens the window sheet', sh.open && sh.head === 'Dates, platform and fleet', JSON.stringify(sh.head));
  check('…which says first which of its choices this screen ignores', sh.applies === appliesSentence('payouts'), sh.applies);
  check('…with the same three groups', sh.groups.join(' | ') === 'Dates | Platform | Fleet', sh.groups.join(' | '));
  check('…squared off', sh.radius === '0px', sh.radius);
  check('…and every choice in it at least 44px tall', !sh.small.length, sh.small.slice(0, 6).join(' · '));
  await p.page.click('.m-sheet .m-opt:has-text("Uber")');
  await p.settle();
  await p.open('today?platform=uber');
  s = await shell();
  check('a channel chosen is named in the bar on a screen it governs',
    s.ctl.join(' | ') === 'Today, then this month | Uber | Both fleets', s.ctl.join(' | '));
  await p.close();

  /* 360px, and dark. */
  const narrow = await phonePage(browser, { skin: 'arkiv', fixture, width: 360, height: 780 });
  await narrow.open('payouts');
  const n = await narrow.page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    lines: (() => { const parts = [...document.querySelectorAll('.ak-ctl .ak-ctl-p')];
      return parts.map((x) => Math.round(x.getBoundingClientRect().top)); })(),
    firstOnLine2: (() => { const parts = [...document.querySelectorAll('.ak-ctl .ak-ctl-p')];
      const t = parts.map((x) => x.getBoundingClientRect().top);
      const second = parts.find((x, i) => i && t[i] > t[0] + 2);
      return second ? getComputedStyle(second, '::before').content : null; })(),
  }));
  check('at 360px nothing pushes the page sideways', n.overflow <= 0, String(n.overflow));
  check('…and a bar that wraps opens its second line on a word, not on a dot',
    n.firstOnLine2 == null || n.firstOnLine2 === 'none' || n.firstOnLine2 === 'normal', String(n.firstOnLine2));
  await narrow.close();
  for (const theme of ['dark', 'dark-chosen']) {
    const dk = await phonePage(browser, { skin: 'arkiv', fixture, theme });
    await dk.open('today');
    const d = await dk.page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      return { paper: cs.getPropertyValue('--paper').trim(), ink: cs.getPropertyValue('--ink').trim(),
        body: getComputedStyle(document.body).backgroundColor,
        h1: getComputedStyle(document.querySelector('.m-head h1')).color,
        meta: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content) };
    });
    check(`${theme}: the phone draws on the Arkiv dark paper, in the dark ink`,
      // The grey paper (2026-10-22, "dark gray not black"); it was #111113.
      d.paper.toLowerCase() === '#1e1f22' && d.body === 'rgb(30, 31, 34)' && d.h1 === 'rgb(240, 240, 241)',
      JSON.stringify(d));
    check(`${theme}: …and the browser chrome follows it`, d.meta.every((c) => c === d.paper), d.meta.join(' '));
    await dk.close();
  }

  /* Held back: the first render still builds the new shell, because the
     parser holds the deferred module until the sheet is in. */
  const slow = await phonePage(browser, { skin: 'arkiv', fixture, frozen: false, hold: { '/m/arkiv-m.css': 1500 } });
  await slow.open('more');
  check('with the sheet held back 1.5s, the first render is still the new shell',
    await slow.page.evaluate(() => !!document.querySelector('.ak-ctl') && !document.querySelector('.m-head .m-ico[title="Window and channels"]')));
  await slow.close();
}

console.log('\n3 · the components: sections, statement, tiles, the dot, rows, controls, marks');
{
  const T = await import('../api/public/tokens.js');
  const hexOf = (rgb) => {
    const m = String(rgb).match(/\d+(\.\d+)?/g);
    return m ? `#${m.slice(0, 3).map((x) => Math.round(+x).toString(16).padStart(2, '0')).join('').toUpperCase()}` : null;
  };
  const INK = T.NEUTRAL.ink.toUpperCase(), NEG = T.SEMANTIC.negative.toUpperCase(), POS = T.SEMANTIC.positive.toUpperCase();
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('more');
  /* A test host inside the real deck, built with the real components, so
     every rule the screens will meet is met here with known inputs. */
  const m = await p.page.evaluate(async () => {
    const U = await import('/m/ui.js');
    const deck = document.querySelector('.m-deck');
    const host = document.createElement('div');
    host.id = 'akhost';
    deck.prepend(host);
    const { card, lede, stats, stat, row, rows, seg, chips, bars, atGlance } = U;
    const c = card('A section', 'its caption');
    host.append(c.card);
    lede(host, { claim: 'A warning claim', sub: 'why', tone: 'warn' });
    lede(host, { claim: 'A critical claim', sub: 'why', tone: 'bad' });
    lede(host, { claim: 'A good claim', sub: 'why', tone: 'good' });
    const g = atGlance(host, [
      { label: 'Hero', value: '1,234' },
      { label: 'Warned', value: '5', tone: 'warn' },
      { label: 'Bad', value: '6', tone: 'bad' },
      { label: 'Good', value: '7', tone: 'good' },
      { label: 'Linked', value: '8', href: '#live' },
      { label: 'Unmeasured', value: '—', na: 'no channel reports it', sub: 'no channel reports it' },
      { label: 'Defined', value: '—', sub: 'drop-off to next pick-up' },
    ], { note: 'This month' });
    const absHero = stats(host, [{ label: 'Absent hero', value: '—', na: 'the feed did not answer' },
      { label: 'Next', value: '2' }], false, { hero: true });
    const rs = rows(host, [
      row({ title: 'plain', value: '1' }),
      row({ title: 'warn', value: '2', tone: 'warn' }),
      row({ title: 'bad', value: '3', tone: 'bad' }),
      row({ title: 'critical', value: '4', tone: 'critical' }),
      row({ title: 'good', value: '5', tone: 'good' }),
      row({ title: 'link', value: '6', note: 'bookings', to: '#live' }),
    ]);
    seg(host, [{ id: 'a', label: 'One' }, { id: 'b', label: 'Two' }], 'a', () => {});
    chips(host, [{ id: 'x', label: 'Chip' }, { id: 'y', label: 'Other' }], 'y', () => {});
    bars(host, [{ label: 'cash', n: 60 }, { label: 'card', n: 30 }, { label: 'x', n: 5 }, { label: 'y', n: 3 },
      { label: 'z', n: 1 }, { label: 'w', n: 1 }, { label: 'v', n: 1 }], { max: 6 });
    const cs = (e, pseudo) => getComputedStyle(e, pseudo);
    const hexOf = (rgb) => {
      const x = String(rgb).match(/\d+(\.\d+)?/g);
      return x ? `#${x.slice(0, 3).map((v) => Math.round(+v).toString(16).padStart(2, '0')).join('').toUpperCase()}` : null;
    };
    const dot = (e) => { const s = cs(e, '::before');
      return { content: s.content, bg: s.backgroundColor, bs: s.borderTopStyle, bw: s.borderTopWidth, bc: s.borderTopColor,
        w: s.width }; };
    const tiles = [...g.children];
    const tn = (i) => tiles[i].querySelector('.n');
    return {
      cardRule: `${cs(c.card).borderTopWidth} ${cs(c.card).borderTopColor}`, cardRadius: cs(c.card).borderTopLeftRadius,
      cardShadow: cs(c.card).boxShadow, h2Font: cs(c.card.querySelector('h2')).fontFamily,
      h2Idx: cs(c.card.querySelector('h2'), '::before').content,
      capSize: cs(c.card.querySelector('.m-cap')).fontSize,
      ledes: [...host.querySelectorAll('.m-lede')].map((l) => ({ rule: `${cs(l).borderTopWidth} ${cs(l).borderTopColor}`,
        dot: dot(l.querySelector('b')), claim: cs(l.querySelector('b')).color, font: cs(l.querySelector('b')).fontFamily })),
      head: host.querySelector('.sechd')?.textContent, band: g.dataset.band,
      hero: tiles[0].classList.contains('hero'), heroSpan: cs(tiles[0]).gridColumnStart + '/' + cs(tiles[0]).gridColumnEnd,
      heroHl: !!tn(0).querySelector('.hl'), heroSize: parseFloat(cs(tn(0)).fontSize),
      heroText: tn(0).textContent,
      digits: [1, 2, 3].map((i) => hexOf(cs(tn(i)).color)),
      tileDots: [1, 2, 3].map((i) => dot(tiles[i].querySelector('.l'))),
      valueFont: cs(tn(1)).fontFamily, numeric: cs(tn(1)).fontVariantNumeric,
      linkChevron: cs(tiles[4].querySelector('.l'), '::after').content,
      absent: { text: tn(5).textContent, na: tn(5).classList.contains('t-na'), marked: tn(5).hasAttribute('data-absent'),
        sub: !!tiles[5].querySelector('.s'), hl: !!tn(5).querySelector('.hl') },
      defined: { text: tn(6).textContent, na: tn(6).classList.contains('t-na'), marked: tn(6).hasAttribute('data-absent'),
        sub: tiles[6].querySelector('.s')?.textContent || null },
      absHero: { hl: !!absHero.querySelector('.hl'), text: absHero.querySelector('.n').textContent },
      rows: [...rs.children].map((r) => ({ cls: r.className, inline: r.querySelector('.v b')?.style.color || '',
        color: hexOf(cs(r.querySelector('.v b')).color), font: cs(r.querySelector('.v b')).fontFamily,
        dot: dot(r.querySelector('.v b')), h: r.getBoundingClientRect().height })),
      rowsBox: `${cs(rs).borderLeftWidth} ${cs(rs).borderTopLeftRadius}`,
      seg: [...host.querySelectorAll('.m-seg button')].map((b) => ({ h: b.getBoundingClientRect().height,
        bg: hexOf(cs(b).backgroundColor), fg: hexOf(cs(b).color), on: b.classList.contains('on') })),
      chips: [...host.querySelectorAll('.m-chips .m-chip')].map((b) => ({ h: b.getBoundingClientRect().height,
        bg: hexOf(cs(b).backgroundColor), on: b.classList.contains('on') })),
      bars: { inline: [...host.querySelectorAll('[style*="background"]')].length,
        fill: host.querySelector('.ak-bar-t > i') ? hexOf(cs(host.querySelector('.ak-bar-t > i')).backgroundColor) : null,
        shares: [...host.querySelectorAll('.ak-bar-n')].map((e) => e.textContent),
        more: host.querySelector('.ak-bars > .m-cap')?.textContent },
      paper: hexOf(cs(document.body).backgroundColor),
    };
  });
  const is = (rgb, hex) => hexOf(rgb) === hex;
  const solid = (d, hex) => d.content !== 'none' && is(d.bg, hex) && (d.bs === 'none' || d.bw === '0px');
  const hollow = (d) => d.content !== 'none' && /rgba\(0, 0, 0, 0\)|transparent/.test(d.bg) && d.bs === 'solid' && is(d.bc, NEG);
  /* 1.5px in the sheet; at a device pixel ratio of 1 Chromium snaps a border
     to whole pixels and reports 1px, so the width is read from the source and
     the colour and the rest from the browser. */
  check('a card is a section: a 1.5px ink rule, no box, no radius, no shadow',
    /\.m-card\{background:none;border:0;border-top:1\.5px solid var\(--ink\)/.test(strip(read('m/arkiv-m.css')))
    && /^1(\.5)?px /.test(m.cardRule) && is(m.cardRule.split(' ').slice(1).join(' '), INK) && m.cardRadius === '0px' && m.cardShadow === 'none',
    `${m.cardRule} ${m.cardRadius} ${m.cardShadow}`);
  check('…its title a mono section head, numbered from the deck’s counter',
    /Plex Mono/.test(m.h2Font) && /counter\(arkiv-sec/.test(m.h2Idx), `${m.h2Font} ${m.h2Idx}`);
  check('…and its caption a sentence at a caption’s size, not the body’s', parseFloat(m.capSize) < 13, m.capSize);
  const [lw, lb, lg] = m.ledes;
  check('the statement: warning is a 3px negative rule and a HOLLOW dot (ruling 1)',
    /^3px/.test(lw.rule) && is(lw.rule.split(' ').slice(1).join(' '), NEG) && hollow(lw.dot), JSON.stringify(lw));
  check('…critical a SOLID red dot', solid(lb.dot, NEG), JSON.stringify(lb.dot));
  check('…good a solid green dot on a green rule', solid(lg.dot, POS) && is(lg.rule.split(' ').slice(1).join(' '), POS),
    JSON.stringify(lg));
  check('…and the claim itself stays ink, in Karla', m.ledes.every((l) => is(l.claim, INK) && /Karla/.test(l.font)));
  check('00 · At a glance heads the tiles, with the window as its note',
    /^00\s*At a glance\s*This month$/.test((m.head || '').replace(/\s+/g, ' ').replace(/^00 /, '00 ')) || /00.*At a glance.*This month/.test(m.head || ''),
    m.head);
  check('…the tiles are one band', m.band === 'glance');
  check('the hero spans the row, at a display size, carrying the one highlight',
    m.hero && m.heroSpan === '1/-1' && m.heroHl && m.heroSize >= 36 && m.heroText === '1,234',
    JSON.stringify({ span: m.heroSpan, hl: m.heroHl, size: m.heroSize, text: m.heroText }));
  check('a toned tile keeps INK figures (L4)', m.digits.every((h) => h === INK), m.digits.join(' '));
  check('…the warning is a hollow dot in its label row', hollow(m.tileDots[0]), JSON.stringify(m.tileDots[0]));
  check('…bad a solid red one, good a solid green one',
    solid(m.tileDots[1], NEG) && solid(m.tileDots[2], POS), JSON.stringify(m.tileDots.slice(1)));
  check('…the figure in Karla with proportional figures',
    /Karla/.test(m.valueFont) && /proportional-nums/.test(m.numeric), `${m.valueFont} ${m.numeric}`);
  check('a tile that is a link says so with a chevron', /›/.test(m.linkChevron), m.linkChevron);
  check('a tile with no figure prints the REASON its screen names in the value slot, marked absent, once',
    m.absent.text === 'no channel reports it' && m.absent.na && m.absent.marked && !m.absent.sub,
    JSON.stringify(m.absent));
  check('…and a sub-line that is not a reason ("drop-off to next pick-up") is never promoted into one',
    m.defined.text === '—' && !m.defined.na && m.defined.marked && m.defined.sub === 'drop-off to next pick-up',
    JSON.stringify(m.defined));
  check('…and an absent hero is explained, never highlighted (L4, L5.8)',
    !m.absHero.hl && m.absHero.text === 'the feed did not answer', JSON.stringify(m.absHero));
  const [rPlain, rWarn, rBad, rCrit, rGood, rLink] = m.rows;
  check('a row’s tone is a class, not an inline colour', [rWarn, rBad, rCrit, rGood].every((r) => !r.inline)
    && /t-warn/.test(rWarn.cls) && /t-bad/.test(rBad.cls) && /t-critical/.test(rCrit.cls) && /t-good/.test(rGood.cls),
    m.rows.map((r) => `${r.cls}|${r.inline}`).join(' '));
  check('…its figure INK in Plex Mono', m.rows.every((r) => r.color === INK && /Plex Mono/.test(r.font)),
    m.rows.map((r) => `${r.color} ${r.font}`).join(' | '));
  check('…with the dot: hollow for a warning, solid red for bad and critical, solid green for good',
    hollow(rWarn.dot) && solid(rBad.dot, NEG) && solid(rCrit.dot, NEG) && solid(rGood.dot, POS) && rPlain.dot.content === 'none',
    JSON.stringify([rWarn.dot, rBad.dot, rGood.dot, rPlain.dot.content]));
  check('…and every row at least 52px', m.rows.every((r) => r.h >= 52), m.rows.map((r) => r.h).join(' '));
  check('the list has no box around it', m.rowsBox === '0px 0px', m.rowsBox);
  check('the segmented control: 44px, the chosen one an INK FILL with paper words',
    m.seg.every((b) => b.h >= 44) && m.seg[0].on && m.seg[0].bg === INK && m.seg[0].fg === m.paper,
    JSON.stringify(m.seg));
  check('the chips: 44px, the chosen one an ink fill', m.chips.every((c) => c.h >= 44) && m.chips[1].on && m.chips[1].bg === INK,
    JSON.stringify(m.chips));
  check('the share bars are INK, with no colour cycled by position', m.bars.inline === 0 && m.bars.fill === INK,
    JSON.stringify(m.bars));
  check('…each share is of EVERYTHING, and the rest is counted', m.bars.shares[0] === '60 · 59%'
    && m.bars.more === '1 more, 1% between them.', JSON.stringify(m.bars));
  await p.close();
}

/* ══ 4 · the screens, one by one ══════════════════════════════════════════
   Each screen's figures are compared with the recorded answer they came
   from, and its order with the plan's. `ans(path)` is that answer, parsed. */
const ans = (key) => { const a = fixture.answers[key]; return a ? JSON.parse(a.body) : null; };
const f0 = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
const KP = ans('/api/kpis?period=month&grain=auto');

console.log('\n4.1 · Today: the livebar, 00 at a glance, the sections, † what it does not know');
{
  const { UBER_FARE_WHY } = await import('../api/public/ui.js');
  /* The Classic screen was removed (2026-12-25). Latest booking used to be
     held against the minute the old phone's caption printed from the same
     answer; it is held against the answer itself now — /api/day's
     headline.last_at, through the product's own clock formatter. */
  const dayKey = Object.keys(fixture.answers).find((k) => k.startsWith('/api/day?'));
  const lastAt = dayKey ? ans(dayKey)?.headline?.last_at : null;
  /* ORDER SINCE 2026-12-25 (Stage 6): the day's own answer first (what today
     has against its target, and the pace), then the jobs done on the move, then
     the hour, then the unauthorized trips to answer, and only after them the
     window's figures. The livebar and the two six-row hourly tables stood
     between the reader and that answer; every hour is at #target/hours. */
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('today');
  const t = await p.page.evaluate(() => {
    const deck = document.querySelector('.m-deck');
    const all = [...deck.querySelectorAll('*')];
    const at = (e) => (e ? all.indexOf(e) : -1);
    const tile = (label) => [...deck.querySelectorAll('.m-stat')].find((s) => s.querySelector('.l').textContent === label);
    const band = deck.querySelector('.absence');
    const day = deck.querySelector('.m-day'), glance = deck.querySelector('.m-stats[data-band="glance"]');
    const h2 = (t2) => [...deck.querySelectorAll('h2')].find((h) => h.textContent === t2);
    const n = (key) => deck.querySelector(`.m-stat[data-key="${key}"] .n`)?.textContent ?? null;
    return {
      order: [at(day), at(deck.querySelector('.m-jobs')), at(deck.querySelector('.m-hour')), at(deck.querySelector('.m-then')),
        at(deck.querySelector('.m-stat[data-key="w-bookings"]')), at(h2('Bookings a day')), at([...deck.querySelectorAll('.m-sec')].find((k) => k.textContent === 'Who called it off')), at(band)],
      last: deck.lastElementChild.classList.contains('pf-inline'),
      day: day?.textContent.replace(/\s+/g, ' ') || '',
      jobs: [...deck.querySelectorAll('.m-jobs a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href'), h: a.getBoundingClientRect().height })),
      hour: deck.querySelector('.m-hour')?.textContent.replace(/\s+/g, ' ') || '',
      whoCard: (() => { const c = deck.querySelector('.m-who'); return c ? { text: c.textContent,
        drivers: [...c.querySelectorAll('a')].filter((a) => /#driver\//.test(a.getAttribute('href'))).length,
        cars: [...c.querySelectorAll('a')].filter((a) => /#vehicle\//.test(a.getAttribute('href'))).length } : null; })(),
      head: [...deck.querySelectorAll('.sechd')].map((x) => x.innerText.replace(/\s+/g, ' ')).find((x) => /At a glance/i.test(x)),
      bookings: n('w-bookings'), gross: n('w-gross'), net: n('w-net'), glance: !!glance,
      cells: band ? [...band.querySelectorAll('.absb-cell')].map((c) => ({ label: c.querySelector('.absb-lab').textContent,
        fig: c.querySelector('.absb-fig').textContent, why: c.querySelector('.absb-why')?.textContent })) : [],
      bandHead: band?.querySelector('.sechd-name')?.textContent,
      hls: document.querySelectorAll('.hl').length,
    };
  });
  check('today against its target, the jobs, the hour, then the window: its bookings, the chart, who called it off, †, the footer',
    t.order.every((x, i) => x > (i ? t.order[i - 1] : -1)) && t.last, JSON.stringify(t.order));
  const TG = ans(Object.keys(fixture.answers).find((x) => x.startsWith('/api/target/hours?'))).revenue;
  const { money: aed } = await import('../api/public/ui.js');
  check('the day card says what today has, of what target, and until when it was read',
    t.day.includes(aed(TG.done)) && t.day.includes(`of today\u2019s ${aed(TG.target)}`) && !!lastAt && /to \d\d:\d\d, both fleets/.test(t.day), t.day.slice(0, 200));
  check('every job is a button of 44 px or more that opens a page of the menu',
    t.jobs.length >= 5 && t.jobs.every((x) => x.h >= 44 && /^#[a-z-]+/.test(x.href)), JSON.stringify(t.jobs));
  check('the hour card says what this hour needs, in money and in trips', /This hour, \d\d:00–\d\d:00/.test(t.hour) && /needs AED [\d,.]+ to stay on today\u2019s target, and \d+ trips?/.test(t.hour), t.hour.slice(0, 240));
  check('the likely driver: the count and the estimated lost revenue, the latest journeys (each to its car), and that no name is proof',
    t.whoCard && /estimated lost revenue AED [\d,.]+/.test(t.whoCard.text) && t.whoCard.cars >= 1 && /not proof of who drove/.test(t.whoCard.text),
    JSON.stringify(t.whoCard && { ...t.whoCard, text: t.whoCard.text.slice(0, 300) }));
  check('At a glance, over the window the control bar names', /At a glance This month$/i.test(t.head || ''), t.head);
  const INC = ans('/api/finance/income-statement?period=month&grain=auto');
  check(`the window's bookings, ${f0(KP.trips)} as /api/kpis answered`, t.bookings === f0(KP.trips), t.bookings);
  check('…and its Gross and Net Revenue, the Income Statement\u2019s own', t.gross === aed(INC.gross_revenue) && t.net === aed(INC.net_revenue), `${t.gross} ${t.net}`);
  const unpriced = t.cells.find((c) => c.label === 'Bookings not yet priced');
  const noKm = t.cells.find((c) => c.label === 'Bookings carrying no distance');
  check('† names what the screen does not know', t.bandHead === '† What this screen does not know', t.bandHead);
  check(`…the unpriced bookings, ${f0(KP.trips - KP.priced_trips)} (/api/kpis trips − priced_trips)`,
    unpriced?.fig === f0(KP.trips - KP.priced_trips), JSON.stringify(unpriced));
  check('…with the desktop’s true reason, built on UBER_FARE_WHY',
    (unpriced?.why || '').includes(UBER_FARE_WHY) && (unpriced?.why || '').startsWith(`${f0(KP.priced_trips)} of ${f0(KP.trips)} bookings carry a price`));
  check(`…the bookings with no distance, ${f0(KP.trips - KP.trips_with_distance)}, and the mean they leave out`,
    noKm?.fig === f0(KP.trips - KP.trips_with_distance)
      && (noKm?.why || '').includes(`over the ${f0(KP.trips_with_distance)} that carry one, never over all ${f0(KP.trips)}`),
    JSON.stringify(noKm));
  check('…an unmapped outcome only when there is one (the answer has none)',
    KP.other_outcome ? !!t.cells.find((c) => c.label === 'Outcome not mapped') : !t.cells.find((c) => c.label === 'Outcome not mapped'));
  check('no more than three highlights on the screen (SPEC L4)', t.hls >= 1 && t.hls <= 3, String(t.hls));
  /* The same reason as the desktop's overview, from the one constant both
     import. The rest of the phone's sentences are its own: the desktop's were
     shortened on 2026-12-25 and the phone keeps its wording until its stage. */
  const ovJs = read('overview.js');
  const scr = read('m/screens.js');
  check('the phone’s reason for an unpriced booking is the desktop’s, from the one constant',
    /\$\{UBER_FARE_WHY\}, so the newest Uber bookings are priced only after it/.test(ovJs) && /\$\{UBER_FARE_WHY\}, so the newest Uber bookings are priced only after it/.test(scr));
  await p.close();
  /* 06:00, and nothing booked yet: the target and no row of noughts. And no
     answer at all is not "nothing booked". REVERSION: with the old one-line
     test (no target AND nothing started) the first prints AED 0.00 of today's
     target, and the second says no booking has landed. */
  const dayText = async (fx) => { const q = await phonePage(browser, { skin: 'arkiv', fixture: fx }); await q.open('today');
    const x = await q.page.evaluate(() => document.querySelector('.m-day').innerText.replace(/\s+/g, ' ')); await q.close(); return x; };
  const hk = Object.keys(fixture.answers).find((x) => x.startsWith('/api/target/hours?'));
  const put = (key, body) => ({ status: 200, type: 'application/json', body: JSON.stringify(body) });
  const H0 = ans(hk), D0 = ans(dayKey);
  const early = { ...fixture, answers: { ...fixture.answers,
    [hk]: put(hk, { ...H0, revenue: { ...H0.revenue, done: 0 }, trips: { ...H0.trips, done: 0 } }),
    [dayKey]: put(dayKey, { ...D0, headline: { ...D0.headline, trips: 0, bookings: 0, completed: 0, last_at: null } }) } };
  const six = await dayText(early);
  check('before the first booking the day says so, with its target, and no row of noughts',
    /^No booking has landed yet today/.test(six) && six.includes(`Today’s target is ${aed(H0.revenue.target)} and ${f0(H0.trips.target)} trips.`) && !/AED 0\.00/.test(six), six.slice(0, 240));
  const gone = { ...fixture, answers: { ...fixture.answers } };
  delete gone.answers[hk]; delete gone.answers[dayKey];
  const none = await dayText(gone);
  check('and when nothing answered it says that, never that nothing was booked', /^Today could not be read just now/.test(none) && !/No booking/.test(none), none.slice(0, 200));
}

/* The deck's children as a list of names, for an order check: a section's
   title, a label's text, or the kind of block. */
const outline = (page) => page.evaluate(() => [...document.querySelector('.m-deck').children].map((k) => {
  if (k.classList.contains('sechd')) return `head:${k.querySelector('.sechd-name')?.textContent}`;
  if (k.classList.contains('absence')) return 'absence';
  if (k.classList.contains('pf-inline')) return 'foot';
  if (k.classList.contains('m-lede')) return 'statement';
  if (k.classList.contains('m-stats')) return k.dataset.band === 'glance' ? 'glance' : 'tiles';
  if (k.classList.contains('m-sec')) return `sec:${k.textContent}`;
  if (k.classList.contains('m-card')) return `card:${k.querySelector(':scope > h2')?.textContent || ''}`;
  return k.className.split(' ')[0] || k.tagName.toLowerCase();
}));
const { money: moneyOf } = await import('../api/public/ui.js');

console.log('\n4.2 · Money: 00 at a glance, the day line, how fares settle, by channel with swatches, †');
{
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('money');
  const o = await outline(p.page);
  /* The Income Statement's lines lead since 2026-12-25, then where the money
     is: the screen led with a share of bookings "still to be collected" and
     printed two totals with nothing between them. */
  const want = ['head:At a glance', 'statement', 'card:From Gross Revenue to Net Revenue', 'card:Where the money is', 'sec:Per trip', 'tiles',
    'card:Gross Revenue a day', 'card:How riders paid', 'sec:By platform', 'm-rows', 'absence', 'foot'];
  check('the statement of the dates, its lines, where the money is, per trip, the day line, how riders paid, the platforms, †, the footer',
    JSON.stringify(o) === JSON.stringify(want), o.join(' → '));
  const m = await p.page.evaluate(() => {
    const chan = [...document.querySelectorAll('.m-deck > .m-rows')].pop();
    const band = document.querySelector('.absence');
    return {
      lede: document.querySelector('.m-lede').textContent,
      chans: [...chan.querySelectorAll('.m-row')].map((r) => ({ name: r.querySelector('.k b').textContent,
        sw: r.querySelector('.k b .sw')?.className || null, ink: getComputedStyle(r.querySelector('.k b')).color })),
      cells: [...(band?.querySelectorAll('.absb-cell') || [])].map((c) => ({ label: c.querySelector('.absb-lab').textContent,
        fig: c.querySelector('.absb-fig').textContent, why: c.querySelector('.absb-why')?.textContent })),
    };
  });
  const IS = ans('/api/finance/income-statement?period=month&grain=auto');
  check(`the lede is the Income Statement's own two totals: ${moneyOf(IS.gross_revenue)} and ${moneyOf(IS.net_revenue)}`,
    m.lede.includes(`${moneyOf(IS.gross_revenue)} Gross Revenue`) && m.lede.includes(`${moneyOf(IS.net_revenue)} Net Revenue`), m.lede);
  const KEY = { Uber: 'uber', Bolt: 'bolt', Yango: 'yango', Hotel: 'hotel', 'FMS telematics': 'fms', Cabman: 'cabman' };
  check('each channel carries its own swatch beside its name, and the name stays ink',
    m.chans.length > 0 && m.chans.every((c) => c.sw === `sw ch-${KEY[c.name]}` && c.ink === 'rgb(10, 10, 11)'),
    JSON.stringify(m.chans));
  check('the tracker feed is not listed as a platform that sells trips', !m.chans.some((c) => /FMS/.test(c.name)), JSON.stringify(m.chans.map((c) => c.name)));
  const np = m.cells.find((c) => c.label === 'Bookings not yet priced');
  check(`† the bookings Gross Revenue is not over: ${f0(KP.trips - KP.priced_trips)} (/api/kpis trips − priced_trips)`,
    np?.fig === f0(KP.trips - KP.priced_trips) && (np?.why || '').startsWith(`${f0(KP.priced_trips)} of ${f0(KP.trips)} bookings carry a price`),
    JSON.stringify(np));
  /* "Net earnings, day by day" was a cell about the mixed-basis figure, which
     is on no phone screen any more (REVAMP RD6, done 2026-12-25). */
  check('…and nothing on the screen is called Net earnings', !(await p.page.evaluate(() => /Net earnings/i.test(document.body.innerText))));
  check('…and the desktop’s cell is Net Revenue’s, from the Income Statement',
    /label: `\$\{T\.NET_REVENUE\}, day by day`/.test(read('overview.js')) && /weekly payout statements/.test(read('overview.js')));
  await p.close();
  /* The recording holds no booking without a settlement route, so the one
     cell that depends on one is asked of a copy of it that does. */
  const key = '/api/settlement/mix?period=month&grain=auto';
  const mix = { ...ans(key), unlabelled_trips: 12, unlabelled_platforms: ['yango'] };
  const fx = { ...fixture, answers: { ...fixture.answers, [key]: { ...fixture.answers[key], body: JSON.stringify(mix) } } };
  const q2 = await phonePage(browser, { skin: 'arkiv', fixture: fx });
  await q2.open('money');
  const nr = await q2.page.evaluate(() => [...document.querySelectorAll('.absence .absb-cell')]
    .map((c) => `${c.querySelector('.absb-lab').textContent}|${c.querySelector('.absb-fig').textContent}|${c.querySelector('.absb-why')?.textContent}`)
    .find((s) => s.startsWith('Bookings with no way of paying')));
  check('† and the bookings that name no way of paying, when there are any, with the screen’s own reason',
    /^Bookings with no way of paying\|12\|They record none at all \(Yango\), so How riders paid can say nothing about them\.$/.test(nr || ''),
    String(nr));
  await q2.close();
}

/* A copy of the recording with one answer replaced — for the states the
   recording does not hold (an empty list, a missing figure). */
const withAnswer = (key, body) => ({ ...fixture,
  answers: { ...fixture.answers, [key]: { status: 200, type: 'application/json', body: JSON.stringify(body) } } });

console.log('\n4.3 · People: the list under its own section head, and an empty window pointed at the bar');
{
  /* The desktop Drivers page's own list since 2026-12-25: the roster with the
     money split (/api/drivers/directory, /api/money/split/drivers). */
  const dir0 = ans('/api/drivers/directory?period=month&grain=auto');
  const total = (dir0.rows || dir0).filter((r) => r.active_in_window).length;
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('people');
  const o = await outline(p.page);
  const h = await p.page.evaluate(() => document.querySelector('.m-deck > .sechd')?.innerText.replace(/\s+/g, ' '));
  check('the search and the sort, then the list under its own head, which counts the drivers with a booking',
    o[0] === 'm-listbar' && o[1] === `head:Active Drivers: ${f0(total)}` && o[2] === 'm-list', o.join(' → '));
  check('…and says of which dates: Active is never without them', /with a booking, \d+ \w+ to \d+ \w+$/i.test(h || ''), h);
  await p.close();
  const none = Array.isArray(dir0) ? [] : { ...dir0, rows: [], total: 0 };
  /* Nobody on the roster AND nobody in the money: a person with money and no
     roster row is listed (joinSplit), never dropped. */
  const paid0 = ans('/api/money/split/drivers?period=month&grain=auto');
  const emptyFx = withAnswer('/api/drivers/directory?period=month&grain=auto', none);
  emptyFx.answers['/api/money/split/drivers?period=month&grain=auto'] = { status: 200, type: 'application/json', body: JSON.stringify({ ...paid0, rows: [] }) };
  const e = await phonePage(browser, { skin: 'arkiv', fixture: emptyFx });
  await e.open('people');
  const why = await e.page.evaluate(() => document.querySelector('.m-empty')?.textContent);
  check('an empty window says to widen it from the bar above — the redesign has no ⋮ menu',
    /^No driver took a booking in these dates/.test(why || '') && /from the bar above/.test(why || ''), why);
  await e.close();
  /* A list that was cut says so, on this screen and on the cars'. */
  const some = (dir0.rows || dir0).slice(0, 3);
  const ct = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer('/api/drivers/directory?period=month&grain=auto', { rows: some, total: 120, truncated: true }) });
  await ct.open('people');
  const said = await ct.page.evaluate(() => [...document.querySelectorAll('.m-deck .m-cap')].map((c) => c.textContent).find((x) => / of \d+ drivers/.test(x)));
  check('a roster cut short by the server says how many of how many it shows', /^The 3 shown of 120 drivers on the books\.$/.test(said || ''), said);
  await ct.close();
  /* "…while the old phone still points at its ⋮" was removed with the
     Classic screen (2026-12-25): no browser can reach the old phone. */
}

console.log('\n4.4 · Fleet: the list under its own head, the live state on every row');
{
  const cars0 = ans('/api/vehicles/directory?period=month&grain=auto').filter((r) => r.vin && r.trips > 0);
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('fleet');
  const o = await outline(p.page);
  const h = await p.page.evaluate(() => document.querySelector('.m-deck > .sechd')?.innerText.replace(/\s+/g, ' '));
  check('the search and the sort, then the list under its own head, which counts the cars that took a booking',
    o[0] === 'm-listbar' && o[1] === `head:Active Cars: ${f0(cars0.length)}` && o[2] === 'm-list', o.join(' → '));
  check('…and says of which dates', /cars that took a booking, \d+ \w+ to \d+ \w+$/i.test(h || ''), h);
  // The worked list only — the cars that took no booking have their own section below.
  const subs = await p.page.evaluate(() => [...document.querySelectorAll('.m-deck .m-row .k span')]
    .filter((s) => !s.closest('.fleet-idle')).map((s) => s.textContent));
  /* The words of Fleet right now (live_model.js) since 2026-12-25: a passenger
     on board outranks the speed, and a silent tracker is not a stale position. */
  check('every row still says where the car is now, in Fleet right now’s own words',
    subs.length > 0 && subs.every((s) => /^(Passenger on board|Moving \d+ km\/h|Standing|Last seen .+ ago|No tracker|In no feed)/.test(s)), subs.filter((s) => !/^(Passenger|Moving|Standing)/.test(s)).slice(0, 4).join(' | '));

  /* FIXLIST V9: the cars that took NO booking, which this tab never listed —
     from /api/vehicles/directory, the cars only (a VIN), longest idle first. */
  const dir = ans('/api/vehicles/directory?period=month&grain=auto');
  const cars = dir.filter((r) => r.vin);
  const idle = cars.filter((r) => !(r.trips > 0));
  const at = Date.parse(fixture.at);
  const idleView = await p.page.evaluate(() => {
    const host = document.querySelector('.m-deck .fleet-idle');
    return { head: host?.querySelector('.sechd')?.innerText.replace(/\s+/g, ' '),
      rows: [...(host?.querySelectorAll('.m-row') || [])].map((r) => ({ plate: r.querySelector('.k b')?.textContent,
        sub: r.querySelector('.k span')?.textContent, v: r.querySelector('.v b')?.textContent, href: r.getAttribute('href') })) };
  });
  check(`the cars that took no booking have their own head: ${idle.length} of ${cars.length} cars (the VINs)`,
    idle.length > 0 && new RegExp(`^Cars that took no booking ${idle.length} of ${cars.length} cars · longest first$`, 'i').test(idleView.head || ''), idleView.head);
  const first = idle[0];
  const days = Math.floor((at - Date.parse(first.last_trip_ever)) / 864e5);
  const r0 = idleView.rows[0] || {};
  check(`…each with the days since its last booking ever (${first.plate}: ${days}), linked to the car`,
    r0.plate === first.plate && r0.v === String(days) && /#vehicle\//.test(r0.href || ''), JSON.stringify(r0));
  check('…and what its tracker says, and the days it moved without a booking',
    /^(Passenger on board|Moving|Standing|Last seen|No tracker|In no feed)/.test(r0.sub || '') && (first.days_moved > 0 ? new RegExp(`moved on ${first.days_moved} days`).test(r0.sub) : true), r0.sub);
  check('a tracker-only plate with no VIN is not listed as a car', !idleView.rows.some((r) => dir.find((d) => d.plate === r.plate && !d.vin)));
  await p.close();
  const lostDir = { ...fixture, answers: { ...fixture.answers } };
  delete lostDir.answers['/api/vehicles/directory?period=month&grain=auto'];
  const ld = await phonePage(browser, { skin: 'arkiv', fixture: lostDir });
  await ld.open('fleet');
  const said = await ld.page.evaluate(() => document.querySelector('.m-deck .m-list')?.textContent);
  check('a directory that cannot be fetched says so — never reads as "every car worked"',
    !!said && !/Every car took a booking/.test(said) && !/no booking in these dates/.test(said) && /could not|did not|failed/i.test(said), said);
  await ld.close();
}

console.log('\n4.5 · More: numbered sections, the masthead on This app, and a footer that agrees with the bar');
{
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('more');
  const o = await outline(p.page);
  const m = await p.page.evaluate(() => {
    const app = [...document.querySelectorAll('.m-card')].find((c) => c.querySelector(':scope > h2')?.textContent === 'This app');
    const b = app?.querySelector('button');
    return {
      word: app?.querySelector('.ak-mast-word')?.textContent,
      face: app?.querySelector('.ak-mast-word') ? getComputedStyle(app.querySelector('.ak-mast-word')).fontFamily : '',
      org: app?.querySelector('.ak-mast-org')?.textContent,
      btn: b && { cls: b.className, h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width, text: b.textContent },
      colophon: [...document.querySelectorAll('.pf-inline .pf-colophon span')].map((s) => s.textContent),
      bar: document.querySelector('.ak-ctl .ak-ctl-p')?.textContent,
    };
  });
  /* The menu's own groups since 2026-12-25 (test/phone_menu.test.mjs holds
     every group and every name to ../menu.js). */
  const { SECTIONS } = await import('../api/public/menu.js');
  const groups = await p.page.evaluate(() => [...document.querySelectorAll('.m-menu h2')].map((h) => h.textContent));
  check('the search, the desktop menu’s own groups in its own order, then This app',
    o[0] === 'm-search' && o[1] === 'm-menu' && o.includes('card:This app') && JSON.stringify(groups) === JSON.stringify(SECTIONS.map((g) => g.id)), `${o.join(' → ')} ${groups.join(', ')}`);
  check('This app carries the masthead: the wordmark in Fraunces and whose fleet it is',
    m.word === 'FleetMirror' && /Fraunces/.test(m.face) && m.org === 'Ecosine & Egari · Dubai', JSON.stringify(m));
  check('…and the way to the desktop is a full-width button, not a chip',
    m.btn && m.btn.cls === 'm-btn' && m.btn.h >= 44 && m.btn.w > 300 && m.btn.text === 'Open the desktop version', JSON.stringify(m.btn));
  check('the bar names no dates, and the foot of a menu says only the clock',
    m.bar === 'The dates do not change this page' && m.colophon[0] === 'Dubai time', JSON.stringify(m));
  await p.close();
}

console.log('\n4.6 · Fleet right now: 00, the way to the map, and each car with how old its place is');
{
  /* Rewritten 2026-12-25 with the screen: its counts are the desktop's
     (live_model.js). The fixture is an answer from before that day, one row a
     car with no tracker/position beside it, which the model still reads. */
  const feed = ans('/api/live');
  const { timeStr } = await import('../api/public/ui.js');
  const { carsOf, countsOf } = await import('../api/public/live_model.js');
  const cars = carsOf(feed), k = countsOf(cars);
  const newest = feed.map((v) => v.polled_at).filter(Boolean).sort().pop();
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('live');
  const o = (await outline(p.page)).filter((x) => x !== 'ak-applies');
  const m = await p.page.evaluate(() => ({
    note: document.querySelector('.sechd .sechd-note')?.textContent,
    hero: document.querySelector('.m-stat.hero .l')?.textContent + '|' + document.querySelector('.m-stat.hero .n')?.textContent,
    silent: (() => { const t = [...document.querySelectorAll('.m-stat')].find((s) => s.querySelector('.l').textContent === 'Tracker silent over 24 h');
      return t ? `${t.className}|${t.querySelector('.n').textContent}|${getComputedStyle(t.querySelector('.l'), '::before').borderTopStyle}` : null; })(),
    links: [...document.querySelectorAll('.m-deck a.m-row')].map((r) => r.getAttribute('href').split('?')[0]).filter((h) => /^#live/.test(h)),
    marks: [...[...document.querySelectorAll('.m-deck > .m-rows')].at(-1).querySelectorAll('.m-row')].map((r) => ({ ch: r.dataset.ch || null, plate: r.querySelector('.k b').textContent,
      sub: r.querySelector('.k span').textContent, mark: getComputedStyle(r).boxShadow, ink: getComputedStyle(r.querySelector('.k b')).color })),
  }));
  check('00 · At a glance leads, then the ways to the map and one car’s day, then Every car', o[0] === 'head:At a glance' && o[1] === 'glance' && o.includes('sec:Every car')
    && JSON.stringify(m.links) === JSON.stringify(['#live/map', '#live/day']), JSON.stringify([o, m.links]));
  check(`…headed by when the feeds were last read, ${timeStr(newest)} Dubai`,
    m.note === `last checked ${timeStr(newest)} Dubai`, m.note);
  check(`the hero is the cars whose tracker reported in the last 30 minutes, of all ${feed.length}`, m.hero === `Reporting now|${f0(k.reporting)} of ${f0(feed.length)}`, m.hero);
  check('a silent tracker keeps its tone as a dot: a hollow warning when there is one, green when none',
    m.silent.split('|')[1] === f0(k.silent) && (k.silent ? /warn/.test(m.silent) && /solid$/.test(m.silent) : /good/.test(m.silent)), `${k.silent} ${m.silent}`);
  const byPlate = new Map(cars.map((c) => [c.plate, c]));
  check('each car carries the mark of the feed that saw it, its plate in ink',
    m.marks.length === feed.length && m.marks.every((r) => r.ch === (byPlate.get(r.plate).source || 'uber') && /3px 0px 0px 0px/.test(r.mark) && r.ink === 'rgb(10, 10, 11)'),
    JSON.stringify(m.marks.filter((r) => r.ch !== byPlate.get(r.plate)?.source).concat(m.marks.length)));
  check('…and every row with a place begins with how old that place is', m.marks.every((r) => (byPlate.get(r.plate).position ? /^(.+ old|Position of unknown age)/.test(r.sub) : /no satellite lock|no position/i.test(r.sub))), JSON.stringify(m.marks.map((r) => r.sub).slice(0, 4)));
  const named = await p.page.evaluate(() => import('/m/ui.js').then(({ rowMark }) => [
    rowMark(document.createElement('div'), 'Uber').dataset.ch || null,
    rowMark(document.createElement('div'), 'FMS telematics').dataset.ch || null,
    rowMark(document.createElement('div'), 'no-such-feed').dataset.ch || null,
    rowMark(document.createElement('div'), null).dataset.ch || null]));
  check('a mark is the channel’s by NAME; a feed that is not one of the six is marked by nothing (L1)',
    JSON.stringify(named) === JSON.stringify(['uber', 'fms', null, null]), JSON.stringify(named));
  await p.close();
  /* No seat sensor in any report (one fleet, or a dead feed): the reason, not
     "0 of 0". REVERSION, run 2026-12-25: the tile without its reason → fails. */
  const bare = { ...fixture, answers: { ...fixture.answers, '/api/live': { status: 200, type: 'application/json', body: JSON.stringify(feed.map((v) => ({ ...v, seat_occupied: null, ...(v.tracker ? { tracker: { ...v.tracker, seat_occupied: null } } : {}) }))) } } };
  const q = await phonePage(browser, { skin: 'arkiv', fixture: bare });
  await q.open('live');
  const seat = await q.page.evaluate(() => [...document.querySelectorAll('.m-stat')].find((x) => x.querySelector('.l').textContent === 'Passenger on board')?.textContent.replace(/\s+/g, ' '));
  check('with no seat reading at all the tile says why, never 0 of 0', /no car with a seat sensor reported/.test(seat || '') && !/0 of 0/.test(seat), seat);
  await q.close();
}

console.log('\n4.7 · Safety: the fleet’s rate as the statement, who to coach, and a failed fetch that is not a zero');
{
  /* Rewritten 2026-12-25 with the screen (safety_model.js, the desktop's). */
  const { safetyOf } = await import('../api/public/safety_model.js');
  const sum = ans('/api/alerts/summary?period=month&grain=auto');
  const S = safetyOf({ byType: sum });
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('safety');
  const o = await outline(p.page);
  const m = await p.page.evaluate(() => ({ claim: document.querySelector('.m-lede b')?.textContent, sub: document.querySelector('.m-lede')?.textContent.replace(/\s+/g, ' ') }));
  check('00 heads the statement, then who to coach, then the alerts by type',
    o[0] === 'head:At a glance' && o[1] === 'statement' && /^sec:Coach these drivers/.test(o[2]) && o.includes('card:Alerts by type'),
    o.join(' → '));
  check('…which is a rate per 100 km with the count under it, or the count and why there is no rate', (/^[\d.,]+ driving alerts per 100 km$/.test(m.claim) && m.sub.includes(`${f0(S.drivingN)} alerts across the fleet`))
    || (m.claim === `${f0(S.drivingN)} driving alerts` && /No rate: /.test(m.sub)), JSON.stringify(m));
  await p.close();
  /* The summary refused: the old phone said there were no events. */
  const bad = { ...fixture, answers: { ...fixture.answers } };
  delete bad.answers['/api/alerts/summary?period=month&grain=auto'];
  const f = await phonePage(browser, { skin: 'arkiv', fixture: bad });
  await f.open('safety');
  const said = await f.page.evaluate(() => document.querySelector('.m-deck')?.textContent);
  check('a summary that did not load says so — never "No driving alert in this window"',
    /Could not load this/.test(said) && !/No driving alert/.test(said), said.slice(0, 120));
  /* failed() is critical: a 3px negative rule and a SOLID dot (m/arkiv-m.css
     §2). Measured before this check existed: the rule drew as the 1px
     hairline of an untitled card, because `.m-card:not(:has(>h2))` outranks
     `.m-err` — on every screen that could not load. */
  const err = await f.page.evaluate(() => {
    const e = document.querySelector('.m-deck .m-err');
    const d = document.createElement('i'); d.style.color = 'var(--sem-neg)'; document.body.append(d);
    const neg = getComputedStyle(d).color; d.remove();
    const cs = getComputedStyle(e);
    return { w: cs.borderTopWidth, c: cs.borderTopColor, neg,
      dot: getComputedStyle(e.querySelector('b'), '::before').backgroundColor };
  });
  check('…drawn as critical: a 3px negative rule over it and a solid negative dot',
    err.w === '3px' && err.c === err.neg && err.dot === err.neg, JSON.stringify(err));
  await f.close();
}

console.log('\n4.8 · Unauthorized: 00, the coverage note under the claim it qualifies, provider marks, a cut that says so');
{
  /* Each ride once, as the count above the list (2026-12-25): test/phone_harness.mjs
     makes this answer from the recorded one. */
  const key = '/api/unauthorized/list?period=month&once=1&grain=auto';
  const list = ans(key);
  const rowsIn = list.rows || list;
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('unauthorized');
  const o = await outline(p.page);
  const m = await p.page.evaluate(() => ({
    hero: !!document.querySelector('.m-stat.hero'),
    marks: [...document.querySelectorAll('.m-deck > .m-rows .m-row')].map((r) => `${r.dataset.ch || '-'}|${r.querySelector('.k span').textContent.split(' · ').pop()}`),
    lede: document.querySelector('.m-lede b')?.textContent,
  }));
  check('00 heads the statement, and the coverage note sits directly under the claim it qualifies',
    o[0] === 'head:At a glance' && o[1] === 'statement' && o[2] === 'm-stale' && o[3] === 'tiles', o.join(' → '));
  check('the verdict tiles carry no hero: the statement’s figure is the headline (ruling 7)', !m.hero);
  const src = { cabman: 'CABMAN DT' };
  check('each row is marked with its provider — CABMAN, or FMS for both of FMS’s counts — and still names it',
    m.marks.length === Math.min(40, rowsIn.length)
      && m.marks.every((x) => { const [ch, label] = x.split('|'); return (/CABMAN/i.test(label) ? ch === 'cabman' : /FMS/i.test(label) ? ch === 'fms' : ch === '-'); }),
    m.marks.slice(0, 4).join(' '));
  check('a list of forty says nothing about being cut (it is not)',
    await p.page.evaluate(() => !/most recent of/.test(document.querySelector('.m-deck').textContent)));
  await p.close();
  const more = Array.from({ length: 55 }, (_, i) => ({ ...rowsIn[i % rowsIn.length] }));
  const q2 = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer(key, more) });
  await q2.open('unauthorized');
  const cutLine = await q2.page.evaluate(() => [...document.querySelectorAll('.m-deck > .m-cap')].map((x) => x.textContent).find((t) => /most recent/.test(t)));
  check('fifty-five rows drawn as forty say which forty, of how many', cutLine === 'The 40 most recent of 55 journeys.', String(cutLine));
  await q2.close();
}

console.log('\n4.9 · Sources: 00, one row per source in the desktop’s words, and a reason never cut');
/* Rewritten 2026-12-25 with the screen: one row per RUN, "uber_fleet ·
   ecosine", "partial", and OK for a feed that had been silent a fortnight.
   REVERSION (run that day): `coverage` not passed to sourceStates() -> the
   check on the feed that stopped fails. */
{
  const key = '/api/status';
  const st = ans(key);
  const long = 'something the portal had never said before: it rotated and wants the whole form filled in again '
    + 'before it hands anything back to anybody who asks';
  const { sourceStates, STATE_WORD } = await import('../api/public/source_health.js');
  /* Uber given an error no phrase covers; the hotel’s newest trip five days old. */
  const withErr = st.map((r) => (r.source === 'uber' ? { ...r, status: 'error', error: long, failed_windows: [] } : r));
  const now = Date.parse(fixture.at);
  const ago = (h) => new Date(now - h * 36e5).toISOString();
  const cov = { trips: [{ platform: 'hotel', to_ts: ago(5 * 24) }, { platform: 'uber', to_ts: ago(1) }], telemetry: [{ source: 'cabman', last_poll: ago(0.2) }] };
  const both = withAnswer(key, withErr);
  both.answers['/api/coverage'] = { status: 200, type: 'application/json', body: JSON.stringify(cov) };
  const p = await phonePage(browser, { skin: 'arkiv', fixture: both });
  await p.open('sources');
  const o = (await outline(p.page)).filter((x) => x !== 'ak-applies');
  const m = await p.page.evaluate(() => [...document.querySelectorAll('.m-deck > .m-rows .m-row')].map((r) => ({
    t: r.querySelector('.k b').textContent, sub: r.querySelector('.k span').textContent, v: r.querySelector('.v b').textContent, ch: r.dataset.ch || null,
    wrap: r.classList.contains('wrapsub'), h: r.querySelector('.k span').scrollWidth <= r.querySelector('.k span').clientWidth + 1 })));
  const want = sourceStates(withErr, cov, now);
  check('00 heads the statement, then every source as a section',
    JSON.stringify(o.slice(0, 4)) === JSON.stringify(['head:At a glance', 'statement', 'head:Every source', 'm-rows']), o.join(' → '));
  check('one row per source, the same states and the same words as the desktop, the worst first', JSON.stringify(m.map((x) => [x.t, x.v])) === JSON.stringify(want.map((x) => [x.label, STATE_WORD[x.state]])), JSON.stringify([m.map((x) => [x.t, x.v]), want.map((x) => [x.label, x.state])]));
  const hot = m.find((x) => x.t === 'Hotel');
  check('a feed whose newest row is five days old is down, though its runs finish', hot?.v === 'Down' && /no new trips arrive/.test(hot.sub), JSON.stringify(hot));
  const e = m.find((x) => x.t === 'Uber');
  check('a reason nothing here has a phrase for is printed whole, and wraps rather than being cut', e && e.sub.startsWith(long) && e.wrap && e.h, JSON.stringify(e));
  check('no code name on the screen', !m.some((x) => /_|\bpartial\b|\berror\b|ecosine|egari/.test(`${x.t} ${x.v}`)), JSON.stringify(m.map((x) => x.t)));
  const { channelKey } = await import('../api/public/tokens.js');
  const bySrc = want.map((x) => channelKey(x.source));
  check('a source that is one of the six channels is marked with it; any other by nothing', JSON.stringify(m.map((x) => x.ch)) === JSON.stringify(bySrc) && bySrc.some((x) => x === null), m.map((x) => `${x.t}:${x.ch}`).join(' '));
  await p.close();
}

console.log('\n4.10 · Corporate: what hotels owe leads, a Gross Profit only where a real cost exists, reasons in place of dashes');
{
  /* Until 2026-12-25 the hero was "Kept on the channel": the fares less a
     "cost" that is the same figure filed twice. It is what is still owed, as
     of today, from the answer Hotels owed prints. */
  const key = '/api/corporate/summary?period=month&grain=auto';
  const s = ans(key); const owed = ans('/api/settlement/receivables?period=month&grain=auto').groups;
  const tiles = (pg) => pg.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.m-stat')]
    .map((t) => [t.querySelector('.l').textContent, { v: t.querySelector('.n').textContent,
      s: t.querySelector('.s')?.textContent || null, hero: t.classList.contains('hero'),
      na: t.querySelector('.n').hasAttribute('data-absent') }])));
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('corporate');
  const o = await outline(p.page);
  const t = await tiles(p);
  check('00 heads the statement, then the tiles, then By hotel',
    JSON.stringify(o.slice(0, 4)) === JSON.stringify(['head:At a glance', 'statement', 'glance', 'sec:By hotel']), o.join(' → '));
  const hotel = owed.find((g) => g.key === 'on_account').balance; const staff = owed.find((g) => g.key === 'salary').balance;
  check(`the hero is what hotels and companies owe today: ${moneyOf(hotel)}`,
    t['Owed by hotels, today']?.v === moneyOf(hotel) && t['Owed by hotels, today'].hero, JSON.stringify(t['Owed by hotels, today']));
  check(`…with staff salaries apart, ${moneyOf(staff)}`, t['Owed from staff salaries, today']?.v === moneyOf(staff), JSON.stringify(t));
  check('no real cost filed: Gross Profit is absent WITH the reason, and nothing says "kept" or what a driver was paid',
    t['Gross Profit']?.na && /files the price of the ride as its cost/.test(t['Gross Profit'].v)
      && !/Kept|driver was paid/.test(await p.page.evaluate(() => document.querySelector('.m-deck').textContent)), JSON.stringify(t['Gross Profit']));
  await p.close();
  /* A window with a real cost, and no priced distance or measured drive to
     the pickup: the profit prints, and every empty tile says why. */
  const other = { ...s, has_cost: true, cost: 60, costed_revenue: 100, costed_bookings: 1, gross_profit: 40, cost_absent_reason: null,
    revenue_per_km: null, deadhead_km: null, deadhead_ratio_pct: null };
  const q2 = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer(key, other) });
  await q2.open('corporate');
  const u = await tiles(q2);
  check('a real cost filed: Gross Profit is the server’s figure', u['Gross Profit']?.v === moneyOf(40) && !u['Gross Profit'].na, JSON.stringify(u['Gross Profit']));
  check('…Revenue per km and Empty km to pickup say why they have no figure',
    u['Revenue per km']?.v === 'no booking here has a fare and a distance'
      && u['Empty km to pickup']?.v === 'no booking here says where the driver set off', JSON.stringify([u['Revenue per km'], u['Empty km to pickup']]));
  await q2.close();
  const gone = { ...fixture, answers: { ...fixture.answers } };
  delete gone.answers[key];
  const q3 = await phonePage(browser, { skin: 'arkiv', fixture: gone });
  await q3.open('corporate');
  const said = await q3.page.evaluate(() => document.querySelector('.m-deck').textContent);
  check('a summary that did not load says so — never "No hotel booking in this window"',
    /Could not load this/.test(said) && !/No hotel booking/.test(said), said.slice(0, 100));
  await q3.close();
}

console.log('\n4.11 · Automated findings: 00, the counts as tiles with no hero, then problems before strengths');
{
  /* Distinct findings, in the desktop's own words (findingwords.js): this
     screen said "230 of 336 claims held up", 28 findings counted nightly.
     REVERSION: `d.confirmed` in place of `n.confirmed` fails the second line. */
  const d = ans(Object.keys(fixture.answers).find((k) => k.startsWith('/api/analyst/findings?'))) || CLAIMS;
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('analyst');
  const o = await outline(p.page);
  const m = await p.page.evaluate(() => ({
    hero: !!document.querySelector('.m-stat.hero'), claim: document.querySelector('.m-lede h2, .m-lede .m-claim, .m-lede')?.textContent || '',
    claims: [...document.querySelectorAll('.m-finding .ak-claim')].map((b) => b.textContent), text: document.querySelector('.m-deck').innerText,
  }));
  check('00 heads the statement, then the tiles, then Problems, then Strengths',
    JSON.stringify(o.filter((x) => x !== 'ak-applies' && x !== 'card:').slice(0, 5)) === JSON.stringify(['head:At a glance', 'statement', 'tiles', 'sec:Problems', 'sec:Strengths']), o.join(' → '));
  check('the statement counts distinct findings, and the tiles carry no hero', m.text.includes(`${d.distinct.confirmed} findings are confirmed by the data.`) && !m.hero, m.claim);
  const ok = d.claims.filter((f) => f.verdict === 'confirmed' && !f.not_comparable);
  check(`every confirmed finding is one card, in a plain sentence (${ok.length})`, m.claims.length === ok.length
    && m.claims[0] === 'Bolt bookings are cancelled more often' && !/_pct|p [<=]|segment/.test(m.text), JSON.stringify(m.claims));
  check('…the gap in points, the advice marked as not checked, the one that is not comparable said', /51\.1% against 9\.2%: \+41\.9 points/.test(m.text)
    && /Suggested by the model, not checked:/.test(m.text) && /1 more claim is not counted: it sets bookings beside something that is not a booking\./.test(m.text), m.text.slice(0, 600));
  await p.close();
}

console.log('\n4.12 · Credentials: the paste in the redesign’s forms, reasons whole, "Stored" as good news');
{
  const why = 'fleethub answered 403 — forbidden by the authentication server; the cookie was issued for another '
    + 'organisation, so it cannot read this fleet';
  const answer = { proposals: [
    { key: 'UBER_WEB_COOKIE_EGARI', provider: 'uber', fleet: 'egari', verdict: 'refused', detail: why },
    { key: 'BOLT_CLIENT_ID', provider: 'bolt', fleet: 'ecosine', verdict: 'pass', detail: 'accepted' }], applied: [] };
  const p = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer('/api/settings/paste', answer) });
  await p.open('credentials');
  const before = await p.page.evaluate(() => {
    const b = document.querySelector('.m-card button');
    const t = document.querySelector('.m-card textarea');
    return { btn: `${b.className}|${Math.round(b.getBoundingClientRect().height)}|${Math.round(b.getBoundingClientRect().width)}`,
      inline: b.getAttribute('style'), ta: t.className, taStyle: t.getAttribute('style') };
  });
  check('Read and test is the primary .m-btn, full width and 48px — not a 40px chip',
    /^m-btn primary\|48\|3\d\d$/.test(before.btn) && !before.inline, JSON.stringify(before));
  check('…under a square paste box in the redesign’s form', before.ta === 'ak-paste' && !before.taStyle, JSON.stringify(before));
  await p.page.fill('.m-card textarea', 'cookie: a-long-enough-fake-value-for-the-test=1');
  await p.page.click('.m-card button');
  /* Waited for by what it draws, not by a quiet network alone: api() has an
     await of its own before the POST leaves, and on a loaded machine the
     harness's settle() found the network idle before the request existed
     (measured once: the "Stored" line read as absent, on a run whose change
     was a stylesheet this screen does not use). */
  await p.page.waitForSelector('.m-deck .m-rows .m-row', { timeout: 10000 }).catch(() => {});
  await p.settle();
  const after = await p.page.evaluate(() => ({
    rows: [...document.querySelectorAll('.m-deck .m-rows .m-row')].map((r) => ({ cls: r.className,
      sub: r.querySelector('.k span').textContent, fits: r.querySelector('.k span').scrollWidth <= r.querySelector('.k span').clientWidth + 1 })),
    go: (() => { const g = [...document.querySelectorAll('.m-deck button')].find((b) => /^Apply the/.test(b.textContent));
      return g ? `${g.className}|${Math.round(g.getBoundingClientRect().height)}` : null; })(),
  }));
  check('each provider’s reason is printed whole, never cut at the end of a line',
    after.rows[0] && after.rows[0].sub.endsWith(why) && /wrapsub/.test(after.rows[0].cls) && after.rows[0].fits, JSON.stringify(after.rows[0]));
  check('…refused is a solid red dot, accepted a green one', /t-critical/.test(after.rows[0]?.cls) && /t-good/.test(after.rows[1]?.cls),
    after.rows.map((r) => r.cls).join(' '));
  check('"Apply the 1 that were accepted" is the primary button, 48px', after.go === 'm-btn primary|48', String(after.go));
  await p.close();
  const s = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer('/api/settings/paste', { ...answer, applied: ['BOLT_CLIENT_ID'] }) });
  await s.open('credentials');
  await s.page.fill('.m-card textarea', 'cookie: a-long-enough-fake-value-for-the-test=1');
  await s.page.click('.m-card button');
  await s.page.waitForSelector('.m-deck .m-stale', { timeout: 10000 }).catch(() => {});
  await s.settle();
  const stored = await s.page.evaluate(() => { const e = document.querySelector('.m-stale');
    return e ? { t: e.textContent, cls: e.className, dot: getComputedStyle(e, '::before').backgroundColor } : null; });
  check('"Stored …" is marked as the good news it is — a green dot, not the staleness bar’s warning',
    stored && /^Stored BOLT_CLIENT_ID/.test(stored.t) && /ak-ok/.test(stored.cls) && stored.dot === 'rgb(0, 126, 68)', JSON.stringify(stored));
  await s.close();
}

console.log('\n4.13 · Where cars wait: 00, the median wait the hero, the Where/When switch and its two lists');
{
  const opt = ans('/api/optimise?period=month&grain=auto');
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('optimise');
  const o = await outline(p.page);
  const m = await p.page.evaluate(() => ({
    hero: `${document.querySelector('.m-stat.hero .l')?.textContent}|${document.querySelector('.m-stat.hero .n')?.textContent}`,
    three: !!document.querySelector('.m-stats.three'),
    cards: [...document.querySelectorAll('.m-card > h2')].map((h) => h.textContent),
  }));
  check('00 heads the statement, then the tiles, then the Where/When switch and its sections',
    JSON.stringify(o.slice(0, 4)) === JSON.stringify(['head:At a glance', 'statement', 'glance', 'div']), o.join(' → '));
  /* The desktop page's names and its lead (side stage, 2026-12-25).
     REVERSION (run that day, with m/screens.js of baff321 back): "Idle hours"
     leads, and this check, the next and the one under When fail. */
  check(`the hero is the median wait, ${opt.median_wait_overall} min as /api/optimise answered, two columns under it`,
    m.hero === `Median wait between trips|${opt.median_wait_overall} min` && !m.three, JSON.stringify(m));
  check('Where comes first: the longest waits', m.cards.join(' | ') === 'Longest waits, by area and hour', m.cards.join(' | '));
  await p.page.evaluate(() => [...document.querySelectorAll('.m-deck button')].find((b) => b.textContent.trim() === 'When').click());
  await p.settle();
  const two = await p.page.evaluate(() => [...document.querySelectorAll('.m-card > h2')].map((h) => h.textContent).join(' | '));
  check('When: the best hours to be online, and the weakest', two === 'Best hours to be online | Weakest hours with drivers online', two);
  await p.close();
}

console.log('\n4.14 · Every trip: 00 over the count, channel marks, and a pager that brings the reader back up');
{
  const d = ans('/api/trips/list?period=month&limit=40&offset=0&grain=auto');
  const { channelKey } = await import('../api/public/tokens.js');
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('trips');
  const m = await p.page.evaluate(() => ({
    order: [...document.querySelectorAll('.m-deck > div:last-of-type > *')].map((k) => k.className.split(' ')[0]).slice(0, 3),
    claim: document.querySelector('.m-lede b')?.textContent,
    marks: [...document.querySelectorAll('.m-deck .m-rows .m-row')].map((r) => r.dataset.ch || null),
  }));
  check('the search and the kind first, then 00 over the count', JSON.stringify(m.order) === JSON.stringify(['sechd', 'm-lede', 'm-rows']),
    JSON.stringify(m.order));
  check(`…whose figure is /api/trips/list’s total (${f0(d.total)})`, m.claim === `${f0(d.total)} bookings`, m.claim);
  check('each booking carries its channel’s mark', m.marks.length === d.rows.length
    && d.rows.every((r, i) => m.marks[i] === channelKey(String(r.platform || ''))), JSON.stringify(m.marks.slice(0, 5)));
  await p.close();
  /* The pager. A page the reader has already seen comes back from the
     stale-while-revalidate store at once (data.js api()), so the skeleton and
     the new rows land in one task and nothing clamps the scroll — which is
     when the old window.scrollTo() left the reader at the foot of the rows
     they had asked to see from the top. So: page 2, then back to page 1. */
  const page2 = { ...d, offset: 40, truncated: false };
  const q2 = await phonePage(browser, { skin: 'arkiv',
    fixture: withAnswer('/api/trips/list?period=month&limit=40&offset=40&grain=auto', page2) });
  await q2.open('trips');
  if (d.truncated) {
    await q2.page.click('.m-deck .m-seg:last-of-type button:has-text("Older")');
    await q2.settle();
    await q2.page.evaluate(() => { const k = document.querySelector('.m-deck'); k.style.scrollBehavior = 'auto'; k.scrollTop = 99999; });
    const down = await q2.page.evaluate(() => document.querySelector('.m-deck').scrollTop);
    await q2.page.click('.m-deck .m-seg:last-of-type button:has-text("Newer")');
    await q2.page.waitForTimeout(400);
    const up = await q2.page.evaluate(() => document.querySelector('.m-deck').scrollTop);
    check('the pager brings the reader back to the top of the rows it drew (the deck scrolls, not the window)',
      down > 200 && up < 5, `${down} → ${up}`);
  } else check('the recording holds more than one page of trips', false, 'd.truncated is false: the pager cannot be tested');
  await q2.close();
}

console.log('\n4.15 · Online time: the call list’s 00 from what /api/online-time already answers; the list itself unchanged');
{
  /* The day is the recording's own: a date typed here broke at every re-record. */
  const key = Object.keys(fixture.answers).find((k) => k.startsWith('/api/online-time?'));
  const d = ans(key);
  const t = d.totals;
  const { timeStr } = await import('../api/public/ui.js');
  const { GREY } = { GREY: await import('../api/public/onlinetime.js').then((m) => m.GREY).catch(() => null) };
  const tileOf = (pg) => pg.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.m-stat')]
    .map((x) => [x.querySelector('.l').textContent, { v: x.querySelector('.n').textContent, s: x.querySelector('.s')?.textContent || null }])));
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('online-time/all');
  const o = await outline(p.page);
  const tl = await tileOf(p);
  /* The two pages of Late starts are a press apart since 2026-12-30 (OPS), so
     their switch stands over the pickers. */
  check('the switch, the pickers and the filter stay first; then 00, the statement, the tiles',
    o.filter((x) => x !== 'ak-applies').slice(0, 2).join() === 'm-seg,div' && o.includes('m-stack'), o.join(' → '));
  const inBody = await p.page.evaluate(() => [...document.querySelectorAll('.m-deck > div:last-of-type > *')].map((k) => k.className.split(' ')[0]));
  check('…in the call list’s own body: 00, the statement, the tiles, before the list',
    JSON.stringify(inBody.slice(0, 3)) === JSON.stringify(['sechd', 'm-lede', 'm-stats']), inBody.join(' → '));
  check('who came online after the start is the statement’s figure and is not repeated as a tile (ruling 7)',
    !Object.keys(tl).some((k) => /after/i.test(k)), Object.keys(tl).join(', '));
  /* Not "late" (side stage, 2026-12-25): one start time is applied to every
     driver, and no driver's own shift is recorded. */
  const lede = await p.page.evaluate(() => document.querySelector('.m-lede').textContent);
  /* An answer recorded before the start time judges nobody (second reading, 2026-12-26). */
  const early = new Date(Date.parse(fixture.at) + 4 * 36e5).toISOString().slice(11, 16) < '06:00';
  check('the statement says what is known, and never "late"', early ? /^It is not 06:00 yet, so nobody can be late/.test(lede)
    : new RegExp(t.late ? `(^|\\D)${t.late} drivers? came online after 06:00` : 'Nobody came online after 06:00').test(lede) && !/late|chase/i.test(lede), lede);
  check(`Started on time: ${t.on_time}, and ${t.on_time_by_trip} of them known from a booking — /api/online-time’s own totals`,
    tl['Started on time']?.v === f0(t.on_time) && (!t.on_time_by_trip || (tl['Started on time']?.s || '').includes(`${f0(t.on_time_by_trip)} of them known from a booking`)),
    JSON.stringify(tl['Started on time']));
  const groups = await p.page.evaluate(() => { const c = [...document.querySelectorAll('.m-card')].find((x) => /Every driver, counted once/.test(x.querySelector('h2')?.textContent || ''));
    return c ? { rows: [...c.querySelectorAll('.m-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()), txt: c.textContent } : null; });
  check('Not judged: the figure, and each reason a line of its own under "Every driver, counted once"',
    tl['Not judged']?.v === f0(t.unjudged) && Object.entries(t.unjudged_by_basis).filter(([, v]) => v > 0)
      .every(([b, v]) => groups?.rows.some((r) => r.startsWith(`Not judged: ${GREY[b]}`) && r.endsWith(f0(v)))), JSON.stringify([tl['Not judged'], groups]));
  check('…with how many of them took a booking anyway', !t.unjudged_but_worked || groups.txt.includes(`${f0(t.unjudged_but_worked)} not judged did take a booking`), groups?.txt.slice(-200));
  const tb = tl['Took a booking today'] || tl['Took a booking on this day'];
  check(`Took a booking: ${t.worked ?? t.drove} of the ${t.people - (t.cannot_earn || 0)} who could work`,
    tb?.v === f0(t.worked ?? t.drove) && (tb?.s || '').startsWith(`of ${f0(t.people - (t.cannot_earn || 0))} who could work`), JSON.stringify(tl));
  const said = await p.page.evaluate(() => document.querySelector('.m-deck').textContent);
  const OT = await import('../api/public/onlinetime.js');
  check('the drivers no check has reached are said, in the full page’s own sentence', !t.not_asked || said.includes(OT.notCheckedLine(d)), OT.notCheckedLine(d));
  check('…and when Uber was last read', said.includes(`It was last read at ${timeStr(d.feed.last_run_at)}.`));
  /* One minute in hours and in words, on both builds. */
  check('751 minutes reads 12 h 31 min', OT.spanWords(751) === '12 h 31 min' && OT.spanWords(60) === '1 h' && OT.spanWords(59.6) === '1 h' && OT.spanWords(12) === '12 min',
    [751, 60, 59.6, 12].map(OT.spanWords).join(' | '));
  {
    /* The fixture's day has nobody after 06:00, so two rows are given a time:
       18:31, the audit's own case, and 06:12. */
    const rs = d.rows.map((r, i) => (i > 1 ? r : { ...r, name: `Test Driver ${i ? 'Two' : 'One'}`, late: true, judged_by: 'online', online_basis: 'reported',
      online_local: i ? '06:12' : '18:31', online_minute: i ? 372 : 1111, minutes_late: i ? 12 : 751, plate_basis: i ? 'held that day' : 'the car Uber lists for this driver — not a car anybody saw them in on this day' }));
    const l = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer(key, { ...d, rows: rs, totals: { ...t, late: 2 } }) });
    await l.open('online-time/all');
    const list = await l.page.evaluate(() => [...document.querySelectorAll('.m-deck > div:last-of-type .m-row')].slice(0, 2).map((r) => r.textContent.replace(/\s+/g, ' ')));
    const head = await l.page.evaluate(() => document.querySelector('.m-lede').textContent);
    check('the call list says how long after, in hours and in words, the longest first', /Test Driver One.*18:31.*12 h 31 min after 06:00/.test(list[0]) && /Test Driver Two.*06:12.*12 min after 06:00/.test(list[1])
      && /2 drivers came online after 06:00/.test(head) && !/late\b|\+751/i.test(list.join(' ')), JSON.stringify([head, list]));
    check('a car nobody saw the driver in says (probable); one they held does not', /\(probable\)/.test(list[0]) && !/\(probable\)/.test(list[1]), JSON.stringify(list));
    await l.close();
  }
  await p.page.click('.m-seg button[data-id="all"]');
  await p.settle();
  // The call list only — the "Online by hour" card under it has a link row of its own.
  const calls = await p.page.evaluate(() => [...document.querySelectorAll('.m-deck .m-rows a.m-row')]
    .filter((a) => !a.closest('section')).map((a) => a.getAttribute('href')));
  check('the call list is still one tel: link per driver with a phone', calls.length > 0 && calls.every((h) => /^tel:\+?\d+$/.test(h)),
    calls.slice(0, 3).join(' '));
  await p.close();
  /* No readable start time: nothing is judged, and the tiles say so. */
  const q2 = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer(key, { ...d, expected_start: null, start_why: 'The start time could not be read.' }) });
  await q2.open('online-time/all');
  const u = await tileOf(q2);
  check('with no start time, Started on time is absent WITH the reason, never a zero',
    u['Started on time']?.v === 'no start time to judge against', JSON.stringify(u['Started on time']));
  await q2.close();

  /* UBER ONLINE BY THE HOUR (2026-10-14), under the call list for the same day. */
  const HK = Object.keys(fixture.answers).find((k) => k.startsWith('/api/online/hours?'));
  const oh = ans(HK);
  const ph = await phonePage(browser, { skin: 'arkiv', fixture });
  await ph.open('online-time/all');
  const card = await ph.page.evaluate(() => {
    const c = [...document.querySelectorAll('.m-deck section .m-card')].find((x) => x.querySelector('h2')?.textContent === 'Online Hours');
    return c && { spark: !!c.querySelector('svg'), rows: Object.fromEntries([...c.querySelectorAll('.m-row')]
      .map((r) => [r.querySelector('.k b')?.textContent, { v: r.querySelector('.v b')?.textContent, href: r.getAttribute('href') }])) };
  });
  check('the day\u2019s hours: a card under the call list, the hours drawn', card && card.spark, JSON.stringify(card));
  check(`…the busiest hour as /api/online/hours answers it (${String(oh.totals.peak_hour).padStart(2, '0')}:00)`,
    card?.rows['Peak hour']?.v === `${String(oh.totals.peak_hour).padStart(2, '0')}:00`, JSON.stringify(card?.rows['Peak hour']));
  check('…and the way to every driver\u2019s hours on that day', card?.rows['Every hour, every driver']?.href === `#online-hours/${oh.day || HK.match(/day=([\d-]+)/)[1]}`,
    JSON.stringify(card?.rows['Every hour, every driver']));
  await ph.close();
  const lostH = { ...fixture, answers: { ...fixture.answers } };
  delete lostH.answers[HK];
  const lh = await phonePage(browser, { skin: 'arkiv', fixture: lostH });
  await lh.open('online-time/all');
  check('hours that cannot be fetched say so in their own card',
    await lh.page.evaluate(() => /The hours could not be fetched/.test(document.querySelector('.m-deck section')?.textContent || '')));
  await lh.close();
}

console.log('\n4.16 · To the bank: 00, marks and swatches, and what the register cannot say gathered into †');
{
  const reg = ans('/api/finance/payouts');
  const rec = ans('/api/finance/payouts/reconcile');
  const total = reg.payouts.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const { channelKey } = await import('../api/public/tokens.js');
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('payouts');
  const o = (await outline(p.page)).filter((x) => x !== 'ak-applies');
  const m = await p.page.evaluate(() => ({
    lede: document.querySelector('.m-lede')?.textContent || '',
    since: [...document.querySelectorAll('.m-deck > .m-cap')].map((c) => c.textContent).find((x) => /^On record since/.test(x)) || '',
    wires: [...document.querySelectorAll('.m-card')].find((c) => c.querySelector(':scope > h2')?.textContent === 'Received against expected')
      ?.querySelectorAll('.m-row') || [],
    marks: [...([...document.querySelectorAll('.m-card')].find((c) => c.querySelector(':scope > h2')?.textContent === 'Received against expected')
      ?.querySelectorAll('.m-row') || [])].map((r) => r.dataset.ch || null),
    sw: [...([...document.querySelectorAll('.m-card')].find((c) => c.querySelector(':scope > h2')?.textContent === 'What each platform publishes')
      ?.querySelectorAll('.m-row .k b') || [])].map((b) => b.querySelector('.sw')?.className || null),
    unasked: !![...document.querySelectorAll('.m-card > h2')].find((h) => h.textContent === 'Uber statement days not collected'),
    cells: [...document.querySelectorAll('.absence .absb-cell')].map((c) => ({ label: c.querySelector('.absb-lab').textContent,
      fig: c.querySelector('.absb-fig').textContent, why: c.querySelector('.absb-why')?.textContent })),
  }));
  check('00 heads the last wire’s statement and the register’s tiles; † closes the screen before the footer',
    o[0] === 'head:At a glance' && o[1] === 'statement' && o[2] === 'glance' && o[o.length - 2] === 'absence' && o[o.length - 1] === 'foot',
    o.join(' → '));
  /* The last payout DAY leads since 2026-12-25: the screen led with one Bolt
     transfer of the day on which Uber paid forty times as much. */
  const lastDay = reg.payouts.map((r) => String(r.paid_on).slice(0, 10)).sort().pop();
  const paid = reg.payouts.filter((r) => String(r.paid_on).slice(0, 10) === lastDay).reduce((a, r) => a + (Number(r.amount) || 0), 0);
  check(`the lede is the whole last payout day, ${moneyOf(paid)}`, m.lede.startsWith(`${moneyOf(paid)} on `), m.lede);
  check(`…and everything on record is one line, ${moneyOf(total)} (every settlement summed)`, m.since.includes(moneyOf(total)) && m.since.includes(`${reg.payouts.length} settlements`), m.since);
  check('every transfer carries its channel’s mark', m.marks.length > 0
    && reg.payouts.slice(0, 25).every((r, i) => m.marks[i] === channelKey(String(r.platform || ''))), JSON.stringify(m.marks));
  check('every platform carries its swatch', m.sw.length === reg.coverage.length
    && reg.coverage.every((cv, i) => m.sw[i] === `sw ch-${channelKey(cv.platform)}`), JSON.stringify(m.sw));
  const uncompared = rec.rows.filter((r) => r.calculated == null).length;
  const unasked = rec.unchecked.filter((u) => u.count).reduce((a, u) => a + u.count, 0);
  const notCompared = m.cells.filter((c) => /^Cannot be checked/.test(c.label));
  check(`† the transfers with nothing to compare against (${uncompared}), each reason once, and never as a zero, said once in the label`,
    notCompared.reduce((a, c) => a + Number(c.fig), 0) === uncompared
      && notCompared.every((c) => /\.$/.test(c.why) && !/difference of zero/.test(c.why)), JSON.stringify(notCompared.map((c) => [c.label, c.fig])));
  check('…each kind labelled with its platform, so no two cells read as one figure printed twice',
    notCompared.every((c) => / \u2014 \S/.test(c.label)) && new Set(notCompared.map((c) => c.label)).size === notCompared.length,
    notCompared.map((c) => c.label).join(' | '));
  check(`† the days nobody has asked Uber about (${unasked}), in place of their own card`,
    m.cells.some((c) => c.label === 'Uber statement days not collected' && c.fig === f0(unasked)
      && c.why.startsWith(`No Uber statement is held for ${f0(unasked)} days`)) && !m.unasked, JSON.stringify(m.cells.map((c) => c.label)));
  await p.close();
}

console.log('\n4.17 · Cash handed in: the same five steps, square fields, and every state line saying how much it matters');
{
  /* THE ONE SCREEN THAT WRITES, driven end to end with the two
     POSTs answered here (never a server): the receipt, then the entry — its
     dry run on "Check it" and its commit on "Record the deposit". Synthetic
     words throughout; the person searched for is the recording's first, by
     reference, never by name. */
  const SENT = 'The server’s own sentence about this entry, quoted (synthetic).';
  const REFUSED = 'A synthetic refusal, where the server’s own words would stand.';
  const who = ans('/api/ledger/people').people.find((x) => x.name).name.slice(0, 2);
  const run = async (skin, { theme = 'light', refuse = false } = {}) => {
    const p = await phonePage(browser, { skin, theme, fixture });
    const { page } = p;
    const posts = [];
    await page.route('**/api/ledger/receipt*', (r) => { posts.push(['receipt', new URL(r.request().url()).search]);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sha256: 'f'.repeat(64) }) }); });
    await page.route('**/api/ledger/entry', (r) => {
      const b = JSON.parse(r.request().postData()); posts.push(['entry', b]);
      return refuse && !b.dry_run
        ? r.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ ok: false, refused: [REFUSED] }) })
        : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, sentence: SENT }) });
    });
    await p.open('deposits');
    const note = (i) => page.evaluate((k) => {
      const tok = (v) => { const d = document.createElement('i'); d.style.color = `var(${v})`; document.body.append(d);
        const c = getComputedStyle(d).color; d.remove(); return c; };
      const n = document.querySelectorAll('.m-form .m-card')[k].querySelector('.m-fieldnote');
      const b = getComputedStyle(n, '::before');
      return { t: n.textContent, tone: n.dataset.tone || '', ink: getComputedStyle(n).color === tok('--ink'),
        hollow: parseFloat(b.borderTopWidth) > 0 && b.backgroundColor === 'rgba(0, 0, 0, 0)' && b.borderTopColor === tok('--sem-neg'),
        solidNeg: b.backgroundColor === tok('--sem-neg'), good: b.backgroundColor === tok('--sem-pos'),
        dot: b.content !== 'none' && b.display !== 'none' && b.width === '8px' };
    }, i);
    const out = { posts, states: [] };
    out.heads = await page.evaluate(() => [...document.querySelectorAll('.m-deck .m-card > h2')].map((h) => ({
      t: h.textContent, idx: getComputedStyle(h, '::before').content })));
    const btns = () => page.locator('.m-form .m-card button.m-btn');
    await btns().first().click(); out.states.push(await note(4));                 // nothing chosen
    await page.locator('.m-deck .m-chip').nth(2).click();
    await page.locator('.m-deck .m-search input').focus();
    out.ring = await page.evaluate(() => { const i = document.querySelector('.m-deck .m-search input');
      return { input: getComputedStyle(i).outlineStyle, box: `${getComputedStyle(i.parentElement).outlineStyle} ${getComputedStyle(i.parentElement).outlineWidth}` }; });
    await page.locator('.m-deck .m-search input').fill(who);
    await page.waitForSelector('.m-pick');
    out.picks = await page.evaluate(() => [...document.querySelectorAll('.m-pick')].map((b) => ({
      h: b.getBoundingClientRect().height, r: getComputedStyle(b).borderTopLeftRadius })));
    await page.locator('.m-pick').first().click();
    await page.locator('.m-amount').fill('12.345'); out.states.push(await note(2));  // not money
    await btns().first().click(); out.states.push(await note(4));                 // amount missing
    await page.locator('.m-amount').fill('1,250.00'); out.states.push(await note(2)); // the echo
    const png = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 480;
      const g = c.getContext('2d'); g.fillStyle = '#ddd'; g.fillRect(0, 0, 320, 480); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
    await page.locator('.m-file').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: png });
    await page.waitForFunction(() => /KB/.test(document.querySelectorAll('.m-form .m-card')[3].querySelector('.m-fieldnote').textContent));
    await page.locator('.m-form input[type=text].m-noteinput').fill('Counted at the car');
    await btns().first().click();
    await page.waitForFunction(() => document.querySelector('.m-sentence').style.display !== 'none');
    out.states.push(await note(4));                                               // checked, not recorded
    out.form = await page.evaluate(() => {
      const tok = (v) => { const d = document.createElement('i'); d.style.color = `var(${v})`; document.body.append(d);
        const c = getComputedStyle(d).color; d.remove(); return c; };
      const box = (s) => { const e = document.querySelector(s); const cs = getComputedStyle(e);
        return { h: Math.round(e.getBoundingClientRect().height), r: cs.borderTopLeftRadius, bg: cs.backgroundColor }; };
      return {
        chips: [...document.querySelectorAll('.m-deck .m-supervisors .m-chip')].map((c) => Math.round(c.getBoundingClientRect().height)),
        amount: box('.m-amount'), note: box('.m-form input[type=text].m-noteinput'), day: box('.m-form input[type=date]'), file: box('.m-file'), picked: box('.m-picked'),
        shot: box('.m-shot'), sentence: { ...box('.m-sentence'), rule: getComputedStyle(document.querySelector('.m-sentence')).borderLeft },
        check: box('.m-form .m-btn:not(.primary)'), save: box('.m-form .m-btn.primary'),
        saveInk: getComputedStyle(document.querySelector('.m-deck .m-btn.primary')).backgroundColor === tok('--ink'),
        ink: tok('--ink'), tones: document.querySelectorAll('#m [data-tone]').length,
      };
    });
    await page.locator('.m-deck .m-btn.primary').click();
    await page.waitForFunction(() => /^(Recorded\.|A synthetic)/.test(document.querySelectorAll('.m-form .m-card')[4].querySelector('.m-fieldnote').textContent));
    out.states.push(await note(4));                                               // recorded, or refused
    out.saveAgain = await page.evaluate(() => !document.querySelector('.m-deck .m-btn.primary').disabled);
    out.anyTone = await page.evaluate(() => document.querySelectorAll('#m [data-tone]').length);
    out.misses = [...p.misses]; out.errors = p.errors.slice();
    await p.close();
    return out;
  };
  /* The Classic screen was removed (2026-12-25). This block used to drive the
     old phone too and hold the new one's POSTs and state lines equal to its;
     with no way left to reach the old screen, the POSTs are held against what
     was typed and what the two routes answered, and the state lines against
     the old screen's words as its last run printed them (base of 2026-12-25,
     the same six lines this check compared). Its "the old phone carries no
     tone anywhere" check went with it. */
  const OLD_STATES = ['Say who is recording this.', 'Digits, and at most two decimals.', 'Enter the amount handed in.',
    'AED 1,250.00', 'Nothing is recorded yet.', 'Recorded.'];
  const a = await run('arkiv');
  const dark = await run('arkiv', { theme: 'dark' });
  const bad = await run('arkiv', { refuse: true });

  /* The drivers holding cash FIRST since 2026-12-25 (a tap fills in the
     driver and the amount): they were the last thing on the screen, under a
     form nobody can start without knowing them. The five steps after them keep
     the order of the handover, under the desktop form's names. */
  check('the cash to collect, then the five steps in the order of the handover, each a ruled section numbered from the deck’s counter',
    a.heads.map((h) => h.t).join('|') === 'Cash to collect|Taken by|Driver|Amount (AED)|Receipt photo|Date and note|Card payments with no driver'
      && a.heads.every((h) => /counter\(arkiv-sec/.test(h.idx)), JSON.stringify(a.heads));
  {
    const person = ans('/api/ledger/people').people.find((x) => x.name);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(fixture.at));
    const body = (i) => { const { dry_run: _, ...b } = a.posts[i]?.[1] || {}; return b; };
    const e = body(1);
    check('…the entry that reaches the server is the one typed: the receipt, the dry run, the commit, the same body both times',
      a.posts.length === 3 && a.posts[0][0] === 'receipt' && !!e.entered_by && a.posts[0][1] === `?by=${encodeURIComponent(e.entered_by)}`
        && a.posts[1][1].dry_run === true && a.posts[2][1].dry_run === false && JSON.stringify(body(2)) === JSON.stringify(e)
        && e.person_id === person.person_id && e.person_name === person.name && e.type_code === 'cash_deposit'
        && e.amount === 1250 && e.settles_via === 'cash' && e.effective_on === day && e.note === 'Counted at the car'
        && e.receipt_sha === 'f'.repeat(64), JSON.stringify([a.posts.length, a.posts[0], Object.keys(e)]));
  }
  check('…and every state line in the old screen’s words', JSON.stringify(a.states.map((s) => s.t)) === JSON.stringify(OLD_STATES),
    JSON.stringify(a.states.map((s) => s.t)));
  const small = [];
  for (const [label, r] of [['light', a], ['dark', dark]]) {
    const f = r.form;
    if (!f.chips.every((h) => h >= 44)) small.push(`${label} chips ${f.chips}`);
    if (f.amount.h < 56) small.push(`${label} amount ${f.amount.h}`);
    ['note', 'file', 'day'].forEach((k) => { if (f[k].h < 44) small.push(`${label} ${k} ${f[k].h}`); });
    ['check', 'save'].forEach((k) => { if (f[k].h < 48) small.push(`${label} ${k} ${f[k].h}`); });
    if (!r.picks.length || !r.picks.every((x) => x.h >= 44)) small.push(`${label} picks ${JSON.stringify(r.picks)}`);
  }
  check('every target a thumb uses is where it was: supervisors and hits 44px, the amount 56px, both buttons 48px, light and dark',
    !small.length, small.join(' | '));
  check('the save is an ink fill in both themes (and the dark ink is not the light one)',
    a.form.saveInk && dark.form.saveInk && a.form.ink !== dark.form.ink, `${a.form.save.bg} ${dark.form.save.bg}`);
  const round = ['amount', 'note', 'file', 'picked', 'shot', 'sentence'].filter((k) => a.form[k].r !== '0px')
    .concat(a.picks.some((x) => x.r !== '0px') ? ['picks'] : []);
  check('every field, hit, the chosen driver, the photograph and the quoted sentence are square',
    !round.length, round.map((k) => `${k} ${(a.form[k] || {}).r || ''}`).join(' | '));
  check('…and the server’s sentence is quoted on a 3px ink rule', /^3px solid/.test(a.form.sentence.rule)
    && a.form.sentence.rule.endsWith(a.form.ink), a.form.sentence.rule);
  const want = ['warn', 'warn', 'warn', '', 'warn', 'ok'];
  check('each state line says how much it matters: unfinished and NOT RECORDED YET hollow, "Recorded." good, an echo nothing',
    JSON.stringify(a.states.map((s) => s.tone)) === JSON.stringify(want)
      && a.states.every((s) => (s.tone === 'warn' ? s.hollow && s.dot : s.tone === 'ok' ? s.good && s.dot : !s.dot)),
    JSON.stringify(a.states.map((s) => [s.t, s.tone, s.hollow, s.good, s.dot])));
  check('…a save the server refused is a SOLID dot — the cash is in hand and the ledger does not say so — with the save offered again',
    bad.states[5].t === REFUSED && bad.states[5].tone === 'crit' && bad.states[5].solidNeg && bad.states[5].dot && bad.saveAgain,
    JSON.stringify(bad.states[5]));
  check('…the words stay ink, never red, whatever the tone', [...a.states, bad.states[5]].filter((s) => s.tone).every((s) => s.ink),
    JSON.stringify(a.states.map((s) => s.ink)));
  check('the search takes the caret’s ring as a box, not a ring drawn inside it', a.ring.input === 'none' && a.ring.box === 'solid 2px',
    JSON.stringify(a.ring));
  /* The list is asked again after a save, past the cache (`_=` and the time). */
  const missed = (r) => r.misses.filter((x) => !/^\/api\/money\/cash-held\?_=\d+$/.test(x));
  check('every API call was answered, and nothing threw', [a, dark, bad].every((r) => !missed(r).length && !r.errors.length),
    JSON.stringify([a, dark, bad].map((r) => [r.misses, r.errors])));
}

console.log('\n4.18 · Driver: 00 over the person, contact first, Bookings the hero, a reason in every empty tile, a failed read that says so');
{
  const DK = '/api/driver/kpis?period=month&id=drv-0&grain=auto';
  const DQ = '/api/driver/quality?period=month&id=drv-0&grain=auto';
  const DS = '/api/driver/standing?period=month&id=drv-0&grain=auto';
  const H = await import('../api/public/ui.js');
  const k = ans(DK);
  /* His money is the statement his own page prints (Stage 5, 2026-12-25), read
     by the same reader: a person, and a statement made by the route's own sum.
     REVERSION: put moneyInTile(k) and its three neighbours back in m/screens.js
     and "the money tiles" fails: they were a second sum of the same dates. */
  const DP = '/api/driver/profile?period=month&id=drv-0&grain=auto', DM = '/api/driver/money-statement?period=month&person=401&grain=auto';
  const { assembleDriver } = await import('../api/where_money_routes.js');
  const S = assembleDriver({ from: '2026-09-01', to: '2026-09-16', today: '2026-09-16', cashDays: [{ day: '2026-09-02', trips: 3, cash: 210.5 }],
    uberDays: [{ fleet: 'ecosine', day: '2026-09-02', fares: 1200, fee: -300.4, cash: 210.5, tips: 12, salik: 8, payout: 709.1, payout_rows: 1 }] });
  const json = (body) => ({ status: 200, type: 'application/json', body: JSON.stringify(body) });
  const DX = '/api/driver/mix?period=month&id=drv-0&grain=auto';
  const base418 = { ...fixture, answers: { ...fixture.answers, [DP]: json({ ...ans(DP), person_id: 401 }), [DM]: json({ person_id: 401, ...S }),
    [DX]: json({ distance: [], product: [], status: [], platform: [], payment: [{ label: 'cash', n: 3, revenue: 210.5 }, { label: 'card', n: 9, revenue: 989.5 }] }) } };
  const st = ans(DS);
  const tilesOf = (page) => page.evaluate(() => [...document.querySelectorAll('.m-deck > .m-stats .m-stat')].map((s) => ({
    l: s.querySelector('.l').textContent, n: s.querySelector('.n').textContent,
    absent: s.querySelector('.n').hasAttribute('data-absent'), na: s.querySelector('.n').classList.contains('t-na'),
    cls: s.className, dot: getComputedStyle(s.querySelector('.l'), '::before').content })));
  const p = await phonePage(browser, { skin: 'arkiv', fixture: base418 });
  await p.open('driver/drv-0');
  const o = (await outline(p.page)).filter((x) => x !== 'ak-applies');
  const m = await p.page.evaluate(() => {
    const reach = document.querySelector('.m-deck > .m-card.ak-reach');
    const heads = [...document.querySelectorAll('.m-deck > .m-card > h2, .m-deck > .m-sec')];
    return {
      reach: reach ? { idx: getComputedStyle(reach.querySelector(':scope > h2'), '::before').content,
        rule: getComputedStyle(reach).borderTopWidth,
        links: [...reach.querySelectorAll('a.m-row')].map((a) => a.getAttribute('href').split(':')[0]) } : null,
      numbered: heads.filter((h) => /counter\(arkiv-sec/.test(getComputedStyle(h, '::before').content)).map((h) => h.textContent),
    };
  });
  const t = await tilesOf(p.page);
  check('00 heads the statement (the face, the name), then Contact, then the tiles; the footer closes',
    /* The two things done standing next to him (his cash, his Money tab)
       stand under the way to call him since 2026-12-25. */
    JSON.stringify(o.filter((x) => x !== 'cap').slice(0, 5)) === JSON.stringify(['head:At a glance', 'statement', 'card:Contact', 'm-jobs', 'glance'])
      && o[o.length - 1] === 'foot', o.join(' → '));
  check('…Contact is part of the statement: unnumbered, on a hairline, and still dials and mails',
    m.reach && m.reach.idx === 'none' && m.reach.rule === '1px' && JSON.stringify(m.reach.links) === '["tel","mailto"]',
    JSON.stringify(m.reach));
  check('…so 01 onwards are the driver\u2019s figures by group, then the sections that were there, in their order',
    JSON.stringify(m.numbered) === JSON.stringify(['Money', 'Work', 'Car and safety', 'Papers and people', 'Bookings a day', 'Compared with the fleet', 'Driving alerts', 'Everything about them']),
    JSON.stringify(m.numbered));
  const hero = t.find((x) => /\bhero\b/.test(x.cls));
  /* His money leads since 2026-12-25, from the desktop driver page's own
     statement (/api/driver/money-statement): Money in, Cash trips, Bank deposit
     and Fares were four other words for parts of these three. */
  const MS = S; const grossOf = MS.by_platform.reduce((a, r) => a + (r.riders_paid || 0), 0);
  check(`Gross Revenue is the hero, ${H.money(grossOf)}: what riders paid on every platform of his money statement`,
    hero && hero.l === 'Gross Revenue' && hero.n === H.money(grossOf), JSON.stringify(hero));
  const fig = (l) => t.find((x) => x.l === l)?.n;
  check('…then his Net Revenue and the cash he holds, the same statement\u2019s, and his trips from /api/driver/kpis',
    fig('Net Revenue') === H.money(MS.earned) && fig('Cash held by driver').endsWith(H.money(MS.places.driver.value)) && fig('Trips Completed') === f0(k.completed ?? k.completed_trips),
    JSON.stringify(t.map((x) => [x.l, x.n])));
  await p.close();

  /* A window with nothing to measure: the figures NULL, the rate unmeasured. */
  const k2 = { ...k, km: null, avg_km: null, completion_pct: null, not_completed: null, revenue: null, statement_fares: null };
  const q2 = { ...ans(DQ), alerts_per_100km: null, alerts_per_100km_absent: 'A synthetic reason the rate is not measured.' };
  const absentFx = { ...base418, answers: { ...base418.answers, [DM]: json({ person_id: 401, ...assembleDriver({ from: '2026-09-01', to: '2026-09-16', today: '2026-09-16' }) }),
    [DK]: { status: 200, type: 'application/json', body: JSON.stringify(k2) },
    [DQ]: { status: 200, type: 'application/json', body: JSON.stringify(q2) } } };
  const a = await phonePage(browser, { skin: 'arkiv', fixture: absentFx });
  await a.open('driver/drv-0');
  const ta = await tilesOf(a.page);
  const said = await a.page.evaluate(() => document.querySelector('.m-deck').textContent);
  const by = (l) => ta.find((x) => x.l === l) || {};
  check('Distance with no distance is absent with its reason — never "— km"',
    by('Distance').na && by('Distance').n === H.avgKmSub(k2) && !/— km/.test(said), JSON.stringify(by('Distance')));
  check('a Completion Rate with no outcome says so, and carries no warning dot (absent is not bad news)',
    by('Completion Rate').na && /no booking .*records (whether|how)/.test(by('Completion Rate').n)
      && !/\bwarn\b/.test(by('Completion Rate').cls), JSON.stringify(by('Completion Rate')));
  check('Per 100 km unmeasured prints the server’s reason, not the words "not measured"',
    by('Driving alerts per 100 km').na && by('Driving alerts per 100 km').n === q2.alerts_per_100km_absent, JSON.stringify(by('Driving alerts per 100 km')));
  check('…and every one of them is marked absent, so nothing can highlight it',
    ['Distance', 'Completion Rate', 'Driving alerts per 100 km'].every((l) => by(l).absent), JSON.stringify(ta.map((x) => [x.l, x.absent])));
  await a.close();
  /* "(the old phone still prints "— km" …)", and below it the old phone's
     failed-read sentence and its harsh-driving bar (4.19), were checks on the
     Classic screen, removed 2026-12-25; no browser can reach it now. */

  /* Three reads refused. */
  const lostFx = { ...fixture, answers: { ...fixture.answers } };
  [DK, DS, DQ].forEach((key) => delete lostFx.answers[key]);
  const l = await phonePage(browser, { skin: 'arkiv', fixture: lostFx });
  await l.open('driver/drv-0');
  const ol = (await outline(l.page)).filter((x) => x !== 'ak-applies');
  const lw = await l.page.evaluate(() => ({ deck: document.querySelector('.m-deck').textContent,
    head: document.querySelector('.m-lede')?.textContent || '',
    errs: [...document.querySelectorAll('.m-deck > .m-err')].map((e) => e.textContent) }));
  check('a figures read that failed says so in place of the tiles — never "no platform statement … covers this window"',
    ol.indexOf('card:') === ol.indexOf('m-jobs') + 1 && !ol.includes('glance')
      && /This driver’s figures could not be fetched/.test(lw.errs[0] || '') && !/no platform statement/.test(lw.deck),
    ol.join(' → '));
  check('…the standing and the harsh driving each say so under their own head, rather than vanishing',
    ol.includes('sec:Compared with the fleet') && ol.includes('sec:Driving alerts') && lw.errs.length === 3
      && /stands against the fleet could not be fetched/.test(lw.errs[1]) && /driving alerts could not be fetched/.test(lw.errs[2]),
    JSON.stringify(lw.errs));
  check('…and the statement says the figures could not be fetched, not "— trips"',
    /The figures could not be fetched/.test(lw.head) && !/— (bookings|trips)/.test(lw.head), lw.head.slice(0, 120));
  check('…every refused read was one of the three', [...l.misses].every((x) => [DK, DS, DQ].includes(x)) && !l.errors.length,
    [...l.misses].join(' '));
  await l.close();
}

console.log('\n4.19 · Vehicle: 00 over the plate, Bookings the hero, a fare average that names its bookings, tracker faults named, failed reads that say so');
{
  const VK = '/api/vehicle/kpis?period=month&plate=L45235&grain=auto';
  const VS = '/api/vehicle/safety?period=month&plate=L45235&grain=auto';
  const VD = '/api/vehicle/drivers-detail?period=month&plate=L45235&grain=auto';
  const H = await import('../api/public/ui.js');
  const { typeLabel } = await import('../api/public/safety_model.js');
  const k = ans(VK);
  const sf = ans(VS);
  const tilesOf = (page) => page.evaluate(() => [...document.querySelectorAll('.m-deck > .m-stats .m-stat')].map((s) => ({
    l: s.querySelector('.l').textContent, n: s.querySelector('.n').textContent, s: s.querySelector('.s')?.textContent || null,
    absent: s.querySelector('.n').hasAttribute('data-absent'), na: s.querySelector('.n').classList.contains('t-na'), cls: s.className })));
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('vehicle/L45235');
  const o = (await outline(p.page)).filter((x) => x !== 'ak-applies');
  const m = await p.page.evaluate(() => ({
    plate: getComputedStyle(document.querySelector('.m-lede b')).fontFamily,
    numbered: [...document.querySelectorAll('.m-deck > .m-card > h2, .m-deck > .m-sec')]
      .filter((h) => /counter\(arkiv-sec/.test(getComputedStyle(h, '::before').content)).map((h) => h.textContent),
    bars: [...document.querySelectorAll('.m-deck .m-card')].find((c) => c.querySelector(':scope > h2')?.textContent === 'Driving alerts')?.textContent || '',
  }));
  const t = await tilesOf(p.page);
  check('00 heads the statement, then the tiles; the footer closes',
    JSON.stringify(o.slice(0, 3)) === JSON.stringify(['head:At a glance', 'statement', 'glance']) && o[o.length - 1] === 'foot', o.join(' → '));
  check('…the statement’s claim is the plate, set in the mono a registration is read in', /Plex Mono/.test(m.plate), m.plate);
  /* Charging joined them on 2026-12-14 (CCD): this car's days, before More. */
  check('…then the sections that were there, numbered in their order', JSON.stringify(m.numbered)
    === JSON.stringify(['Who drove it', 'Charging', 'Bookings a day', 'Driving alerts', 'Everything about this car']), JSON.stringify(m.numbered));
  const hero = t.find((x) => /\bhero\b/.test(x.cls));
  /* The car's money leads, from the split of the Income Statement the desktop
     Cars page prints (/api/money/split/cars), since 2026-12-25. */
  const paidCar = ans('/api/money/split/cars?period=month&grain=auto').rows.find((r) => r.plate === 'L45235');
  check(`Gross Revenue is the hero, ${moneyOf(paidCar.gross_revenue)}, and Net Revenue is beside it`,
    hero && hero.l === 'Gross Revenue' && hero.n === moneyOf(paidCar.gross_revenue) && t.find((x) => x.l === 'Net Revenue')?.n === moneyOf(paidCar.net_revenue), JSON.stringify(hero));
  const done = t.find((x) => x.l === 'Trips Completed') || {};
  check('…and Trips Completed names the bookings it is out of', done.n === f0(k.completed) && (done.s || '').startsWith(`of ${f0(k.trips)} bookings`), JSON.stringify(done));
  const ev = H.splitAlerts(sf.by_type);
  const faultNames = sf.by_type.filter((r) => r.device === true).map((r) => typeLabel(r.alert_type));
  check(`the tracker’s own faults have no bar and no share of the driving; one line counts them (${f0(ev.deviceN)})`,
    /* REVERSION: draw safe.by_type again and the fault's name comes before the line. */
    faultNames.length > 0 && faultNames.every((a) => m.bars.indexOf(a) > m.bars.indexOf(`${f0(ev.deviceN)} tracker fault`))
      && m.bars.includes(`${f0(ev.deviceN)} tracker fault${ev.deviceN === 1 ? ' is' : 's are'} not counted (`),
    m.bars.slice(0, 200));
  await p.close();

  const k2 = { ...k, revenue: null, avg_fare: null, priced_trips: 0, km: null, avg_km: null };
  const absentFx = { ...fixture, answers: { ...fixture.answers, [VK]: { status: 200, type: 'application/json', body: JSON.stringify(k2) } } };
  const a = await phonePage(browser, { skin: 'arkiv', fixture: absentFx });
  await a.open('vehicle/L45235');
  const ta = await tilesOf(a.page);
  const said = await a.page.evaluate(() => document.querySelector('.m-deck').textContent);
  const by = (l) => ta.find((x) => x.l === l) || {};
  check('Distance with no distance is absent with its reason — never "— km"',
    by('Distance').na && by('Distance').n === H.avgKmSub(k2) && !/— km/.test(said), JSON.stringify(by('Distance')));
  await a.close();

  const lostFx = { ...fixture, answers: { ...fixture.answers } };
  [VK, VS, VD].forEach((key) => delete lostFx.answers[key]);
  const l = await phonePage(browser, { skin: 'arkiv', fixture: lostFx });
  await l.open('vehicle/L45235');
  const ol = (await outline(l.page)).filter((x) => x !== 'ak-applies');
  const lw = await l.page.evaluate(() => ({ deck: document.querySelector('.m-deck').textContent,
    errs: [...document.querySelectorAll('.m-deck .m-err')].map((e) => e.textContent) }));
  check('a figures read that failed says so in place of the tiles — no "—", no "— km"',
    !ol.includes('glance') && /This car’s figures could not be fetched/.test(lw.errs[0] || '') && !/— km/.test(lw.deck), ol.join(' → '));
  check('…the harsh-driving events and who drove it each say so under their own head, rather than vanishing',
    ol.includes('card:Driving alerts') && ol.includes('sec:Who drove it') && lw.errs.length === 3
      && /Who drove this car could not be fetched/.test(lw.errs[1]) && /driving alerts could not be fetched/.test(lw.errs[2]),
    JSON.stringify(lw.errs));
  check('…every refused read was one of the three, and nothing threw',
    [...l.misses].every((x) => [VK, VS, VD].includes(x)) && !l.errors.length, [...l.misses].join(' '));
  await l.close();

  /* FIXLIST V9, V10: the car NOW — its tracker's state, where it was last
     seen in words, and how long since its last booking ever. */
  const VP = '/api/vehicle/profile?period=month&plate=L45235&grain=auto';
  const prof = ans(VP);
  const atMs = Date.parse(fixture.at);
  const nowRows = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.m-deck .m-row')]
    .filter((r) => ['Tracker', 'Last seen', 'Last booking'].includes(r.querySelector('.k b')?.textContent))
    .map((r) => [r.querySelector('.k b').textContent, { v: r.querySelector('.v b')?.textContent, sub: r.querySelector('.k span')?.textContent }])));
  const withNow = { ...prof,
    telemetry: { ...prof.telemetry, stale: false, tracker_state: 'standing' },
    last_position: { at: new Date(atMs - 9 * 864e5).toISOString(), lat: 25.2, lng: 55.3, source: 'cabman',
      place: { area: 'Test Quarter', votes: 40, seen: 40 } },
    last_booking_ever: new Date(atMs - 41 * 864e5).toISOString() };
  const nw = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer(VP, withNow) });
  await nw.open('vehicle/L45235');
  const got = await nowRows(nw.page);
  check('the car page says what its tracker says, in the words of Fleet right now and the Cars list', got.Tracker?.v === 'Standing', JSON.stringify(got.Tracker));
  check('…where it was last seen, named, and how long ago', got['Last seen']?.v === 'Test Quarter' && /9 days ago/.test(got['Last seen']?.sub || ''),
    JSON.stringify(got['Last seen']));
  check('…and how long since its last booking on any channel', got['Last booking']?.v === '41 days ago', JSON.stringify(got['Last booking']));
  const oo = (await outline(nw.page)).filter((x) => x !== 'ak-applies');
  check('…under the tiles, which still follow the statement', JSON.stringify(oo.slice(0, 3)) === JSON.stringify(['head:At a glance', 'statement', 'glance']), oo.join(' → '));
  await nw.close();
  const none = { ...prof, last_position: null, last_booking_ever: null };
  const nn = await phonePage(browser, { skin: 'arkiv', fixture: withAnswer(VP, none) });
  await nn.open('vehicle/L45235');
  const gn = await nowRows(nn.page);
  check('a car with no position and no booking ever says why, never a blank',
    gn['Last seen']?.v === '\u2014' && /has ever carried a position/.test(gn['Last seen']?.sub || '')
      && gn['Last booking']?.v === '\u2014' && /no platform has ever filed a booking/.test(gn['Last booking']?.sub || ''), JSON.stringify(gn));
  await nn.close();
}

console.log('\n4.20 · The fallback: a desktop tab in the phone’s container, and the way on from a view built for a bigger screen');
{
  const { DESKTOP_TABS } = await import('./phone_harness.mjs');
  /* "Open it on the desktop version" is gone since 2026-12-25: every page of
     the menu opens on the phone, in its own screen or in the one frame
     (test/phone_menu.test.mjs opens each one and measures it). */
  const p = await phonePage(browser, { skin: 'arkiv', fixture });
  await p.open('advances');
  const f = await p.page.evaluate(() => ({ text: document.querySelector('.m-deck').textContent, framed: !!document.querySelector('.m-deck .m-page') }));
  check('a page with no screen of its own is the desktop module in the frame, and nothing sends the reader away',
    f.framed && !/bigger screen|desktop version/i.test(f.text), JSON.stringify([f.framed, f.text.slice(0, 120)]));
  await p.close();
  for (const width of [390, 360]) {
    const t = await phonePage(browser, { skin: 'arkiv', fixture, width, height: width === 360 ? 780 : 844 });
    const small = [];
    const footWhy = [];
    const nameless = [];
    let foot = true;
    for (const route of DESKTOP_TABS) {
      await t.open(route);
      const r = await t.page.evaluate(() => [...document.querySelectorAll('.m-fallback .tabs a')]
        .filter((a) => a.getBoundingClientRect().height > 0)
        .map((a) => ({ t: a.textContent.trim(), h: Math.round(a.getBoundingClientRect().height), w: Math.round(a.getBoundingClientRect().width) })));
      r.filter((a) => a.h < 44 || a.w < 44).forEach((a) => small.push(`${route} ${a.t} ${a.w}×${a.h}`));
      /* THE BAR NAMES THE PERSON (Stage 5, 2026-12-25). Every tab of a driver
         stood under the id in its address, "drv-0", over a card that knew his
         name. REVERSION: take setTitle out of fallback() in m/screens.js and
         this fails. */
      if (width === 390 && /^driver\//.test(route)) {
        const [bar, name] = await t.page.evaluate(() => [document.querySelector('#m h1')?.textContent.trim(), document.querySelector('.m-fallback h2')?.textContent.trim()]);
        if (!name || bar !== name) nameless.push(`${route}: ${bar} / ${name}`);
      }
      if (!r.length) small.push(`${route}: no tab strip found`);
      /* The footer CLOSES the tab: exactly one in the deck, carrying the
         house principle, with nothing visible after it. Not "the deck's last
         child": since the desktop page phase, the driver and vehicle tabs
         write their own footer through pageFoot(…, root), which on the phone
         lands inside .m-fallback, and m/app.js akFoot() then rightly adds no
         second one at the deck's end. Found when the two branches were merged
         (the phone's check was written against the unconverted tabs). */
      const f = await t.page.evaluate(() => {
        const deck = document.querySelector('.m-deck');
        const feet = [...deck.querySelectorAll('.pf-inline, .pagefoot')];
        const x = feet[0];
        const after = x ? [...deck.querySelectorAll('*')].filter((e) => !x.contains(e)
          && (x.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) && e.getBoundingClientRect().height > 0).length : -1;
        return { n: feet.length, after, principle: /absent with a reason|cannot be measured/i.test(x?.textContent || '') };
      });
      if (!(f.n === 1 && f.after === 0 && f.principle)) { foot = false; footWhy.push(`${route} ${JSON.stringify(f)}`); }
    }
    if (width === 390) check('…and the bar over each tab of a driver is his name, never the id in the address', !nameless.length, nameless.join(' | '));
    check(`the desktop tab strip inside the phone is 44px each way at ${width}px`, !small.length, small.slice(0, 4).join(' | '));
    check(`…and the page contract’s footer closes each desktop tab at ${width}px`, foot, footWhy.join(' | '));
    await t.close();
  }
  /* The desktop's own strip cannot be touched: §1 holds every selector in
     m/arkiv-m.css to the phone's scope, and the desktop never loads it. */
}

console.log('\n9 · every screen: nothing dropped, nothing sideways, nothing too small to hit');
{
  const { SCREENS, DESKTOP_TABS } = await import('./phone_harness.mjs');
  /* "Every word the old screens printed is on the new ones" — the house rule
     for the redesign, checked by collecting the Classic phone's words from
     these answers and finding each on the Arkiv screen — was removed with the
     Classic screen (2026-12-25). It was a comparison between two skins and
     nothing else: there is no answer-side equivalent for "every word", and
     no old screen left to read them off. The Arkiv-side checks stay. */
  /* Screens whose own markup still sets a control's size inline, which the
     sheet cannot outrank without !important — each converts in its own
     commit and comes off this list there. */
  const SMALL_UNTIL_CONVERTED = new Set([]);
  for (const width of [390, 360]) {
    const a = await phonePage(browser, { skin: 'arkiv', fixture, width, height: width === 360 ? 780 : 844 });
    const sideways = [], small = [], overlaps = [];
    for (const s of SCREENS) {
      await a.open(s.route);
      const tap = s.tapArkiv || s.tap;
      if (tap) { await a.page.click(tap); await a.settle(); }
      const name = s.as || s.route;
      const mm = await a.page.evaluate(() => ({
        /* A head whose next block starts above the head's own bottom edge has
           that block drawn through its words — measured once on the call
           list, where a negative margin meant for the deck's gap met a
           container with none. */
        overlap: [...document.querySelectorAll('#m .sechd, #m .m-sec')].filter((h) => {
          const nx = h.nextElementSibling;
          return nx && nx.getBoundingClientRect().height > 0
            && nx.getBoundingClientRect().top < h.getBoundingClientRect().bottom - 0.5;
        }).map((h) => h.textContent.slice(0, 24)),
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        small: [...document.querySelectorAll('#m a[href], #m button, #m input:not([type=hidden]), #m select, #m textarea')]
          .filter((e) => !e.closest('.m-fallback'))
          .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 44; })
          .map((e) => `${e.tagName.toLowerCase()}.${(e.className || '').toString().split(' ')[0]}:${Math.round(e.getBoundingClientRect().height)}`),
      }));
      if (mm.over > 0) sideways.push(`${name} +${mm.over}px`);
      if (mm.overlap.length) overlaps.push(`${name}: ${mm.overlap.join(', ')}`);
      if (mm.small.length && !SMALL_UNTIL_CONVERTED.has(name)) small.push(`${name}: ${[...new Set(mm.small)].slice(0, 3).join(' ')}`);
    }
    for (const route of DESKTOP_TABS) {
      await a.open(route);
      const over = await a.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) sideways.push(`${route} +${over}px`);
    }
    check(`nothing pushes the page sideways at ${width}px (the desktop tabs in the fallback included)`,
      !sideways.length, sideways.join(' | '));
    check(`every control a thumb uses is at least 44px tall at ${width}px`, !small.length, small.join(' | '));
    check(`no section head has the next block drawn through it at ${width}px`, !overlaps.length, overlaps.join(' | '));
    if (width === 390) {
      check('every API call was answered from the recording', !a.misses.size, [...a.misses].join(' '));
      check('no screen threw', !a.errors.length, a.errors.slice(0, 3).join(' | '));
    }
    await a.close();
  }
}

await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
