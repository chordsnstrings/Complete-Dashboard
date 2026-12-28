#!/usr/bin/env node
/* EVERY MENU PAGE AS EACH ROLE: false zeros, crashes and doors that shut.
   ─────────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG (2026-12-28, the audit for docs/RUN-PLAN.md). The Dispatcher
   was told the drivers made 0 completed trips in a month of 14,730; Safety that
   no driver has an expired licence, when 18 had; the car page crashed for
   Operations. bin/access-sweep.mjs looks for LEAKS, a figure a role may not
   see. Nothing looked for the opposite: a figure the server withheld, printed
   as a nought.

   HOW IT KNOWS A NOUGHT IS FALSE. It reads each page first with nothing
   withheld, then as the role, on the same data. A line that says 0, none, nobody
   or "no ..." to the role and is not on the full page is one the role alone was told.
   That is a list of suspects, not of faults: "Not shown to your role" is a
   true sentence and is dropped, and what is left is read by a person.

   It also lists: "Could not load this view", a script error, a menu page that
   opens on "not open to your role", a page with undefined / NaN / null / [object, and
   a code word (garage.record) in a sentence.

       node bin/role-sweep.mjs --base http://127.0.0.1:8413 --full http://127.0.0.1:8423 --jar jar.json
       (--base: the server that asks for sign-in; --full: the same database behind
       a server where sign-in is optional, read by nobody signed in)
       options: --roles DSP,HRO  --ui desktop|phone|both  --pages drivers,trips
                --out <folder>   --tabs 5   --shots (a picture of every page)

   --jar is a file { "OPS": "<fm_sid>", "HRO": "..." }: one live session a role,
   made by whoever set up the practice copy. It reads; it presses nothing.
   About a minute a role for the 90-odd pages of one build. */
import { launchChromium } from '../test/browser.mjs';
import { VIEWS, SUB_PAGES } from '../api/public/menu.js';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const SIGNED = arg('base', 'http://127.0.0.1:8413');
const FULL = arg('full', 'http://127.0.0.1:8423');
const JAR = JSON.parse(readFileSync(arg('jar', 'jar.json'), 'utf8'));
const ROLES = arg('roles', 'HRO,DSP,SAF,TEC,CLK,FIN,OPS,ANL,MGT').split(',');
const UIS = arg('ui', 'both') === 'both' ? ['desktop', 'phone'] : [arg('ui')];
const ONLY = arg('pages', '') ? arg('pages', '').split(',') : null;
const OUT = arg('out', '/tmp/role-sweep');
const TABS = Number(arg('tabs', '5'));
const SHOTS = process.argv.includes('--shots');
mkdirSync(OUT, { recursive: true });

const cookies = (role) => [['fm_sid', JAR[role]], ['fm_csrf', 'made-up-csrf']]
  .map(([name, value]) => ({ name, value, domain: new URL(SIGNED).hostname, path: '/' }));

/* One driver and one car that have trips. */
const own = async (p) => { const r = await fetch(`${FULL}${p}`); return r.ok ? r.json() : null; };
const first = (d) => (Array.isArray(d) ? d[0] : (d?.rows?.[0] ?? d?.drivers?.[0] ?? null));
const drv = first(await own('/api/drivers/directory?period=month')), car = first(await own('/api/vehicles/directory?period=month'));
const did = drv?.ids?.[0] || drv?.driver_ext_id, plate = car?.plate;
const PAGES = [...VIEWS.flatMap((v) => [v.id, ...(SUB_PAGES[v.id] || []).map((s) => `${v.id}/${s.param}`)]),
  'platforms/tiers', 'platforms/funnel', 'unit/drivers', 'unit/assets', 'corporate/properties', 'corporate/leakage', 'roster/idle', 'driver-category/tiers', 'pay-rules/people', 'garage/costs',
  ...(did ? ['', '/activity', '/territory', '/earnings', '/quality', '/record', '/money', '/pay', '/trips', '/unauthorized'].map((t) => `driver/${encodeURIComponent(did)}${t}`) : []),
  ...(plate ? ['', '/drivers', '/movement', '/earnings', '/safety', '/compliance', '/trips', '/garage'].map((t) => `vehicle/${encodeURIComponent(plate)}${t}`) : [])];
