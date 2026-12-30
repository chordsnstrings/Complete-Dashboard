/* EVERY PAGE OF THE MENU OPENS ON THE PHONE.
   ─────────────────────────────────────────────────────────────────────────
   Until 2026-12-25 the phone kept a menu of its own (other groups, other
   names, 38 of the 81 pages missing) and answered the pages it did not know
   with "Built for a bigger screen". There is one menu now
   (api/public/menu.js), read by both shells, and a page with no phone screen
   is drawn by its own module inside one frame (api/public/m/frame.js).

   What is held here:
     1. The list itself: every row names a module and a function that exist,
        or has a phone screen; the desktop's own router draws every row.
     2. "More" is the desktop menu: the same groups in the same order, the same
        names.
     3. The jobs at the top of Today come from the menu, so a job whose page is
        not on it is not offered, and one whose page joins it appears.
     4. EVERY entry, opened at 390 px in the phone build: nothing wider than
        the screen, no text under 12 px, nothing to tap under 44 px, nothing
        thrown or logged, no "bigger screen", and the header says the menu's
        name. The phone's own screens and the forms again at 360 px in the
        dark and at 430 px.

   PROVED by taking the change out: without the frame in m/app.js every page
   with no phone screen fails "built for a bigger screen"; without section 24
   of m/arkiv-m.css seven checks of width, text and tap size fail; with the
   date field's class back to .m-day, Today is crushed at every width. */
import { readFileSync, existsSync } from 'node:fs';
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { VIEWS, SECTIONS, SUB_PAGES, DRILL_AT, JOBS, jobs, rowOf } from '../api/public/menu.js';
import { SCREENS, screenFor } from '../api/public/m/screens.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${String(x).slice(0, 900)}`)); };
const PUB = new URL('../api/public/', import.meta.url);
const src = (f) => readFileSync(new URL(f, PUB), 'utf8');

