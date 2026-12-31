/* THE WAY BACK, in a real browser (api/public/wayback.js; docs/AUDIT.md
   "2026-12-29: finding your way on the desktop").
   ─────────────────────────────────────────────────────────────────────────
   What was measured there: a person who opened the 40th driver and pressed Back was
   put at the TOP of the list, because every page starts empty and the browser had
   nowhere to scroll to; and a detail page said "Drivers" whichever page it had been
   opened from. Held here:

   1. Back puts the reader at the same row, at the same height on the screen, with
      the focus on the link they pressed and the row marked for a moment.
   2. The page says "Back to <the page it was opened from>", and pressing it is the
      browser's own Back: the same row, and no new entry.
   3. The tabs of a detail page do not lose the way: "Back to" still leads out.
   4. Opened by its own address there is no "Back to": the usual parent, with an arrow.
   5. The menu keeps the page it was opened from lit.
   6. A hand on the page ends it: nothing scrolls under somebody who is scrolling.
   7. No page writes over the history's own note of where it is. */
import { readFileSync, readdirSync } from 'node:fs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

console.log('\n7 · nobody writes over the note');
{
  const pub = new URL('../api/public/', import.meta.url); const bad = [];
  for (const d of ['', 'm/']) for (const f of readdirSync(new URL(d, pub)).filter((x) => x.endsWith('.js'))) if (/(replace|push)State\(\s*(null|\{\}|undefined)/.test(readFileSync(new URL(d + f, pub), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''))) bad.push(d + f);
  check('every replaceState carries history.state on', !bad.length, bad.join(' '));
}

const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`; const browser = await launchChromium(); const errs = [];
const ready = async (page) => { await page.waitForFunction(() => document.querySelector('#app.ak-shell') && document.querySelector('#view')?.childElementCount && !document.querySelector('#view .skel'), null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(500); };
async function open(hash, { width = 1440 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block', reducedMotion: 'reduce' }); const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${hash}: ${String(e).slice(0, 160)}`));
  await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'load' }); await ready(page); return { ctx, page };
}
/* Press the last link of this kind on the page, half way down the window; say where it stood. */
const press = async (page, sel) => {
  const at = await page.evaluate((s) => { const l = [...document.querySelectorAll(s)].filter((a) => a.getClientRects().length); const a = l[l.length - 1]; if (!a) return null; a.scrollIntoView({ block: 'center' }); return { href: a.getAttribute('href'), top: a.getBoundingClientRect().top, y: scrollY, n: l.length, text: a.textContent.trim() }; }, sel);
  if (!at) throw new Error(`no link ${sel}`);
  await page.waitForTimeout(150); at.top = await page.evaluate(([s, h]) => { const l = [...document.querySelectorAll(s)].filter((a) => a.getClientRects().length && a.getAttribute('href') === h); const a = l[l.length - 1]; const t = a.getBoundingClientRect().top; a.click(); return t; }, [sel, at.href]);
  await page.waitForTimeout(150); await ready(page); return at;
};
/* A page is drawn again each time a server answer differs from this browser's copy,
   and the fixtures' answers carry the time of day, so they always do: the place is
   asked for until two looks in a row agree on it, and never for more than 9 s. */
const where = async (page, at) => { let ok = 0, w = null; for (let i = 0; i < 60; i++) { w = await stand(page, at); ok = Math.abs(w.top - at.top) <= 2 && w.focus ? ok + 1 : 0; if (ok === 2) return w; await page.waitForTimeout(150); } return w; };
const stand = (page, at) => page.evaluate((h) => { const l = [...document.querySelectorAll('#view a')].filter((a) => a.getAttribute('href') === h && a.getClientRects().length); const a = l[l.length - 1]; return { hash: location.hash, top: a?.getBoundingClientRect().top, y: scrollY, focus: document.activeElement?.getAttribute('href') === h, marked: !!document.querySelector('.came-back'), len: history.length }; }, at.href);
const crumb = (page) => page.evaluate(() => { const c = document.querySelector('#crumb'); const a = c?.querySelector('a.bk'); return { shown: !!c && c.style.display !== 'none' && c.getClientRects().length > 0, back: a?.textContent.trim() || null, arrow: !!a?.querySelector('.ico'), lit: [...document.querySelectorAll('#nav .nv-a.on')].map((x) => x.dataset.page).join() }; });
const parts = []; const part = (name, fn) => parts.push(async () => { try { await fn(); } catch (e) { check(`${name} ran to its end`, false, String(e.message).split('\n')[0]); } });

for (const [list, sel, name, lit] of [['drivers', '#view tbody a[href^="#driver/"]', 'Drivers', 'drivers'], ['vehicles', '#view tbody a[href^="#vehicle/"]', 'Cars', 'vehicles'], ['low-performers', '#view a[href^="#driver/"]', 'Below target', null], ['trips', '#view tbody a[href^="#trip/"]', 'Every booking', 'trips']]) part(`#${list}`, async () => {
  const { ctx, page } = await open(list); const at = await press(page, sel); const c = await crumb(page);
  check(`${name}: a page opened from it says so`, c.shown && c.back === `Back to ${name}` && c.arrow, JSON.stringify([c, at]));
  if (lit) check('…and the menu keeps it lit', c.lit === lit, c.lit);
  const n = await page.evaluate(() => history.length); await page.goBack(); await ready(page); const b = await where(page, at);
  check(`Back is at the same row, at the same height (${Math.round(at.top)}px, scrolled ${Math.round(at.y)}px)`, b.hash.startsWith(`#${list}`) && Math.abs(b.top - at.top) <= 2, JSON.stringify([at, b]));
  check('…with the focus on what was pressed', b.focus, JSON.stringify(b));
  await page.goForward(); await ready(page); await page.click('#crumb a.bk'); await ready(page); const d = await where(page, at);
  check('"Back to" is the same step: the same row, no new entry', d.hash.startsWith(`#${list}`) && Math.abs(d.top - at.top) <= 2 && d.len === n, JSON.stringify([at, d, n])); await ctx.close();
});

