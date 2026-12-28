/* THE RIG OF THE CAR AND UPKEEP PAGES (fine_page, garage_second_page, add_car_page,
   service_page, parts_page): the page and its menu from the practice server, the
   addresses under test from the real routes over PGlite, cut to a role's rights as
   the server cuts them. Made-up cars and people only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { shapeBody } from '../api/access/shape.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLES } from '../api/public/access_model.js';

export async function rig(routes) {
  const tally = { pass: 0, fail: 0 };
  const check = (n, ok, x = '') => { if (ok) { tally.pass += 1; console.log(`  ✓ ${n}`); } else { tally.fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x.slice(0, 900) : JSON.stringify(x)?.slice(0, 900)}`); } };
  const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
  await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine Transports LLC'), ('egari', 'Egari Luxury') ON CONFLICT DO NOTHING`);
  const real = await mountAll(pg, {}); const api = `http://127.0.0.1:${real.port}`;
  const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const get = async (p) => { const r = await fetch(api + p); return { status: r.status, body: await r.json().catch(() => null) }; };
  const post = async (p, b) => { const r = await fetch(api + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const browser = await launchChromium();
  const open = async ({ role = null, width = 1440, phone = false, dark = false } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light', isMobile: phone, hasTouch: phone });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
    if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null,
      fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
    await page.route(routes, async (x) => {
      const u = new URL(x.request().url()); const resp = await x.fetch({ url: `${api}${u.pathname}${u.search}` });
      if (!r || x.request().method() !== 'GET' || resp.status() !== 200 || !/json/.test(resp.headers()['content-type'] || '')) return x.fulfill({ response: resp });
      return x.fulfill({ response: resp, json: shapeBody(await resp.json(), lookupEntry('GET', u.pathname), lv).body });
    });
    const root = phone ? '.m-deck' : '#view';
    const words = async (sel = root) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    const go = async (hash) => { await page.goto(`${base}/?ui=${phone ? 'phone' : 'desktop'}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(350); };
    /* What the house allows nowhere: wider than the screen, text under 12 px on a
       phone (the desktop's own small step is 11.57), a
       control under 44 px on a phone, a word on the screen that is code. The phone
       draws in .m-deck: read at #view, an empty box had no fault (2026-12-28), so
       a page with nothing on it is a fault itself. The label over a field and
       the "notes" button are the
       house's own 10.8 px on the desktop. */
    const faults = () => page.evaluate(([small, at]) => {
      const out = []; const root = document.querySelector(at); if (!root?.innerText.trim()) return ['nothing is drawn']; const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`wide ${document.documentElement.scrollWidth}`);
      for (const e of root.querySelectorAll('*')) { if (!vis(e) || e.closest('svg,.sr')) continue; if (!small && e.closest('.deplabel,.fx-more')) continue; const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (own && parseFloat(getComputedStyle(e).fontSize) < (small ? 11.99 : 11.5)) out.push(`small text ${parseFloat(getComputedStyle(e).fontSize)} ${e.textContent.trim().slice(0, 30)}`);
        if (small && e.matches('button,select,input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file])') && e.getBoundingClientRect().height < 43.5) out.push(`low control ${Math.round(e.getBoundingClientRect().height)} ${(e.textContent || e.name || e.type).trim().slice(0, 30)}`); }
      if (/\b(undefined|NaN|null|\[object)\b/.test(root.innerText)) out.push(`code word ${root.innerText.match(/.{0,30}\b(undefined|NaN|null|\[object)\b.{0,30}/)[0]}`);
      return [...new Set(out)].slice(0, 12);
    }, [phone || width < 600, root]);
    return { page, errs, words, go, faults, close: () => ctx.close(), by: (who) => page.locator(`${root} [data-by="${who}"]:visible`).first().click() };
  };
  const end = async () => { await browser.close(); real.server.close(); srv.close(); console.log(`\n${tally.pass} passed, ${tally.fail} failed`); process.exit(tally.fail ? 1 : 0); };
  return { check, q, api, base, get, post, open, end };
}
export const box = (k) => `:is(#view,.m-deck) [data-field="${k}"] :is(input,select,textarea)`;
export const chip = (k, code) => `:is(#view,.m-deck) [data-field="${k}"] [data-code="${code}"]`;
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
