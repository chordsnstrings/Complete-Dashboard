/* One place that knows how to launch Chromium.
   ─────────────────────────────────────────────────────────────────────────
   Playwright resolves its browser from its own version: 1.62 looks for
   chromium-1234 under PLAYWRIGHT_BROWSERS_PATH and refuses to launch when it
   finds only chromium-1194 — printing "run npx playwright install", which the
   sandboxed environments this runs in block, and which would download a second
   copy of a browser that is already on disk. Every browser script here grew
   the same workaround (a hand-set PW_CHROME), which meant every fresh shell
   hit the same crash first and every runbook carried the same env var.

   Resolution order:
     1. PW_CHROME — an explicit override always wins.
     2. Playwright's own registry — the right answer when versions match.
     3. Whatever chromium* build actually exists under PLAYWRIGHT_BROWSERS_PATH
        (newest build number first), plus the /opt/pw-browsers/chromium symlink
        the environment maintains for exactly this case.

   The fallback is a resolver, not a pin: when the image and the package are in
   step this module adds nothing, and when they drift it keeps every script
   working instead of every script failing identically. */
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function chromiumPath() {
  if (process.env.PW_CHROME && existsSync(process.env.PW_CHROME)) return process.env.PW_CHROME;
  try {
    const p = chromium.executablePath();
    if (p && existsSync(p)) return p;
  } catch { /* registry entry missing — fall through to the scan */ }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  const stable = join(root, 'chromium');            // env-maintained symlink
  if (existsSync(stable)) return stable;
  try {
    const builds = readdirSync(root)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const b of builds) {
      const bin = join(root, b, 'chrome-linux', 'chrome');
      if (existsSync(bin)) return bin;
    }
  } catch { /* no browsers dir at all — let launch() produce the real error */ }
  return null;
}

/* A file that moved its clock (clock_midmonth.mjs) moves its pages' clock too:
   a page that says "today" for itself would be on another day than its server. */
function onTheSameClock(browser) {
  const ms = globalThis.testClockShift;
  if (!ms) return browser;
  const script = `{ const Real = Date; globalThis.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + ${ms}); } static now() { return Real.now() + ${ms}; } }; }`;
  const context = browser.newContext.bind(browser);
  browser.newContext = async (o) => { const c = await context(o); await c.addInitScript(script); return c; };
  browser.newPage = async (o) => { const c = await browser.newContext(o); const p = await c.newPage(); p.once('close', () => c.close().catch(() => {})); return p; };
  return browser;
}
export function launchChromium(opts = {}) {
  const p = chromiumPath();
  return chromium.launch({ ...(p ? { executablePath: p } : {}), ...opts }).then(onTheSameClock);
}

/* FOCUS (api/public/focus.js, 2026-10-22) folds each long explanation under
   its panel's "ⓘ notes". A test that asserts what a page SAYS in its method
   or policy text opens the notes first, as a reader would; focus_layout
   proves that opening them shows exactly what folding off shows. */
export async function openNotes(page) {
  await page.$$eval('.fx-more[aria-expanded="false"]', (bs) => bs.forEach((b) => b.click()));
}

/* A FORM THAT HAS ALL IT NEEDS CHECKS ITSELF (cost_ui.js checkLine, OPS,
   2026-12-30), so the button "Check it" is sometimes gone by the time a test
   presses it: a person presses Save there. This presses the button where it still
   stands, presses "I have read it" where the check found something to read, and is
   content where the form was checked already. */
export async function pressed(loc) {
  const p = loc.page(); const read = p.getByRole('button', { name: 'I have read it', exact: true }).first();
  for (let i = 0; i < 40; i += 1) {
    if (await loc.isVisible().catch(() => false)) { if (await loc.click({ timeout: 1500 }).then(() => true, () => false)) return; }
    if (i > 2 && await read.isVisible().catch(() => false)) { await read.click(); return; }
    if (i > 2 && await p.locator('.c-check:not(:empty) + .depactions .btn.primary').locator('visible=true').count()) return;
    await p.waitForTimeout(100);
  }
  await loc.click();
}