/* ══ 1. THE LIST ══════════════════════════════════════════════════════════ */
console.log('\none list, and it names what draws each page');
{
  const bad = [];
  for (const [id, at] of [...VIEWS.filter((v) => v.at).map((v) => [v.id, v.at]), ...Object.entries(DRILL_AT)]) {
    const [file, fn] = at;
    if (!existsSync(new URL(file, PUB))) { bad.push(`${id}: ${file} is not there`); continue; }
    if (!new RegExp(`export (async )?(function|const) ${fn}\\b|export \\{[^}]*\\b${fn}\\b`).test(src(file))) bad.push(`${id}: ${file} exports no ${fn}`);
  }
  check('every module and function the menu names exists', !bad.length, bad.join('; '));
  const none = VIEWS.filter((v) => !v.at && !SCREENS[v.id]).map((v) => v.id);
  check('a row that names no module has a phone screen', !none.length, none.join(', '));
  const appSrc = src('app.js');
  const undrawn = VIEWS.filter((v) => !new RegExp(`^V(\\.${v.id}|\\['${v.id}'\\]) =`, 'm').test(appSrc)).map((v) => v.id);
  check('the desktop router draws every row', !undrawn.length, undrawn.join(', '));
  /* The desktop's PAGE map and the menu's `at` are the same module. */
  const OWN = Object.fromEntries([...appSrc.matchAll(/^ {2}'?([\w-]+)'?: '\.\/([\w-]+\.js)',$/gm)].map((m) => [m[1], m[2]]));
  const apart = VIEWS.filter((v) => v.at && OWN[v.id] && OWN[v.id] !== v.at[0]).map((v) => `${v.id}: ${OWN[v.id]} / ${v.at[0]}`);
  check('and by the same file as the phone', !apart.length, apart.join('; '));
  check('the phone keeps no list of names of its own', !/Built for a bigger screen/.test(src('m/screens.js').replace(/\/\*[\s\S]*?\*\//g, ''))
    && !/Unbooked trips|'Analyse'|'Operate'/.test(src('m/screens.js').replace(/\/\*[\s\S]*?\*\//g, '')));
}

/* ══ 3. THE JOBS ══════════════════════════════════════════════════════════ */
console.log('\nthe jobs at the top of Today come from the menu');
{
  const on = new Set(VIEWS.map((v) => v.id));
  check('no job is offered whose page is not on the menu', jobs().every((j) => on.has(j.view)), jobs().map((j) => j.view).join(', '));
  check('the six jobs done on the move are all in the list, built or not', ['deposits', 'handover', 'garage', 'fine', 'accidents', 'to-review', 'online-time'].every((id) => JOBS.some((j) => j.view === id)));
  const absent = JOBS.filter((j) => !on.has(j.view)).map((j) => j.view);
  const joined = [...VIEWS, ...absent.map((id) => ({ id, label: id, sec: 'Record' }))];
  check(`a job appears by itself when its page joins the menu (${absent.join(', ') || 'all are here'})`,
    jobs(joined).length === jobs().length + absent.length && jobs(joined).length === JOBS.length);
  const noPage = jobs().filter((j) => !screenFor(j.to[0], undefined, j.to[1]) && !rowOf(j.to[0])?.at && !DRILL_AT[j.to[0]]).map((j) => j.to.join('/'));
  check('and each opens a page that is drawn', !noPage.length, noPage.join(', '));
}

/* ══ 4. EVERY ENTRY, ON A PHONE ═══════════════════════════════════════════ */
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();

/* What one open page measures. A thing inside a box that scrolls sideways on
   its own (a table, a chart) is not wider than the screen; a link inside a
   sentence is text and not a control; a hidden box's own control is measured
   by its label. */
const measure = (page, W) => page.evaluate((w) => {
  const deck = document.querySelector('.m-deck');
  const out = { wide: [], small: [], thumb: [], thin: [], text: deck.innerText, title: document.querySelector('.m-head h1')?.innerText || '' };
  const vis = (e) => { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false;
    const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const boxed = (e) => { for (let p = e.parentElement; p && p !== deck; p = p.parentElement) {
    if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX) && p.getBoundingClientRect().right <= w + 1) return true; } return false; };
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 2).join('.')} "${(e.innerText || e.textContent || '').trim().slice(0, 28)}"`;
  for (const e of deck.querySelectorAll('*')) {
    if (e.closest('svg') && e.tagName !== 'text' && e.tagName !== 'svg') continue;
    if (!vis(e) || e.closest('.sr') || (e.closest('details:not([open])') && !e.closest('summary'))) continue;
    const r = e.getBoundingClientRect();
    if ((r.right > w + 1 || r.left < -1) && !boxed(e)) out.wide.push(`${name(e)} ${Math.round(r.left)} to ${Math.round(r.right)}`);
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) {
      let f = parseFloat(getComputedStyle(e).fontSize);
      if (e.tagName === 'text') { const m = e.getScreenCTM(); f *= m ? Math.hypot(m.a, m.b) : 1; }
      if (f < 11.95) out.small.push(`${f.toFixed(1)}px ${name(e)}`);
    }
    if (e.matches('a[href],button,select,summary,input:not([type=hidden]),textarea,[role=button]')) {
      const label = e.matches('input[type=checkbox],input[type=radio],input[type=file]') && e.closest('label');
      const q = label ? label.getBoundingClientRect() : r;
      const af = getComputedStyle(e, '::after');
      const h = af.position === 'absolute' && af.content !== 'none' ? Math.max(q.height, parseFloat(af.height) || 0) : q.height;
      const inText = e.matches('a') && getComputedStyle(e).display === 'inline' && [...(e.parentElement?.childNodes || [])].some((n) => n.nodeType === 3 && n.data.trim().length > 3);
      if (h < 43.5 && !inText) out.thumb.push(`${Math.round(h)}px ${name(e)}`);
    }
  }
  /* A page can fit the screen and still be crushed: two parts of the phone
     once shared the class .m-day, and Today's tiles stood 30 px wide with one
     letter a line while every check above passed (2026-12-25). */
  for (const e of deck.querySelectorAll('.m-stat, .m-lede, .m-stats, .m-rows, .m-card')) {
    if (!vis(e) || e.closest('.m-fallback')) continue;
    const q = e.getBoundingClientRect().width;
    if (q < w * (e.matches('.m-stat') ? 0.25 : 0.7)) out.thin.push(`${Math.round(q)}px ${name(e)}`);
  }
  if (deck.scrollWidth > w) {
    const far = [...deck.querySelectorAll('*')].map((e) => [e, e.getBoundingClientRect().right]).filter(([e, r]) => r > w && vis(e)).sort((a, b) => b[1] - a[1])[0];
    out.wide.push(`the page is ${deck.scrollWidth} wide${far ? `, from ${name(far[0])} to ${Math.round(far[1])}` : ''}`);
  }
  return out;
}, W);

const walk = async (ids, { width, scheme }) => {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    colorScheme: scheme, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const got = {};
  const left = [...ids];
  /* Four thumbs, each going from page to page as a reader does: the shell loads
     once, and what one page leaves behind is there when the next one opens. */
  await Promise.all([0, 1, 2, 3].map(async () => {
    const page = await ctx.newPage(); let errs = [], open = 0, last = Date.now();
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    page.on('pageerror', (e) => errs.push(`thrown: ${e.message}`));
    page.on('request', () => { open += 1; last = Date.now(); });
    const done = () => { open -= 1; last = Date.now(); };
    page.on('requestfinished', done); page.on('requestfailed', done);
    const quiet = async () => { const t = Date.now(); last = Date.now();
      while (Date.now() - t < 20000 && (open > 0 || Date.now() - last < 350)) await page.waitForTimeout(50); };
    let first = true;
    while (left.length) {
      const id = left.shift(); errs = [];
      if (first) await page.goto(`${base}/?ui=phone#${id}`, { waitUntil: 'load' });
      else await page.evaluate((x) => { location.hash = x; }, `#${id}`);
      first = false;
      await quiet();
      await page.waitForFunction(() => !document.querySelector('.m-deck .m-skel, .m-deck .skel'), null, { timeout: 15000 }).catch(() => errs.push('still loading'));
      /* A page sliding into place is not a page wider than the screen. */
      await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getTiming().iterations === Infinity), null, { timeout: 5000 }).catch(() => {});
      /* A chart drawn before its box had a width takes the real one in the next
         frame (charts.js whenLaidOut). On a busy machine the measure could land
         between the two, and with four pages at a time that frame came more than
         half a second late once in some runs (2026-12-28, #receipts, 6 px, right
         when opened alone). So it looks again for up to five seconds. A figure
         that is still small then is small. */
      let m = await measure(page, width);
      for (let i = 0; i < 10 && (m.small.length || m.wide.length); i += 1) { await page.waitForTimeout(500); m = await measure(page, width); }
      got[id] = { ...m, errs };
    }
    await page.close();
  }));
  await ctx.close();
  return got;
};
const report = (label, got) => {
  const list = (k) => Object.entries(got).filter(([, r]) => r[k].length).map(([id, r]) => `#${id}: ${[...new Set(r[k])].slice(0, 3).join(' | ')}`);
  const n = Object.keys(got).length;
  for (const [k, words] of [['wide', 'nothing is wider than the screen'], ['small', 'no text is under 12 px'],
    ['thumb', 'nothing to tap is under 44 px'], ['thin', 'no figure, statement or list is crushed'], ['errs', 'nothing is thrown or logged']]) check(`${label}: ${words} (${n} pages)`, !list(k).length, list(k).join('\n      '));
};

