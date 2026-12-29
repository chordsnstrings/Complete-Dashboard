/* The Arkiv shell — STEP 4 of the reskin.
   ═══════════════════════════════════════════════════════════════════════════
   docs/UI-REDESIGN-PLAN.md §3 "Shell: rail, header, control bar, credential
   banner, freshness", and the menu of 2026-12-29 (docs/AUDIT.md "finding your
   way on the desktop"): the menu on the left (sidemenu.js, held by
   test/side_menu.test.mjs), and beside it the page: credential banner → the
   title block → the one row of tabs → the sticky control bar (with a sentence
   naming what does not apply here, and freshness) → the livebar → #view → the
   footer. The masthead, which names the window, is the top line of a narrow
   window and of a printed page. What this file holds down, and why:

   0. WHICH SHELL IS A TOKEN — --pg-shell, 0 in app.css and 1 in arkiv.css.
      (This also held that the old skin's shell was exactly index.html's: no
      masthead, no moved node, the rail's three-line freshness, the old banner
      and band markup. The Classic screen was removed on 2026-12-25, nothing
      can open that shell any more, and that block is gone.)
   1. The sentence: every page on NO_FILTER / NO_RANGE / NO_PLATFORM_FLEET
      has one that names EXACTLY the controls it hides; a reason exists for
      every page but the three that take the shared one, and no reason names
      a page that is on no list (a stale sentence would give a reason that is
      not the true one).
   2. The masthead window says only what the client can vouch for: two Dubai
      days under a rolling window, the name alone for a calendar period, and
      "no window" on a page that takes none.
   3. In a browser, under the skin: the order; every id once, #fRangeLabel
      included; the moved controls still drive the page (platform, zen,
      theme, the range panel); the control bar sticks; the title block is
      the head of the page; Set up is lit on #settings.
   4. The banner as a grid — who with the channel swatch, the key with the
      SURFACE under it, what, when — and "as of" the latest checked_at of the
      rows shown, not the page clock; the pending tone still never red.
   5. The livebar: the scope caption on the face of it, the notes that lived
      only in host.title in a <details> that starts closed, trip value's
      emphasis; and freshness on one line.
   6. Zen hides the menu, the masthead, the tabs, the strip and the sub-line, and
      keeps the banner and the control bar.
   7. 390px: no sideways scroll; the menu is a drawer, shut until asked for.
   8. arkiv.css held back 1.5s: the first render still builds the new shell
      AND the page contract (shell.js whenStyled — the module can run before
      a parser-inserted stylesheet has loaded).

   Synthetic data only: the browser half renders against mockapi.mjs, and
   /api/auth is answered by the test with made-up rows. */