const PHONE = ['today', 'money', 'people', 'fleet', 'more', 'credentials', ...PAGES];
const list = (ui) => (ui === 'phone' ? PHONE : PAGES).filter((p) => !ONLY || ONLY.some((o) => p === o || p.startsWith(`${o}/`)));

const NOUGHT = /(^|[^\d.,/:-])0(?![\d.,:/]*\d)(%|\b)|\b(none|nobody|no one|nothing|never|not one)\b|\bno [a-z]+/i;
/* Sentences that say it is hidden, and the kinds of line that are not about data. */
const TRUE_WORDS = /not shown to your role|not open to your role|masked for your role|only totals of|totals only|hidden from your role|your role (cannot|does not|may not|reads)|ask for access|last characters only|unless you sign in/i;
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const CODE = /\b(cash|garage|cost|driver|drivers|period|identity|finding|calendar|collector|hr|access|watchlist|finance)\.(record|cost|assign|list|approve|charge|close|reopen|policy|categorise|decide|merge|own|edit|run|import|manage|commit|verify)\b/;

async function readPage(tab, addr, ui) {
  const seen = { api: [], errors: [], out: 0, last: Date.now() };
  tab._seen = seen;
  await tab.evaluate((a) => { location.hash = a; }, `#${addr}`);
  const host = ui === 'phone' ? '.m-deck' : '#view';
  const t0 = Date.now();
  await tab.waitForTimeout(150);
  while (Date.now() - t0 < 15000) {
    if (seen.out <= 0 && Date.now() - seen.last > 350) {
      const ready = await tab.evaluate((h) => { const v = document.querySelector(h); return Boolean(v && v.textContent.trim() && !v.querySelector('.skel,.sk,.m-skel,[data-loading]')); }, host).catch(() => false);
      if (ready || Date.now() - t0 > 6000) break;
    }
    await tab.waitForTimeout(80);
  }
  const text = await tab.evaluate((h) => (document.querySelector(h)?.innerText || '') + '\n' + (document.querySelector('#todayNow')?.innerText || ''), host);
  const closed = await tab.evaluate((h) => { const v = document.querySelector(h); const c = v?.querySelector('.access-closed'); return c && c.parentElement === v ? c.innerText.split('\n').slice(0, 4).join(' | ') : null; }, host);
  return { lines: text.split('\n').map(norm).filter(Boolean), closed, api: seen.api, errors: seen.errors, ms: Date.now() - t0, at: await tab.evaluate(() => location.hash) };
}

const browser = await launchChromium();
async function readRole(role, ui) {
  const phone = ui === 'phone';
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1500, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'reduce', isMobile: phone, hasTouch: phone });
  if (role !== 'ALL') await ctx.addCookies(cookies(role));
  const BASE = role === 'ALL' ? FULL : SIGNED;
  const todo = list(ui).slice(); const got = {}; let home = null, menu = [];
  await Promise.all(Array.from({ length: TABS }, async (_, i) => {
    /* A long table drawn full can end a tab ("Target crashed"): the tab is then
       replaced and the page read again, once, so the pages after it are read too. */
    const open = async () => {
      const tab = await ctx.newPage(); tab._seen = { api: [], errors: [], out: 0, last: Date.now() };
      tab.on('request', (r) => { if (r.url().includes('/api/')) { tab._seen.out += 1; tab._seen.last = Date.now(); r._s = tab._seen; } });
      const done = async (r) => { if (!r._s) return; r._s.out -= 1; r._s.last = Date.now(); const a = await r.response().catch(() => null); if (a && (a.status() >= 400 || a.headers()['x-fm-withheld'])) r._s.api.push({ status: a.status(), path: new URL(r.url()).pathname, withheld: a.headers()['x-fm-withheld'] || '' }); };
      tab.on('requestfinished', done); tab.on('requestfailed', done);
      tab.on('pageerror', (e) => tab._seen.errors.push(String(e.message).slice(0, 200)));
      await tab.goto(`${BASE}/${phone ? '?ui=phone' : ''}`, { waitUntil: 'load' });
      return tab;
    };
    let tab = await open(); const again = new Set();
    if (i === 0) {
      await tab.waitForTimeout(2500); home = await tab.evaluate(() => location.hash);
      const m = await tab.evaluate(async () => { const a = await import('/access.js'); const n = await import('/menu.js'); return n.VIEWS.filter((v) => a.canOpenView(v.id)).map((v) => v.id); });
      menu = m;
    } else await tab.waitForTimeout(400 * i);
    while (todo.length) {
      const addr = todo.shift();
      try { got[addr] = await readPage(tab, addr, ui); if (SHOTS && !got[addr].closed) await tab.screenshot({ path: join(OUT, `${role}-${ui}-${addr.replace(/[^a-z0-9-]/gi, '_').slice(0, 60)}.png`), fullPage: !phone }); }
      catch (e) { got[addr] = { lines: [], closed: null, api: [], errors: [`sweep: ${String(e.message).slice(0, 160)}`], ms: 0 }; 
        if (/crash|destroyed|closed/i.test(e.message) && !again.has(addr)) { again.add(addr); todo.push(addr); delete got[addr]; }
        await tab.close().catch(() => {}); tab = await open(); await tab.waitForTimeout(400); }
    }
  }));
  await ctx.close();
  return { home, menu, pages: got };
}