console.log('\nevery entry of the menu, opened on a phone');
{
  const ids = [...VIEWS.flatMap((v) => [v.id, ...(SUB_PAGES[v.id] || []).map((x) => `${v.id}/${x.param}`)]), 'more', 'charging/all', 'target/hours', 'garage-visit/new'];
  const got = await walk(ids, { width: 390, scheme: 'light' });
  check(`every entry opened (${ids.length})`, Object.keys(got).length === ids.length && Object.values(got).every((r) => r.text.trim().length > 60),
    Object.entries(got).filter(([, r]) => r.text.trim().length <= 60).map(([id]) => id).join(', '));
  check('none says it is built for a bigger screen, and none is "Page not found"', Object.values(got).every((r) => !/bigger screen/i.test(r.text) && !/no such page|not found/i.test(r.title + r.text.slice(0, 80))),
    Object.entries(got).filter(([, r]) => /bigger screen|no such page/i.test(r.title + r.text)).map(([id]) => id).join(', '));
  const misnamed = VIEWS.filter((v) => got[v.id] && got[v.id].title !== v.label).map((v) => `${v.id}: "${got[v.id].title}" is "${v.label}" on the menu`);
  check('and the header is the menu\u2019s own name for the page', !misnamed.length, misnamed.join('; '));
  report('390 px, light', got);
  /* ══ 2. MORE ══ */
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(`${base}/?ui=phone#more`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.m-deck a.m-row[href]');
  const links = await page.$$eval('.m-menu a.m-row[href]', (as) => as.map((a) => [a.getAttribute('href'), a.querySelector('.k b')?.textContent.trim() || '']));
  /* The chevron stood on a line of its own under every row: four children in a
     grid of three columns (2026-12-30). Same line = its middle is inside the
     words' own box, at the right edge. */
  const chev = await page.evaluate(() => [...document.querySelectorAll('.m-row.marked')].map((r) => {
    const k = r.querySelector('.k').getBoundingClientRect(); const c = r.querySelector('.chev').getBoundingClientRect();
    const mid = c.top + c.height / 2;
    return { ok: mid > k.top && mid < k.bottom && c.left >= k.right - 1, p: r.dataset.page };
  }));
  const heads = await page.$$eval('.m-deck .m-sec, .m-deck .m-card > h2, .m-deck summary', (hs) => hs.map((h) => h.textContent.trim()));
  await ctx.close();
  const names = new Map(links.map(([h, t]) => [h.replace(/^#|\?.*$/g, ''), t]));
  const wrong = VIEWS.filter((v) => names.get(v.id) !== v.label).map((v) => `${v.id}: ${names.get(v.id) ?? 'not there'}`);
  check('"More" lists every page of the desktop menu by its own name', !wrong.length, wrong.join('; '));
  check('…and each row keeps its chevron beside the words, not under them', chev.length > 40 && chev.every((x) => x.ok),
    `${chev.length} rows, wrong ${chev.filter((x) => !x.ok).slice(0, 3).map((x) => x.p).join(' ')}`);
  const secs = SECTIONS.map((s) => s.id || s.label || s).filter((s) => VIEWS.some((v) => v.sec === s));
  const at = secs.map((s) => heads.findIndex((h) => h.replace(/^\d+\s*/, '').toLowerCase().startsWith(String(s).toLowerCase())));
  check('in the desktop menu\u2019s groups, in its order', at.every((i) => i >= 0) && at.every((x, i) => !i || x > at[i - 1]), `${secs.join(', ')} :: ${heads.join(' | ')}`);
}
{
  const ids = ['today', 'money', 'people', 'fleet', 'driver/drv-0', 'vehicle/L45235', 'more', 'deposits', 'payouts', 'charging', 'online-time',
    'advance', 'record-cost', 'garage-visit/new', 'to-review', 'recovered-trip'];
  report('360 px, dark', await walk(ids, { width: 360, scheme: 'dark' }));
  report('430 px, light', await walk(ids, { width: 430, scheme: 'light' }));
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