import { readFileSync } from 'node:fs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const PUB = new URL('../api/public/', import.meta.url);
const read = (f) => readFileSync(new URL(f, PUB), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
const S = await import('../api/public/shell.js');
const D = await import('../api/public/data.js');

/* ══ 0. the token ═════════════════════════════════════════════════════════ */
console.log('\n0 · which shell is a token');
const app = strip(read('app.css')), ark = strip(read('arkiv.css')), shell = strip(read('shell.js'));
check('app.css declares --pg-shell:0 on the old skin’s :root', /:root\{[^}]*--pg-shell:0;/.test(app));
check('arkiv.css declares --pg-shell:1 under the skin', /:root\[data-skin="arkiv"\]\{[^}]*--pg-shell:1/.test(ark));
check('shell.js asks the token, through getComputedStyle', /getPropertyValue\('--pg-shell'\)/.test(shell));
check('…and never the attribute', !/dataset\.skin|data-skin|fleet\.skin/.test(shell));
check('the new layout rules name #app.ak-shell, which only buildShell() stamps',
  /\.ak-shell \.side\{display:none\}/.test(ark) && /classList\.add\('ak-shell'\)/.test(shell));
check('…and #app is not shown under the skin until it has', /#app:not\(\.ak-shell\)\{visibility:hidden\}/.test(ark));

/* ══ 1. the sentence ══════════════════════════════════════════════════════ */
console.log('\n1 · which controls do not apply, and why');
const listed = [...new Set([...D.NO_FILTER, ...D.NO_RANGE, ...D.NO_PLATFORM_FLEET])];
const why = Object.keys(S.APPLIES_WHY);
check('no reason is written for a page that is on no list', why.every((v) => listed.includes(v)),
  why.filter((v) => !listed.includes(v)).join(' '));
const shared = listed.filter((v) => !why.includes(v)).sort();
check('every listed page has its own reason except the three that take the shared one',
  JSON.stringify(shared) === JSON.stringify(['compliance', 'insights', 'retention']), shared.join(' '));
const wrong = [];
for (const v of listed) {
  const s = S.appliesSentence(v);
  const lead = s.split(' — ')[0];
  const range = D.hidesRange(v), chan = D.hidesChannel(v);
  if (/date range/.test(lead) !== range || /grouping/.test(lead) !== range
    || /platform/i.test(lead) !== chan || /fleet/i.test(lead) !== chan
    || !/ do not apply here — .+\.$/.test(s)) wrong.push(`${v}: ${s}`);
}
check(`each of the ${listed.length} sentences names exactly the controls its page hides`, wrong.length === 0,
  wrong.slice(0, 3).join(' | '));
check('a page that hides nothing says nothing', S.appliesSentence('overview') === '' && S.appliesSentence('unit') === '');
check('the sentence reads as a sentence',
  S.appliesSentence('payouts') === 'The date range and grouping do not apply here — it leads with the last '
    + '30 days and lists every settlement on record.'
  && S.appliesSentence('driver') === 'Platform and fleet do not apply here — it answers for this person on every channel.'
  && /^The date range, grouping, platform and fleet do not apply here — none of them changes what it shows\.$/
    .test(S.appliesSentence('insights')), S.appliesSentence('payouts'));
check('an address that names no page says so', /names no page/.test(S.appliesSentence('notfound')));

/* ══ 2. the window ════════════════════════════════════════════════════════ */
console.log('\n2 · the masthead names the window it can vouch for');
check('two Dubai days, compact where they share a month or a year',
  S.spanLabel('2026-09-01', '2026-09-23') === '1 – 23 Sep 2026'
  && S.spanLabel('2026-08-25', '2026-09-23') === '25 Aug – 23 Sep 2026'
  && S.spanLabel('2025-12-28', '2026-01-03') === '28 Dec 2025 – 3 Jan 2026'
  && S.spanLabel('2026-09-23', '2026-09-23') === '23 Sep 2026');
Object.assign(D.state, { view: 'overview', period: '', from: '', to: '', days: 30 });
const rolling = S.windowWords();
const [f0, t0] = D.windowDates();
check('a rolling window prints the two days it was computed over',
  rolling.main === 'Last 30 days' && rolling.sub === S.spanLabel(f0, t0) && rolling.sub.length > 0, JSON.stringify(rolling));
Object.assign(D.state, { period: 'month' });
check('a calendar period prints its name and NO dates (the server resolves them)',
  S.windowWords().main === 'This month' && S.windowWords().sub === '', JSON.stringify(S.windowWords()));
Object.assign(D.state, { period: '', from: '2026-08-03', to: '2026-08-19' });
check('two dates off the calendar are the label', S.windowWords().main === '3 Aug 2026 – 19 Aug 2026'
  && S.windowWords().sub === '', JSON.stringify(S.windowWords()));
check('a page that takes no window says so', S.windowWords('settings').main === 'The dates do not change this page'
  && S.windowWords('payouts').main === 'This page has its own dates' && S.windowWords('notfound').main === 'The dates do not change this page');

/* ══ the browser half ═════════════════════════════════════════════════════ */
const srv = mock.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const fresh = (o = {}) => browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block',
  timezoneId: 'Asia/Dubai', ...o });
const settle = async (page) => {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
};
const SHELL_IDS = ['nav', 'sectabs', 'authBanner', 'filters', 'fRange', 'fRangeLabel', 'fGrain', 'fPlatform',
  'fFleet', 'refreshBtn', 'zenBtn', 'tzNote', 'themeBtn', 'freshness', 'todayNow', 'crumb',
  'viewTitle', 'viewSub', 'view', 'tt', 'm', 'pageFoot'];
const SYNTH = (o) => ({ fleet_id: 'egari', surface: 'synthetic surface', last_ok_at: null,
  checked_at: '2026-09-23T08:30:00Z', last_ok_age_h: 3, run_age_h: 9, stall_limit_h: 6, still_collecting: true,
  saved_at: null, superseded: false, ...o });
const authBody = (rows) => JSON.stringify({ rows, observed: true,
  stopped: rows.filter((r) => r.severity === 'stopped').length, at_risk: 0, degraded: 0,
  pending: rows.filter((r) => r.severity === 'pending').length });
