/* THE SEVEN FORMS FILLED IN BESIDE A CAR, ON A PHONE, WHOLE.
   ─────────────────────────────────────────────────────────────────────────
   Handover, fine, accident, garage visit, cost, car file, recovered trip. Each
   is filled in and saved on the practice server at 360 px in light and 390 px
   in dark, with two taps on Save and the answer lost on the way back; then the
   button is pressed again, as the words on the screen say. test/phone_forms
   does the same for taking cash, and measures fields on fewer forms.

   What it found (2026-12-26), each held here:
     1. After a lost answer the Save of Recovered trip was off, and the Save of
        every form made with checkLine() was gone. The words said "Press the
        button again". The only button left asked the server afresh, which said
        "already recorded", with "It is a second payment" beside it on a
        recovered trip: one tap from a second record of the same money.
     2. A picture still being made smaller was left out of a handover without a
        word. An old phone takes seconds over one photo.
     3. The bar of dates, channels and fleets stood over the handover form.
        It governs nothing there, and other dates emptied the form.

   REVERSIONS (each run 2026-12-26, failed as named, then put back):
     cost_ui.js, the branch for `out.lost` out of checkLine → 4 fail on Fine: the
       button is not there, and nothing was sent again
     recovered.js, `save.disabled = !o.lost` out → the same 4 on Recovered trip
     garage_ui.js, `lost` not passed on → the same 4 on Recovered trip
     handover.js, `await work` out → the handover is checked without its picture
     cost_ui.js, `work ||` out of has() → the fine asks for the picture
     m/app.js, `oneRecord(id)` out → the bar stands over the handover form
     m/screens.js, oneRecord out of titleFor() → its heading says "This month"
     app.js, `oneRecord(state.view)` out → they stand over it on a wide screen */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 1500)}`)); };
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const photo = { name: 'car.png', mimeType: 'image/png', buffer: png };
const LOST = /The connection dropped before the answer came\. What you typed is still here/;
const get = async (path) => (await fetch(base + path)).json();
const dubai = (add = 0) => new Date(Date.now() + 4 * 36e5 + add * 864e5).toISOString().slice(0, 10);

const contexts = {};
const open = async (hash, width = 390, theme = 'light') => {
  const k = `${width}-${theme}`;
  contexts[k] ||= await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce', colorScheme: theme });
  const page = await contexts[k].newPage(); page.sent = []; page.lose = 0; page.errs = [];
  page.on('pageerror', (e) => page.errs.push(e.message));
  await page.route('**/api/**', async (route) => {
    const q = route.request(); if (q.method() === 'GET') return route.continue();
    /* The server does the work; `lose` answers never come back. */
    const r = await route.fetch(); const say = { path: new URL(q.url()).pathname, key: q.headers()['x-request-key'] || null, before: r.headers()['x-request-answered'] || null, status: r.status(), body: /json/.test(q.headers()['content-type'] || '') ? q.postDataJSON() : null, answer: await r.text() };
    page.sent.push(say);
    if (page.lose > 0 && !(say.body?.dry_run === true) && !/receipt/.test(say.path)) { page.lose -= 1; return route.abort('internetdisconnected'); }
    return route.fulfill({ response: r });
  });
  await page.goto(`${base}/?ui=phone#${hash}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.m-deck .depform', { timeout: 15000 });
  return page;
};
const F = (p, key) => p.locator(`.m-deck [data-field="${key}"] :is(input:not(.tl-i),select,textarea).depinput:visible`).first();
const set = async (p, key, v) => { await F(p, key).fill(v); await F(p, key).dispatchEvent('change'); };
const pick = async (p, key, i = 1) => { await p.waitForFunction(([k, n]) => document.querySelector(`.m-deck [data-field="${k}"] select`)?.options.length > n, [key, i]); await F(p, key).selectOption({ index: i }); };
const chip = (p, key, words) => p.locator(`.m-deck [data-field="${key}"] .depchip:visible`, { hasText: words }).first().click();
const by = (p) => p.locator('.m-deck .depform .depchip[data-by="ahsan"]:visible').first().click();
const shot = async (p, key) => { await F(p, key).setInputFiles(photo); await p.waitForFunction((k) => /Ready/.test(document.querySelector(`.m-deck [data-field="${k}"]`)?.innerText || ''), key); };
const sign = async (p, key) => { const c = p.locator(`.m-deck [data-field="${key}"] canvas`); await c.scrollIntoViewIfNeeded(); const b = await c.boundingBox(); await p.mouse.move(b.x + 30, b.y + 30); await p.mouse.down(); await p.mouse.move(b.x + 120, b.y + 70, { steps: 4 }); await p.mouse.up(); };
const tap = (p, words, n = 1) => p.locator('.m-deck .depactions .btn:visible', { hasText: words }).first().evaluate((b, k) => { for (let i = 0; i < k; i += 1) b.click(); }, n);
const deck = (p) => p.evaluate(() => document.querySelector('.m-deck').innerText);
const every = (p) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.m-deck .depform [data-field] :is(input:not(.tl-i),select,textarea).depinput')].filter((i) => i.type !== 'file').map((i) => [i.closest('[data-field]').dataset.field + i.id, i.value])));