part('tabs', async () => {
  const { ctx, page } = await open('drivers'); const at = await press(page, '#view tbody a[href^="#driver/"]');
  for (let i = 2; i <= 4; i++) { await page.click(`#view .tabs a:nth-child(${i})`); await ready(page); }
  const c = await crumb(page); check('three tabs later it still says where it was opened from', c.back === 'Back to Drivers', JSON.stringify(c));
  await page.click('#crumb a.bk'); await ready(page); const b = await where(page, at); check('…and leads straight back to the row', b.hash.startsWith('#drivers') && Math.abs(b.top - at.top) <= 2, JSON.stringify([at, b])); await ctx.close();
});

part('its own address', async () => {
  const { ctx, page } = await open('driver/drv-0'); const c = await crumb(page);
  check('opened by its own address: the usual parent with an arrow, and no "Back to"', c.shown && c.back === 'Drivers' && c.arrow, JSON.stringify(c));
  await page.click('.nv-sec[data-sec="Fleet"] .nv-b'); await page.waitForTimeout(350); await page.click('.nv-sec[data-sec="Fleet"] .nv-a[data-page="garage"]'); await ready(page);
  const g = await crumb(page); check('a page of the menu has no way back of its own', !g.shown, JSON.stringify(g)); await ctx.close();
});

/* The wheel is turned the moment the row is back in its place, while the page is still
   being held: a check that waited for the page to settle first passed with the letting
   go taken out (2026-12-29). */
part('a hand on the page', async () => {
  const { ctx, page } = await open('drivers'); const at = await press(page, '#view tbody a[href^="#driver/"]'); await page.mouse.move(700, 400);
  await page.goBack(); let w = null; for (let i = 0; i < 300; i++) { w = await stand(page, at); if (Math.abs(w.top - at.top) <= 2) break; await page.waitForTimeout(20); }
  await page.mouse.wheel(0, -300); await page.waitForTimeout(700); const after = await stand(page, at);
  check('once the reader scrolls, nothing moves the page again', Math.abs(w.top - at.top) <= 2 && Math.abs(after.top - at.top - 300) <= 40, JSON.stringify([at.top, w.top, after.top])); await ctx.close();
});

/* Two fresh answers close together, as when a collector has just finished: the page is
   drawn twice, the second time while the first is a skeleton at the top. */
/* Left while the page is drawn again: nothing is on it yet, and the place of that empty
   page was written over the reader's own (2026-12-30). The state is made as app.js makes
   it, keep and empty and hold, and the page is left in the same breath. */
part('left during a redraw', async () => {
  const { ctx, page } = await open('vehicles'); const at = await press(page, '#view tbody a[href^="#vehicle/"]');
  await page.goBack(); await ready(page); await where(page, at);
  await page.evaluate(async () => {
    const way = await import('/wayback.js'); const v = document.getElementById('view');
    way.wayKeep(); v.innerHTML = ''; scrollTo(0, 0); way.wayHold(v); history.forward();
  });
  await page.waitForFunction(() => location.hash.startsWith('#vehicle/')); await ready(page);
  await page.click('#crumb a.bk'); await ready(page); const d = await where(page, at);
  check('a list left while it is drawn again is come back to at the reader\u2019s row, not at the empty page\u2019s place',
    d.hash.startsWith('#vehicles') && Math.abs(d.top - at.top) <= 2 && d.focus, JSON.stringify([at, d])); await ctx.close();
});

part('fresh figures', async () => {
  const { ctx, page } = await open('drivers'); await page.waitForTimeout(1500); await page.evaluate(() => scrollTo(0, 900)); await page.waitForTimeout(300); const y0 = await page.evaluate(() => scrollY);
  const fresh = () => page.evaluate(() => window.dispatchEvent(new CustomEvent('data:refreshed', { detail: { path: '/api/kpis' } })));
  await fresh(); await page.waitForFunction(() => scrollY < 400, null, { timeout: 5000, polling: 10 }).catch(() => {}); await fresh(); await page.waitForTimeout(400); await ready(page); await page.waitForTimeout(1500);
  const y1 = await page.evaluate(() => scrollY); check('a page drawn again, twice, stays where the reader is', y0 > 800 && Math.abs(y1 - y0) <= 2, JSON.stringify([y0, y1]));
  await fresh(); await page.waitForTimeout(700); check('…with nothing marked as come back to', await page.$$eval('.came-back', (l) => l.length) === 0); await ctx.close();
});

await Promise.all(parts.map((p) => p()));
check('nothing thrown', !errs.length, errs.join(' | '));
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