const ROWS = [
  SYNTH({ provider: 'uber', credential: 'SYNTH_COOKIE', state: 'invalid', severity: 'stopped',
    detail: 'refused — a synthetic reason', checked_at: '2026-09-23T07:10:00Z' }),
  SYNTH({ provider: 'bolt', fleet_id: 'ecosine', credential: 'SYNTH_TOKEN', state: 'invalid', severity: 'stopped',
    surface: 'synthetic roster', detail: 'refused — another synthetic reason', checked_at: '2026-09-23T08:30:00Z' }),
];

/* "0 · the old skin keeps index.html’s shell, untouched" opened
   ?skin=classic and held the Classic shell: no masthead, #nav in the rail,
   "⚙ settings", three-line freshness, the one-line banner and band. The
   Classic screen was removed (2026-12-25, the operator: "Remove classic
   screen"): index.html stamps Arkiv for everyone and no longer reads ?skin,
   so that address draws the sheet tested in section 3, and the block —
   which asserted a page no reader can reach — is deleted. */

/* ══ 3. the shell, in a browser ═══════════════════════════════════════════ */
console.log('\n3 · the sheet, under the skin');
{
  const ctx = await fresh();
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.route('**/api/auth**', (r) => r.fulfill({ contentType: 'application/json', body: authBody(ROWS) }));
  await page.goto(`${base}/?ui=desktop&skin=arkiv#overview`, { waitUntil: 'load' });
  await page.waitForSelector('#app.ak-shell', { timeout: 15000 }).catch(() => {});
  await page.waitForSelector('#authBanner.stopped', { timeout: 15000 }).catch(() => {});
  await settle(page);
  const o = await page.evaluate((ids) => {
    const main = document.querySelector('.main');
    const pos = (s) => getComputedStyle(document.querySelector(s)).position;
    return {
      order: [...main.children].map((n) => n.id || n.className.split(' ')[0]),
      ids: ids.map((id) => [id, document.querySelectorAll(`#${id}`).length]).filter(([, n]) => n !== 1),
      rail: ['nav', 'freshness', 'findBtn', 'navFold'].filter((x) => document.querySelector(`#rail #${x}`)), mast: getComputedStyle(document.querySelector('#mast')).display,
      beside: document.querySelector('#rail').getBoundingClientRect().right <= document.querySelector('.main').getBoundingClientRect().left + 1,
      ctl: [...document.querySelector('#filters').children].map((n) => n.id || n.className),
      sticky: pos('#filters'), top: getComputedStyle(document.querySelector('#filters')).top,
      titleSticky: pos('.topbar'), tabsSticky: pos('#sectabs'),
      side: getComputedStyle(document.querySelector('.side')).display,
      vis: getComputedStyle(document.querySelector('#app')).visibility,
      word: getComputedStyle(document.querySelector('.rail-word')).fontFamily,
      win: document.querySelector('#mastWin').textContent,
      title: document.querySelector('#viewTitle').textContent,
      on: [document.querySelector('.nv-sec.here')?.dataset.sec, document.querySelector('#nav a.on .lb')?.textContent].join(': '),
    };
  }, SHELL_IDS);
  /* ANS (2026-11-12): the page's answer line and Act-on strip sit between the
     title and the page, in a host of their own (answerline.js #pageAnswer) —
     #overview has a rule, so its box is in the order. Outside #view on
     purpose: the page contract pins #view's first child (page_contract §7). */
  check('the order: masthead (narrow windows and paper), banner, title, tabs, controls, strip, the answer, page, footer',
    o.order.join(' ') === 'mast authBanner topbar sectabs filters todayNow pageAnswer view pageFoot', o.order.join(' '));
  check('every shell id is in the document exactly once, #fRangeLabel and #pageFoot included', o.ids.length === 0,
    JSON.stringify(o.ids));
  /* Freshness sits at the end of the controls, not in the menu. */
  check('the menu stands beside the page with the pages, the search box and its fold in it; the masthead is not shown',
    o.rail.join(' ') === 'nav findBtn navFold' && o.beside && o.mast === 'none', JSON.stringify([o.rail, o.beside, o.mast]));
  /* The Excel button and its refusal line joined the bar on 2026-09-28
     (app.js xlsxButton): the money workbook is "based on the range", so it
     sits with the range's own controls. */
  check('the control bar holds the six controls and the workbook, then the theme, the sentence and the clock note',
    // focusBtn (focus.js, 2026-10-22): the "ⓘ notes" switch sits beside the theme, the other per-reader choice.
    o.ctl.join(' ') === 'fRange fGrain fPlatform fFleet refreshBtn xlsxBtn xlsxMsg zenBtn focusBtn themeBtn fApplies tzNote freshness', o.ctl.join(' '));
  check('…and it is the one thing that sticks', o.sticky === 'sticky' && o.top === '0px'
    && o.titleSticky === 'static' && o.tabsSticky === 'static', `${o.sticky} ${o.top} ${o.titleSticky} ${o.tabsSticky}`);
  check('the old rail is gone and the sheet is shown', o.side === 'none' && o.vis === 'visible', `${o.side} ${o.vis}`);
  check('the wordmark is Fraunces, the one serif', /^"?Fraunces/.test(o.word), o.word);
  check('the window is named in the masthead', o.win === 'This month · Dubai time', o.win);
  check('the page is titled, and lit in its section', o.title === 'Fleet activity' && o.on === 'Operations: Fleet activity', `${o.title} ${o.on}`);

  /* The moved controls still drive the page: the listeners were bound to the
     nodes, and the nodes moved. */
  await page.selectOption('#fPlatform', 'uber');
  await page.waitForFunction(() => /platform=uber/.test(location.hash), null, { timeout: 5000 }).catch(() => {});
  check('the platform select, moved, still writes the address', /platform=uber/.test(await page.evaluate(() => location.hash)),
    await page.evaluate(() => location.hash));
  await settle(page);
  await page.click('#fRange');
  check('the range button, moved, still opens the calendar',
    await page.waitForSelector('.rangepanel', { timeout: 5000 }).then(() => true).catch(() => false));
  await page.keyboard.press('Escape');
  const t0 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await page.click('#themeBtn');
  const t1 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  check('the theme cycle, moved into the bar, still cycles system → light', t0 === null && t1 === 'light', `${t0} → ${t1}`);
  await page.click('#themeBtn'); await page.click('#themeBtn');
  check('…→ dark → system', await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === null);
  check('no page error', errs.length === 0, errs.join(' | '));

  /* The sentence and the window on pages that hide controls. */
  const on = async (hash) => {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await page.waitForFunction((h) => document.querySelector('#viewTitle')?.textContent && location.hash === h, `#${hash.replace(/^#/, '')}`,
      { timeout: 8000 }).catch(() => {});
    await settle(page);
    return page.evaluate(() => ({
      applies: document.querySelector('#fApplies').textContent, hidden: document.querySelector('#fApplies').hidden,
      win: document.querySelector('#mastWin').textContent, sub: document.querySelector('#mastWinSub').textContent,
      subHidden: document.querySelector('#mastWinSub').hidden,
      navOn: document.querySelector('.nv-sec.here')?.dataset.sec || null,
      grain: getComputedStyle(document.querySelector('#fGrain')).display,
      platform: getComputedStyle(document.querySelector('#fPlatform')).display,
    }));
  };
  const pay = await on('#payouts');
  check('#payouts: the range and grouping are gone and the sentence says why',
    pay.grain === 'none' && pay.platform !== 'none' && !pay.hidden
    && pay.applies === 'The date range and grouping do not apply here — it leads with the last 30 days '
      + 'and lists every settlement on record.', JSON.stringify(pay));
  check('…and the masthead does not name a window the page is not using', pay.win === 'This page has its own dates · Dubai time'
    && pay.subHidden, JSON.stringify(pay));
  const set = await on('#settings');
  check('#settings: all four named, and its section lit', /^The date range, grouping, platform and fleet do not apply/.test(set.applies)
    && set.navOn === 'Records and set-up', JSON.stringify(set));
  const roll = await on('#overview?days=30');
  check('a rolling window: the sentence is gone, and the two days are printed',
    roll.hidden && roll.applies === '' && roll.win === 'Last 30 days · Dubai time' && !roll.subHidden
    /* The first month is left out when both days share it: on 2026-09-30 the
       30-day window is "1 – 30 Sep 2026", and the pattern that wanted a month
       on both sides failed on the one day a month that is true. */
    && /^\d{1,2}( [A-Z][a-z]{2}( \d{4})?)? – \d{1,2} [A-Z][a-z]{2} \d{4}$/.test(roll.sub), JSON.stringify(roll));

  /* A new page starts at its top, title included. */
  await page.setViewportSize({ width: 390, height: 844 });
  await on('#drivers');
  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForTimeout(100);
  const y = await on('#overview');
  const scrolled = await page.evaluate(() => ({ y: window.scrollY,
    title: document.querySelector('#viewTitle').getBoundingClientRect().top }));
  check('navigating lands on the top of the sheet, not past the title', scrolled.y === 0, JSON.stringify(scrolled));
  void y;
  await ctx.close();
}

/* ══ 4. the banner ════════════════════════════════════════════════════════ */
console.log('\n4 · the credential banner as a grid');
{
  const ctx = await fresh();
  const page = await ctx.newPage();
  let rows = ROWS;
  await page.route('**/api/auth**', (r) => r.fulfill({ contentType: 'application/json', body: authBody(rows) }));
  await page.goto(`${base}/?ui=desktop&skin=arkiv#overview`, { waitUntil: 'load' });
  await page.waitForSelector('#authBanner.stopped .ab-meta', { state: 'attached', timeout: 15000 }).catch(() => {});
  /* FOLDED TO ONE LINE UNTIL ASKED (the operator, 2026-09-30: "show the red
     bar on every page but start minimised … once clicked, it opens up and
     shows details").
     REVERSION (run 2026-09-30): render the <details> with `open` always —
     "every page starts folded" fails; drop the per-route memory
     (bannerFold) — "…and stays open while the same page redraws" fails. */
  const fold = () => page.evaluate(() => {
    const e = document.querySelector('#authBanner');
    const d = e.querySelector('details.ab-fold');
    return { open: !!d?.open, height: e.getBoundingClientRect().height,
      /* checkVisibility, not getClientRects: Chromium hides a closed
         <details>' content with content-visibility, and its boxes can still
         report rects. */
      listShown: !!e.querySelector('.ab-list')?.checkVisibility(),
      headShown: !!e.querySelector('.ab-head')?.checkVisibility(),
      toggle: e.querySelector('.ab-toggle')?.innerText.trim(),
      stopped: e.classList.contains('stopped') };
  });
  const f0 = await fold();
  check('every page starts folded: the red line and its sentence, no rows',
    f0.stopped && !f0.open && f0.headShown && !f0.listShown && f0.height < 60 && /^show details$/i.test(f0.toggle),
    JSON.stringify(f0));
  await page.click('#authBanner summary');
  const f1 = await fold();
  check('one click opens it and shows the rows', f1.open && f1.listShown && /^hide details$/i.test(f1.toggle), JSON.stringify(f1));
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  await page.waitForTimeout(600);
  check('…and stays open while the same page redraws', (await fold()).open, JSON.stringify(await fold()));
  const b = await page.evaluate(() => {
    const e = document.querySelector('#authBanner');
    const li = [...e.querySelectorAll('li')];
    return {
      cells: li.map((l) => [...l.children].map((c) => c.className)),
      sw: li.map((l) => l.querySelector('.ab-who .sw')?.className || null),
      who: li.map((l) => l.querySelector('.ab-who').textContent),
      key: li.map((l) => l.querySelector('.ab-key code').textContent),
      surface: li.map((l) => l.querySelector('.ab-key small')?.textContent || null),
      what: li.map((l) => l.querySelector('.ab-what').textContent),
      when: li.map((l) => l.querySelector('.ab-when').textContent),
      cols: getComputedStyle(li[0]).gridTemplateColumns.split(' ').length,
      meta: e.querySelector('.ab-meta')?.textContent || '',
      link: e.querySelector('.ab-meta a')?.getAttribute('href'),
      head: e.querySelector('.ab-head').textContent, why: e.querySelector('.ab-why')?.textContent || '',
    };
  });
  check('each row is four cells: who, key, what, when',
    b.cells.length === 2 && b.cells.every((c) => c.join(' ') === 'ab-who ab-key ab-what ab-when') && b.cols === 4,
    JSON.stringify(b.cells) + ` cols ${b.cols}`);
  check('who carries the channel’s swatch beside the word', b.sw[0] === 'sw ch-uber' && b.sw[1] === 'sw ch-bolt'
    && /^Uber · Egari$/.test(b.who[0]) && /^Bolt · Ecosine$/.test(b.who[1]), JSON.stringify([b.sw, b.who]));
  check('the key has the surface it feeds under it', b.key[0] === 'SYNTH_COOKIE' && b.surface[0] === 'synthetic surface'
    && b.surface[1] === 'synthetic roster', JSON.stringify([b.key, b.surface]));
  check('what was said and when, in their own cells', /a synthetic reason/.test(b.what[0]) && /^last worked 3h ago$/.test(b.when[0]),
    JSON.stringify([b.what[0], b.when[0]]));
  /* The bar names the feed and since when; what to do about it opens the
     details (MASTER-PLAN stage 1, 2026-12-25). */
  check('the line names each feed that is down, and since when', /^Uber \(Egari\): no data since .+; Bolt \(Ecosine\): no data since .+\. Out of date: bookings from Uber and bookings from Bolt\.$/.test(b.head), b.head);
  check('…and the errand sentence, unchanged, opens the details', /^2 credentials stopped working/.test(b.why), b.why);
  check('"as of" is the LATEST checked_at of the rows shown, in Dubai time (08:30Z = 12:30)',
    /^as of (\d{1,2} [A-Z][a-z]{2} )?12:30 Dubai/.test(b.meta), b.meta);
  check('…and the meta cell links to where credentials are fixed', b.link === '#settings' && /Settings → credentials/.test(b.meta),
    b.meta);
  /* No row carries a checked_at: no time is printed rather than the page's
     own minute — a clock reading "now" would claim a check nobody made. */
  rows = [SYNTH({ provider: 'fms', credential: 'SYNTH_PASS', state: 'saved', severity: 'pending', checked_at: null,
    saved_at: '2026-09-23T08:30:00Z', detail: 'saved, not tested' })];
  await page.evaluate(() => { location.hash = '#drivers'; });
  await page.waitForSelector('#authBanner.pending', { timeout: 15000 }).catch(() => {});
  check('the next page starts folded again', !(await fold()).open, JSON.stringify(await fold()));
  const p = await page.evaluate(() => {
    const e = document.querySelector('#authBanner');
    const d = document.createElement('div'); d.className = 'authbanner stopped'; document.body.append(d);
    const stopBg = getComputedStyle(d).backgroundColor; d.remove();
    return { cls: e.className, meta: e.querySelector('.ab-meta')?.textContent || '', bg: getComputedStyle(e).backgroundColor,
      stopBg, when: e.querySelector('.ab-when')?.textContent, sw: e.querySelector('.ab-who .sw')?.className };
  });
  check('pending: the quiet tone, never the stopped ground', /\bpending\b/.test(p.cls) && p.bg !== p.stopBg, JSON.stringify(p));
  check('…saying when it was saved, with its swatch', /^saved (\d{1,2} [A-Z][a-z]{2} )?12:30$/.test(p.when) && p.sw === 'sw ch-fms',
    JSON.stringify(p));
  check('…and no "as of" when no row says when it was checked', !/as of/.test(p.meta) && /Settings → credentials/.test(p.meta),
    p.meta);
  await ctx.close();
}

/* ══ 5. the livebar and freshness ═════════════════════════════════════════ */
console.log('\n5 · the livebar, and freshness on one line');
{
  const ctx = await fresh();
  const page = await ctx.newPage();
  await page.goto(`${base}/?ui=desktop&skin=arkiv#overview`, { waitUntil: 'load' });
  await page.waitForSelector('#todayNow:not([hidden]) .lb-figs', { timeout: 15000 }).catch(() => {});
  await page.waitForSelector('#freshness .fr-sep', { timeout: 15000 }).catch(() => {});
  const l = await page.evaluate(() => {
    const h = document.querySelector('#todayNow');
    const det = h.querySelector('details.lb-notes');
    return {
      lede: h.querySelector('.tn-now')?.textContent || '',
      figs: [...h.querySelectorAll('.lb-figs > .tn-f')].map((f) => ({ v: f.querySelector('b')?.textContent || '', l: f.textContent.replace(f.querySelector('b')?.textContent || '', '').trim() })),
      open: det ? det.open : null, summary: det?.querySelector('summary')?.getAttribute('aria-label') || '',
      notes: det ? [...det.querySelectorAll('.lb-note')].map((p) => p.textContent) : [],
      nested: document.querySelectorAll('#freshness a').length,
      fresh: document.querySelector('#freshness').innerHTML,
      freshLines: (() => { const e = document.querySelector('#freshness'); const c = getComputedStyle(e);
        return Math.round((e.getBoundingClientRect().height - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom))
          / parseFloat(c.lineHeight)); })(),
    };
  });
  /* Eight cells on two rows became four figures on one line (MASTER-PLAN
     stage 1): how many trips, what they came to, what is left after the
     platforms, and who is out. */
  check('the strip says it is the whole fleet, and at what minute', /^Whole fleet today, \d\d:\d\d$/.test(l.lede), l.lede);
  check('four figures, in this order: trips, Gross Revenue, Net Revenue, active drivers', l.figs.length === 4
    && /^trips?$/.test(l.figs[0].l) && /^Gross Revenue/.test(l.figs[1].l) && /^Net Revenue/.test(l.figs[2].l) && /^active drivers?$/.test(l.figs[3].l)
    && l.figs.every((f) => f.v), JSON.stringify(l.figs));
  check('what the strip covers is a note that starts closed, and says it does not follow the filters', l.open === false && l.notes.length >= 1
    && /does not follow the filters above it/.test(l.notes[0]), JSON.stringify({ open: l.open, s: l.summary, n: l.notes }));
  check('the link to the feeds holds no second link', l.nested === 0);
  check('freshness is one line in two parts', !/<br>/.test(l.fresh) && (l.fresh.match(/fr-sep/g) || []).length === 1
    && l.freshLines === 1, `${l.freshLines} lines ${l.fresh.slice(0, 120)}`);
  await ctx.close();
}