const report = []; let faults = 0;
for (const ui of UIS) {
  const cache = join(OUT, `ALL-${ui}.json`);
  const base = existsSync(cache) && process.argv.includes('--keep') ? JSON.parse(readFileSync(cache, 'utf8')) : await readRole('ALL', ui);
  writeFileSync(cache, JSON.stringify(base));
  for (const role of ROLES) {
    const t = Date.now(); const r = await readRole(role, ui);
    writeFileSync(join(OUT, `${role}-${ui}.json`), JSON.stringify(r));
    console.log(`\n== ${role} ${ui}: opens on ${r.home || '(no address)'}; ${r.menu.length} pages in the menu; ${Math.round((Date.now() - t) / 1000)} s`);
    for (const [addr, p] of Object.entries(r.pages)) {
      const id = addr.split('/')[0]; const inMenu = r.menu.includes(addr) || !VIEWS.some((v) => v.id === addr);
      if (p.closed && !inMenu) continue;
      /* The full page's line, compared by its words before the first figure: a table
         row with more columns, or a count that moved a minute later, is the same line. */
      const key = (l) => l.toLowerCase().replace(/[\d,.:%]+/g, '#').split(' ').slice(0, 5).join(' ');
      const ownLines = base.pages[addr]?.lines || [];
      const mine = new Set(ownLines.flatMap((l, i) => (NOUGHT.test(l) ? [l.toLowerCase(), l.length < 24 ? `${(ownLines[i - 1] || '').toLowerCase()} > ${key(l)}` : key(l)] : [])));
      const known = (l, i) => (l.length < 24 ? mine.has(`${(p.lines[i - 1] || '').toLowerCase()} > ${key(l)}`) : mine.has(l.toLowerCase()) || mine.has(key(l)));
      const out = [];
      if (p.closed) { if (r.menu.includes(addr)) out.push(['SHUT', p.closed]); else continue; }
      const text = p.lines.join('\n');
      if (/could not load this (view|screen)|could not load/i.test(text)) out.push(['CRASH', p.lines.find((l) => /could not load/i.test(l)) + ' · ' + (p.lines[p.lines.findIndex((l) => /could not load/i.test(l)) + 1] || '')]);
      for (const e of p.errors) out.push(['ERROR', e]);
      for (const l of p.lines) if (/\bundefined\b|\bNaN\b|\bnull\b|\[object/.test(l)) out.push(['TEXT', l.slice(0, 160)]);
      for (const l of p.lines) if (CODE.test(l) || /\bwithheld\b/i.test(l)) out.push(['CODE', l.slice(0, 200)]);
      const n = [...new Set(p.lines.filter((l, i) => NOUGHT.test(l) && !TRUE_WORDS.test(l) && !known(l, i)))];
      for (const l of n) { const i = p.lines.indexOf(l); out.push(['NOUGHT', `${l.length < 24 && i > 0 ? `${p.lines[i - 1].slice(0, 60)} > ` : ''}${l.slice(0, 200)}`]); }
      if (!out.length) continue;
      faults += out.length; report.push({ role, ui, page: addr, id, api: p.api, out });
      console.log(`  #${addr}  [${[...new Set(p.api.map((a) => (a.status >= 400 ? a.status : a.withheld)))].join(' ')}]`);
      for (const [k, w] of out.slice(0, 14)) console.log(`     ${k.padEnd(6)} ${w}`);
    }
  }
}
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log(`\n${faults} lines to read, in ${join(OUT, 'report.json')}`);
await browser.close();