/* What each form is filled with, what its two buttons say, where it goes, and
   how many records there are of it. `n` separates one run from the next. */
const cars = (await get('/api/cars/form')).cars.filter((c) => !c.left); const plates = cars.map((c) => c.plate); const bare = cars.filter((c) => !c.held_as).map((c) => c.plate);
const known = (await get('/api/costs/form')).cars.map((c) => c.plate);
const served = (await get('/api/garage/people')).rows.map((c) => c.plate); const month = dubai().slice(0, 7);
const inside = new Set(((g) => g.rows || g.visits || [])(await get('/api/garage/visits')).filter((v) => !v.back_at && !v.voided).map((v) => v.plate)); const free = served.filter((x) => !inside.has(x));
const FORMS = {
  'handover/new': { to: '/api/cars/handover', check: 'Check it', save: 'Save the handover', count: async () => (await get('/api/cars/handovers?from=2020-01-01&to=2030-01-01')).rows.length,
    async fill(p, n) { await pick(p, 'plate', 1 + n); await pick(p, 'from', 1); await pick(p, 'to', 2); await set(p, 'place', 'The office'); await set(p, 'km', '41200'); await shot(p, 'photo-front'); await sign(p, 'sign-from'); await sign(p, 'sign-to'); await set(p, 'note', 'one key only'); await by(p); } },
  fine: { to: '/api/fines', check: 'See what it will do', save: 'Save the fine', count: async () => (await get('/api/fines')).rows.length,
    async fill(p, n) { await set(p, 'number', `TEST-FINE-${n}`); await set(p, 'plate', known[n % known.length]); await set(p, 'amount', '300'); await set(p, 'day', dubai(-2)); await set(p, 'time', '14:05'); await set(p, 'reason', 'speed'); await shot(p, 'proof'); await by(p); } },
  'accident/new': { to: '/api/accidents/record', save: 'Record the accident', count: async () => { const a = await get('/api/accidents'); return (a.rows || a.accidents).length; },
    async fill(p, n) { await set(p, 'plate', plates[n]); await set(p, 'place', 'Road one'); await set(p, 'no_driver_why', 'it was parked'); await chip(p, 'fault', 'Not decided'); await set(p, 'what_happened', 'a mark on the left door'); await by(p); } },
  'garage-visit/new': { to: '/api/garage/visit', save: 'Open the visit', count: async () => { const g = await get('/api/garage/visits'); return (g.rows || g.visits).length; },
    async fill(p, n) { await set(p, 'plate', free[n]); await pick(p, 'work_type', 1); await set(p, 'reason', 'noise from the front wheel'); await by(p); } },
  'record-cost': { to: '/api/costs/entry', check: 'See what it will do', save: 'Save', count: async () => (await get(`/api/costs/entries?month=${month}`)).entries.length,
    async fill(p, n) { const v = await p.evaluate(() => [...document.querySelectorAll('.m-deck [data-field="category"] optgroup[label="Office"] option')][0].value); await F(p, 'category').selectOption(v); await set(p, 'net', `${100 + n}`); if (await F(p, 'vat').isVisible()) await set(p, 'vat', '5'); if (await p.locator('.m-deck [data-field="fleet_id"] select:visible').count()) await pick(p, 'fleet_id', 1); await set(p, 'description', `paper for the office ${n}`); await shot(p, 'proof'); await by(p); } },
  'record-car': { to: '/api/cars/holding', check: 'See what it will do', save: 'Save', count: async () => (await get('/api/cars/form')).cars.filter((c) => c.held_as).length,
    async fill(p, n) { await set(p, 'plate', bare[n]); await chip(p, 'held_as', /leas/i); await set(p, 'from_day', dubai(-30)); await set(p, 'owner', 'A leasing company'); await shot(p, 'proof'); await set(p, 'note', 'typed beside the car'); await by(p); } },
  'recovered-trip': { to: '/api/unbooked/money', check: 'Preview', save: 'Save', count: async () => (await get('/api/unbooked/to-receive')).rows.reduce((a, x) => a + x.received, 0) / 10,
    async fill(p) { await set(p, 'amount', '10'); if (await F(p, 'photo').isVisible()) await shot(p, 'photo'); await set(p, 'note', 'he paid a part'); await by(p); } },
};