/* ══ 6. zen ═══════════════════════════════════════════════════════════════ */
console.log('\n6 · the full page');
{
  const ctx = await fresh();
  const page = await ctx.newPage();
  await page.route('**/api/auth**', (r) => r.fulfill({ contentType: 'application/json', body: authBody(ROWS) }));
  await page.goto(`${base}/?ui=desktop&skin=arkiv&zen=1#overview`, { waitUntil: 'load' });
  await page.waitForSelector('#authBanner.stopped', { timeout: 15000 }).catch(() => {});
  await settle(page);
  const z = await page.evaluate(() => Object.fromEntries(['#mast', '#rail', '#sectabs', '#todayNow', '#viewSub',
    '#authBanner', '#filters', '#zenBtn', '#viewTitle'].map((s) => [s, getComputedStyle(document.querySelector(s)).display])));
  check('zen hides the menu, the masthead, the tabs, the strip and the sub-line',
    ['#mast', '#rail', '#sectabs', '#todayNow', '#viewSub'].every((s) => z[s] === 'none'), JSON.stringify(z));
  check('…and keeps the banner, the controls with their way out, and the title',
    ['#authBanner', '#filters', '#zenBtn', '#viewTitle'].every((s) => z[s] !== 'none'), JSON.stringify(z));
  await page.goto(`${base}/?ui=desktop&skin=arkiv&zen=0#overview`, { waitUntil: 'load' });
  await settle(page);
  /* Print: the rows, the controls and the strip go, as the old skin's print
     rule says; the masthead stays — on paper it is where the window is named. */
  await page.emulateMedia({ media: 'print' });
  const pr = await page.evaluate(() => Object.fromEntries(['#mast', '#rail', '#sectabs', '#filters', '#todayNow',
    '#viewTitle'].map((s) => [s, getComputedStyle(document.querySelector(s)).display])));
  check('print drops the menu, the tabs, the controls and the strip, and keeps the masthead and the title',
    ['#rail', '#sectabs', '#filters', '#todayNow'].every((s) => pr[s] === 'none') && pr['#mast'] !== 'none'
    && pr['#viewTitle'] !== 'none', JSON.stringify(pr));
  await page.emulateMedia({ media: 'screen' });
  await ctx.close();
}

/* ══ 7. 390px ═════════════════════════════════════════════════════════════ */
console.log('\n7 · a 390px window');
{
  const ctx = await fresh({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.route('**/api/auth**', (r) => r.fulfill({ contentType: 'application/json', body: authBody(ROWS) }));
  const over = {};
  for (const route of ['overview', 'settings', 'payouts']) {
    await page.goto(`${base}/?ui=desktop&skin=arkiv#${route}`, { waitUntil: 'load' });
    await page.waitForSelector('#app.ak-shell', { timeout: 15000 }).catch(() => {});
    await settle(page);
    over[route] = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  }
  check('#overview, #settings and #payouts do not scroll sideways', Object.values(over).every((v) => v <= 0), JSON.stringify(over));
  const x = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect(); const v = (s) => getComputedStyle(document.querySelector(s)).visibility;
    return { rail: v('#rail'), right: r('#rail').right, mast: getComputedStyle(document.querySelector('#mast')).display, open: r('#navOpen').width,
      fresh: document.querySelector('#filters').contains(document.querySelector('#freshness')),
      li: getComputedStyle(document.querySelector('#authBanner li')).gridTemplateColumns.split(' ').length };
  });
  check('the menu is a drawer, shut, behind a button a finger can press', x.rail === 'hidden' && x.right <= 0 && x.mast === 'flex' && x.open >= 40, JSON.stringify(x));
  check('freshness is with the controls', x.fresh, JSON.stringify(x));
  check('the banner’s four cells stack inside each row', x.li === 1, JSON.stringify(x));
  /* The lit tab is scrolled into its row, sideways: Hotels owed is the last of four. */
  const seen = async (hash, sel) => {
    await page.goto(`${base}/?ui=desktop&skin=arkiv${hash}`, { waitUntil: 'load' });
    await page.waitForSelector('#app.ak-shell', { timeout: 15000 }).catch(() => {});
    await settle(page);
    return page.evaluate((q) => {
      const [scroller, item] = q.map((s) => document.querySelector(s));
      if (!scroller || !item) return { missing: q };
      const s = scroller.getBoundingClientRect(), r = item.getBoundingClientRect();
      return { inView: r.left >= s.left - 1 && r.right <= s.right + 1, overflows: scroller.scrollWidth > scroller.clientWidth,
        y: window.scrollY };
    }, sel);
  };
  const sp = await seen('#settlement/receivables', ['#sectabs .tabs', '#sectabs .tabs a.on']);
  check('the lit tab is scrolled into its row at 390px, and the page is not moved', sp.overflows && sp.inView && sp.y === 0, JSON.stringify(sp));
  await ctx.close();
}
{
  /* The phone build under the skin: m.css hides #app with
     html[data-ui=phone] #app{display:none} at (1,1,1), and a display rule for
     #app under the skin at (1,2,0) would outrank it and draw the whole
     desktop shell above the phone app. */
  const ctx = await fresh({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`${base}/?ui=phone&skin=arkiv#today`, { waitUntil: 'load' });
  await settle(page);
  const ph = await page.evaluate(() => ({ app: getComputedStyle(document.querySelector('#app')).display,
    m: document.querySelector('#m').childElementCount, mast: document.querySelector('#mast') ? 'built' : 'none' }));
  check('the phone build: the desktop shell stays hidden, and is never built', ph.app === 'none' && ph.m > 0
    && ph.mast === 'none', JSON.stringify(ph));
  await ctx.close();
}

/* ══ 8. a slow stylesheet ═════════════════════════════════════════════════ */
console.log('\n8 · arkiv.css held back: the first render still reads the tokens');
{
  const ctx = await fresh();
  const page = await ctx.newPage();
  await page.route('**/arkiv.css', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  await page.goto(`${base}/?ui=desktop&skin=arkiv#overview`, { waitUntil: 'load' });
  await page.waitForSelector('#view .glance, #view .kpis', { timeout: 20000 }).catch(() => {});
  await settle(page);
  const s = await page.evaluate(() => ({ shell: document.querySelector('#app').classList.contains('ak-shell'),
    mast: !!document.querySelector('#mast'), glance: !!document.querySelector('#view .glance'),
    kpiRow: !!document.querySelector('#view .kpis:not(.glance)') }));
  check('the new shell is built', s.shell && s.mast, JSON.stringify(s));
  check('…and #overview is the page contract, not the old page under the new stylesheet', s.glance, JSON.stringify(s));
  await ctx.close();
}

{
  /* Slower than the wait's 4s cap: the page renders without the sheet, and
     when the sheet lands the shell is built then — never a page left blank
     (#app is invisible under the skin until the shell exists). */
  const ctx = await fresh();
  const page = await ctx.newPage();
  await page.route('**/arkiv.css', async (r) => { await new Promise((ok) => setTimeout(ok, 5500)); await r.continue(); });
  await page.goto(`${base}/?ui=desktop&skin=arkiv#overview`, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('#app.ak-shell', { timeout: 12000 }).catch(() => {});
  await settle(page);
  const s = await page.evaluate(() => ({ shell: document.querySelector('#app').classList.contains('ak-shell'),
    vis: getComputedStyle(document.querySelector('#app')).visibility, glance: !!document.querySelector('#view .glance'),
    title: document.querySelector('#viewTitle').textContent }));
  check('a sheet slower than the cap: the shell is built when it lands, and the page is shown',
    s.shell && s.vis === 'visible' && s.glance && s.title === 'Fleet activity', JSON.stringify(s));
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