const only = process.env.ONLY_FORM;
for (const [hash, f] of Object.entries(FORMS)) {
  if (only && !hash.startsWith(only)) continue;
  console.log(`\n${hash}`);
  let n = 0;
  for (const [w, theme] of [[360, 'light'], [390, 'dark']]) {
    const p = await open(hash, w, theme); const at = `${w} ${theme}`;
    try {
      await f.fill(p, n); n += 1;
      const before = await f.count(); const typed = await every(p); const isSave = (s) => s.path === f.to && s.body?.dry_run !== true;
      if (f.check) { await tap(p, f.check); await p.waitForFunction((s) => [...document.querySelectorAll('.m-deck .depactions .btn')].some((b) => b.textContent.startsWith(s) && b.offsetParent && !b.disabled), f.save, { timeout: 8000 }); }
      const button = f.save;
      p.lose = 1; await tap(p, button, 2);
      await p.waitForFunction(() => /connection dropped/.test(document.querySelector('.m-deck').innerText), null, { timeout: 8000 });
      check(`${at}: two taps send one save`, p.sent.filter(isSave).length === 1 && p.sent.filter(isSave)[0].status === 200, p.sent.filter(isSave));
      check(`${at}: the answer was lost, and it says so with every field still filled in`, LOST.test(await deck(p)) && JSON.stringify(await every(p)) === JSON.stringify(typed), [typed, await every(p)]);
      const again = p.locator('.m-deck .depactions .btn:visible', { hasText: button });
      check(`${at}: "press the button again": the button is there and works`, await again.count() > 0 && await again.first().isEnabled(), await p.evaluate(() => [...document.querySelectorAll('.m-deck .depactions .btn')].filter((b) => b.offsetParent).map((b) => `${b.textContent}${b.disabled ? ' (off)' : ''}`)));
      if (await again.count() && await again.first().isEnabled()) { await again.first().click(); await p.waitForTimeout(900); }
      const saves = p.sent.filter(isSave); check(`${at}: pressed again, it is the same record`, saves.length === 2 && saves[1].before === 'before' && saves[1].status === 200, saves.map((s) => [s.status, s.before, s.answer.slice(0, 200)]));
      const after = await f.count(); check(`${at}: one record more, and not two`, after === before + 1, [before, after]);
      check(`${at}: nothing was thrown`, !p.errs.length, p.errs);
    } catch (e) { check(`${at}: the form could be filled in and saved`, false, `${String(e.message).slice(0, 300)} :: ${JSON.stringify(p.sent.map((s) => [s.path, s.status, s.answer.slice(0, 200)]))}`); }
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/after-${hash.replace('/', '_')}-${w}-${theme}.png` });
    await p.close();
  }
}

if (!only || only === 'rest') {
  console.log('\na picture still being made smaller when the form is sent');
  {
    const p = await open('handover/new'); await pick(p, 'plate', 4); await pick(p, 'from', 1); await set(p, 'unsigned', 'nobody has a pen'); await by(p);
    await p.evaluate(() => { const real = window.createImageBitmap; window.createImageBitmap = async (...a) => { await new Promise((r) => { setTimeout(r, 900); }); return real(...a); }; });
    await F(p, 'photo-front').setInputFiles(photo); await tap(p, 'Check it');
    await p.waitForFunction(() => [...document.querySelectorAll('.m-deck .depactions .btn')].some((b) => b.textContent === 'Save the handover' && b.offsetParent && !b.disabled), null, { timeout: 8000 });
    const asked = p.sent.filter((s) => s.path === '/api/cars/handover'); check('a handover waits for it and is checked with it', asked.length === 1 && /^[0-9a-f]{64}$/.test(asked[0].body.photos.front || ''), asked.map((s) => s.body?.photos)); await p.close();
  }
  {
    const p = await open('fine'); await FORMS.fine.fill(p, 7);
    await p.evaluate(() => { const real = window.createImageBitmap; window.createImageBitmap = async (...a) => { await new Promise((r) => { setTimeout(r, 900); }); return real(...a); }; });
    await F(p, 'proof').setInputFiles({ ...photo, name: 'another.png' }); await tap(p, 'See what it will do'); await p.waitForTimeout(1800);
    const asked = p.sent.filter((s) => s.path === '/api/fines'); check('a fine does not ask for the picture that was just chosen, and goes with it', asked.length === 1 && /^[0-9a-f]{64}$/.test(asked[0].body.receipt_sha || ''), [asked.map((s) => s.body), (await deck(p)).slice(-300)]); await p.close();
  }

  console.log('\nno bar of dates over a form it does not govern');
  {
    const bar = (p) => p.evaluate(() => { const c = document.querySelector('.ak-ctl'); return Boolean(c && c.getBoundingClientRect().height > 0); });
    const p = await open('handover/new'); const top = (await p.evaluate(() => document.body.innerText)).slice(0, 80); check('the handover form has none, and does not say "This month"', !(await bar(p)) && !/this month/i.test(top), [await bar(p), top]);
    await p.goto(`${base}/?ui=phone#handover`, { waitUntil: 'networkidle' }); await p.waitForTimeout(400); check('the list of handovers keeps it', await bar(p)); await p.close();
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); const said = [];
    for (const h of ['handover/new', 'handover']) { await p.goto(`${base}/?ui=desktop#${h}`); await p.waitForSelector('#view .panel, #view form, #view .depform'); await p.waitForLoadState('networkidle'); said.push((await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ')); }
    check('and so on a wide screen: no dates, platforms and fleets over the form, and the list has them', !/This month|All platforms|Both fleets/.test(said[0]) && /This month.*All platforms.*Both fleets/.test(said[1]), said.map((x) => x.slice(300, 700))); await ctx.close();
  }
  }

  console.log('\nfields, controls, the camera and the width, at 360 and 390 px, light and dark');
  for (const [w, theme] of [[360, 'light'], [360, 'dark'], [390, 'light'], [390, 'dark']]) {
    const bad = [];
    for (const hash of Object.keys(FORMS)) {
      const p = await open(hash, w, theme);
      const r = await p.evaluate(() => { const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; }; const box = '.m-deck .depform'; const h = (e) => e.getBoundingClientRect();
        const name = (e) => `${e.closest('[data-field]')?.dataset.field || e.textContent.trim().slice(0, 20)} ${Math.round(h(e).width)}x${Math.round(h(e).height)} ${getComputedStyle(e).fontSize}`;
        const f = [...document.querySelectorAll(`${box} :is(input:not([type=checkbox]):not([type=radio]), select, textarea)`)].filter(vis); const all = [...f, ...[...document.querySelectorAll(`${box} button, ${box} a.btn`)].filter(vis)];
        return { n: f.length, small: f.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map(name), low: all.filter((e) => h(e).height < 43.5 || h(e).width < 43.5).map(name), out: all.filter((e) => h(e).right > innerWidth + 1 || h(e).left < 0).map(name), wide: document.documentElement.scrollWidth > innerWidth,
          camera: [...document.querySelectorAll(`${box} input[type=file]`)].filter((e) => vis(e) && !/csv/.test(e.accept) && e.getAttribute('capture') !== 'environment' && !e.parentElement.querySelector('.dep-camera')).map(name) }; });
      if (!r.n || r.small.length || r.low.length || r.out.length || r.wide || r.camera.length || p.errs.length) bad.push([hash, r, p.errs]); await p.close();
    }
    check(`${w} ${theme}: every field 16 px or more, every control 44 px, nothing past the edge, a camera at every picture`, !bad.length, bad);
  }
}

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
