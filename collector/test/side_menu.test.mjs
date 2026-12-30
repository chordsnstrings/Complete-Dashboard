/* THE MENU ON THE LEFT, in a real browser (docs/AUDIT.md "2026-12-29: finding your
   way on the desktop"; api/public/sidemenu.js, icons.js, finder.js, menu.js).
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-29: "remember the menu should be retractable and with micro
   animations and preferably with icons that over the time will be easier to
   understand". Held here, each with what makes it fail:

   1. MARKS: every name has a drawing of its own, and no two share one: a mark that
      means two pages teaches nothing. Every one is a real drawing.
   2. FOLDING: open where the window is wide, its icons where it is not; the button
      and the [ key fold it; the choice outlives a reload; the page takes the room.
   3. FOLDED: a section says its name and shows its lines beside its icon, under the
      hand and for the keyboard, and Escape gives the focus back.
   4. ONE ROW: at most one row of tabs on any page; a page's own tabs are the Show
      list beside the title, in the same order, with the same addresses.
   5. MY PAGES: a pin adds and takes off, a desk brings its own list, both are kept,
      and a page the reader may not open is on no list.
   6. ONE BOX: a page by its name or by an everyday word, a driver by any word of
      the name, a car by part of its plate; the keyboard opens what is lit.
   7. A NARROW WINDOW: a drawer that takes the focus, lets nothing behind it be
      pressed, and shuts on Escape and on a choice.
   8. THE ROOM: a page beside the open menu is laid out for the room it has, not for
      the window: the leading figure stands on one line, the columns fold in time.
   9. MOVEMENT: a mark moves once under the hand, and nothing does for a reader who
      asked for less of it. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { ROLES } from '../api/public/access_model.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const M = await import('../api/public/menu.js');
const { ICONS, icon } = await import('../api/public/icons.js');
const F = await import('../api/public/finder.js');

console.log('\n1 · the marks');
{
  const all = [...M.SECTIONS.map((s) => [s.id, s.ic]), ...M.PLACES.map((id) => [id, M.placeOf(id).ic])];
  const pages = M.PLACES.map((id) => M.placeOf(id).ic);
  check(`every section and every one of the ${pages.length} names has a drawing`, all.every(([, ic]) => ICONS[ic]), JSON.stringify(all.filter(([, ic]) => !ICONS[ic])));
  check('no two pages share one', new Set(pages).size === pages.length, pages.filter((x, i) => pages.indexOf(x) !== i).join(' '));
  check('no two sections share one', new Set(M.SECTIONS.map((s) => s.ic)).size === M.SECTIONS.length);
  check('a drawing is lines only: no colour of its own, no name of its own', Object.keys(ICONS).every((k) => /^<svg class="ico"[^>]*aria-hidden="true"/.test(icon(k)) && !/fill="(?!none|currentColor)|stroke="#|<text|<title/.test(icon(k))));
}

console.log('\n6a · everyday words');
{
  const ids = new Set(M.PLACES); const bad = Object.entries(F.WORDS).flatMap(([w, l]) => l.filter((x) => !ids.has(x)).map((x) => `${w}: ${x}`));
  check('every everyday word leads to pages that exist', !bad.length, bad.join(', '));
  const top = (q) => F.findPages(q, () => true).slice(0, 4).map((p) => p.label);
  for (const [q, want] of [['salary', 'Driver pay'], ['tolls', 'Salik'], ['crash', 'Accidents'], ['black trips', 'Unauthorized trips'], ['fuel', 'Vehicle costs'], ['visa', 'HR documents'], ['repair', 'Garage'], ['income st', 'Income Statement'], ['cash held', 'Cash held by drivers'], ['lock', 'Tesla control']])
    check(`"${q}" finds ${want}`, top(q).includes(want), top(q).join(', '));
  check('a page is first under its own name', top('garage')[0] === 'Garage' && top('drivers')[0] === 'Drivers' && top('today')[0] === 'Today', [top('garage')[0], top('drivers')[0], top('today')[0]].join());
  check('a page the reader may not open is not found', !F.findPages('garage', (p) => p.id !== 'garage').some((p) => p.id === 'garage'));
  const people = [{ person_id: 1, name: 'Omar Farouk Said' }, { person_id: 2, name: 'Said Karim' }];
  check('a driver by any word of the name, in any order', F.findPeople(people, 'said om').length === 1 && F.findPeople(people, 'said')[0].person_id === 2 && !F.findPeople(people, 'arouk').length);
  check('a car by part of its plate, spaces or not', F.findCars([{ plate: 'L45235' }, { plate: 'X10018' }], '1001')[0].plate === 'X10018' && F.findCars([{ plate: 'L45235' }], 'l 452')[0].plate === 'L45235' && !F.findCars([{ plate: 'L45235' }], '4').length);
}

const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`; const browser = await launchChromium();
const errs = [];
async function open(hash, { width = 1440, height = 900, store = {}, q = '', ctx: made = null, reduce = false, me = null } = {}) {
  const ctx = made || await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', reducedMotion: reduce ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${hash}: ${String(e).slice(0, 160)}`));
  if (!made) await page.addInitScript((s) => { try { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) == null) localStorage.setItem(k, v); } catch { /* */ } }, store);
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  await page.goto(`${base}/?ui=desktop${q}#${hash}`, { waitUntil: 'load' });
  /* Nothing listens to a key before the menu is drawn, and that waits for the answer about who is signed in. ready() goes on after 15 s
     whatever came: with that answer 17 s late "/" was pressed at an empty page (2026-12-30, seen once in a full run). */
  await page.waitForSelector('#app.ak-shell', { timeout: 90000 }); await ready(page); return { ctx, page };
}
const ready = async (page) => { await page.waitForFunction(() => document.querySelector('#app.ak-shell') && document.querySelector('#view')?.childElementCount && !document.querySelector('#view .skel'), null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(250); };
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(150); await ready(page); };
const see = (page) => page.evaluate(() => { const w = (s) => document.querySelector(s)?.getBoundingClientRect(); return {
  nav: document.documentElement.dataset.nav, rail: Math.round(w('#rail').width), main: Math.round(w('.main').left), exp: document.querySelector('#navFold').getAttribute('aria-expanded'), says: document.querySelector('#navFold .lb').textContent,
  on: [...document.querySelectorAll('#nav .nv-a.on')].map((a) => a.dataset.page), here: document.querySelector('.nv-sec.here')?.dataset.sec, open: [...document.querySelectorAll('.nv-sec.open')].map((s) => s.dataset.sec), kept: localStorage.getItem('fleet.nav') }; });

const parts = [];
const part = (name, fn) => parts.push(async () => { try { await fn(); } catch (e) { check(`${name} ran to its end`, false, String(e.message).split('\n')[0]); } });

part('2 · folding', async () => {
  const { ctx, page } = await open('income');
  const a = await see(page);
  check('on a wide window it stands open, and the page begins where it ends', a.nav === 'open' && a.rail === 244 && a.main === 244 && a.kept === null, JSON.stringify(a));
  await page.click('#navFold'); await page.waitForTimeout(400); const b = await see(page);
  check('its button folds it to its icons, and the page takes the room', b.nav === 'mini' && b.rail === 60 && b.main === 60 && b.exp === 'false' && b.kept === 'mini', JSON.stringify(b));
  await page.reload({ waitUntil: 'load' }); await ready(page); const c = await see(page);
  check('…and it is still folded after a reload', c.nav === 'mini' && c.rail === 60, JSON.stringify(c));
  await page.keyboard.press('['); await page.waitForTimeout(400); const d = await see(page);
  check('the [ key opens it again', d.nav === 'open' && d.rail === 244 && d.says === 'Fold the menu', JSON.stringify(d));
  await go(page, 'deposits'); const typed = await page.evaluate(() => { const i = document.createElement('input'); document.querySelector('#view').prepend(i); i.focus(); return document.activeElement === i; });
  await page.keyboard.type('[/'); const e = await see(page);
  check('…but not while somebody is typing', typed && e.nav === 'open' && !(await page.$('.finder')), JSON.stringify(e));
  await ctx.close();
  const n = await open('income', { width: 1100 }); const f = await see(n.page);
  check('in a window under 1200 it starts folded, unasked', f.nav === 'mini' && f.rail === 60 && f.kept === null, JSON.stringify(f));
  await n.page.setViewportSize({ width: 1440, height: 900 }); await n.page.waitForTimeout(200);
  check('…and opens when the window grows', (await see(n.page)).nav === 'open'); await n.ctx.close();
});

part('2b · what is lit', async () => {
  const { ctx, page } = await open('garage'); const a = await see(page);
  check('the page on screen is the one lit line, in the one open section', a.on.join() === 'garage' && a.here === 'Fleet' && a.open.join() === 'Fleet', JSON.stringify(a));
  await go(page, 'parts'); const b = await see(page);
  check('another tab of the line keeps the line lit', b.on.join() === 'garage', JSON.stringify(b));
  await go(page, 'drivers'); const c = await see(page);
  check('a page of My pages is lit there, and only there', c.on.length === 1 && await page.evaluate(() => !!document.querySelector('.nv-my .on')), JSON.stringify(c));
  await page.click('.nv-sec[data-sec="Finance"] .nv-b'); await page.waitForTimeout(350); const d = await see(page);
  check('a section opens where it stands, shutting the other, and no page is opened by it', d.open.join() === 'Finance' && await page.evaluate(() => location.hash) === '#drivers', JSON.stringify(d));
  const links = await page.evaluate(() => [...document.querySelectorAll('.nv-sec')].map((s) => [s.dataset.sec, [...s.querySelectorAll('a')].map((x) => x.querySelector('.lb').textContent)]));
  check('each section holds its lines, named by the first page of each', JSON.stringify(links) === JSON.stringify(M.SECTIONS.map((s) => [s.id, M.LINES[s.id].map((l) => M.placeOf(l[0]).label)])), JSON.stringify(links));
  const shut = await page.evaluate(() => [...document.querySelectorAll('.nv-sub')].filter((s) => !s.parentElement.classList.contains('open')).every((s) => s.inert && getComputedStyle(s).visibility === 'hidden'));
  check('…and a shut one cannot be reached by the Tab key', shut);
  await go(page, 'income?days=7'); const h = await page.evaluate(() => [...document.querySelectorAll('.nv-sec[data-sec="Finance"] a')].map((x) => x.getAttribute('href')));
  check('the links carry the dates in use to every page that takes dates', h.filter((x) => x.includes('days=7')).length >= 4, h.join(' ')); await ctx.close();
});

part('3 · folded', async () => {
  const { ctx, page } = await open('income', { store: { 'fleet.nav': 'mini' } });
  await page.hover('.nv-sec[data-sec="Fleet"] .nv-b'); await page.waitForTimeout(300);
  const fly = () => page.evaluate(() => { const f = document.querySelector('#navFly'); return { shown: !f.hidden, name: f.querySelector('.nv-ft')?.textContent, links: [...f.querySelectorAll('a')].map((a) => a.querySelector('.lb').textContent), focus: f.contains(document.activeElement) }; });
  const a = await fly(); const want = M.LINES.Fleet.map((l) => M.placeOf(l[0]).label);
  check('under the hand a section says its name and shows its lines', a.shown && a.name === 'Fleet' && a.links.join() === want.join(), JSON.stringify(a));
  await page.mouse.move(700, 500); await page.waitForTimeout(400); check('…and they go when the hand does', !(await fly()).shown);
  await page.focus('.nv-sec[data-sec="Finance"] .nv-b'); await page.keyboard.press('Enter'); await page.waitForTimeout(100); const b = await fly();
  check('Enter on it opens the list and goes into it', b.shown && b.name === 'Finance' && b.focus, JSON.stringify(b));
  await page.keyboard.press('ArrowDown'); const second = await page.evaluate(() => document.activeElement.querySelector('.lb')?.textContent);
  await page.keyboard.press('Escape'); const back = await page.evaluate(() => document.activeElement.dataset.name);
  check('the arrows move in it, and Escape shuts it and gives the focus back', second === M.placeOf(M.LINES.Finance[1][0]).label && back === 'Finance' && !(await fly()).shown, JSON.stringify([second, back]));
  await page.hover('.nv-my .nv-a[data-page="drivers"]'); await page.waitForTimeout(300); const c = await fly();
  check('one of My pages says its name', c.shown && c.name === 'Drivers' && !c.links.length, JSON.stringify(c));
  const names = await page.evaluate(() => [...document.querySelectorAll('.nv-b')].map((x) => x.getAttribute('aria-label')));
  check('a screen reader hears the names of the icons', names.join() === M.SECTIONS.map((s) => s.id).join(), names.join()); await ctx.close();
});

part('4 · one row', async () => {
  const { ctx, page } = await open('garage');
  const rows = () => page.evaluate(() => { const vis = (e) => e.getClientRects().length > 0; return { row: [...document.querySelectorAll('#sectabs a')].filter(vis).map((a) => a.textContent), other: [...document.querySelectorAll('#view .tabs:not(.tabs-show)')].filter(vis).length, show: [...document.querySelectorAll('.tabs-show')].map((b) => ({ on: b.querySelector('.show-b b').textContent, where: b.parentElement.id, links: [...b.querySelectorAll('.show-p a')].map((a) => a.getAttribute('href')) })) }; });
  const g = await rows();
  check('Garage: one row, the pages of its line', g.row.join() === M.lineOf('garage').ids.map((x) => M.placeOf(x).label).join() && g.other === 0, JSON.stringify(g));
  check('…and its own tabs are the Show list beside its title', g.show.length === 1 && g.show[0].where === 'viewShow' && g.show[0].on === 'Visits' && g.show[0].links.length === 6, JSON.stringify(g.show));
  await page.click('.show-b'); const opened = await page.evaluate(() => ({ shown: !document.querySelector('.show-p').hidden, on: document.activeElement.classList.contains('on') }));
  await page.click('.show-p a:nth-child(3)'); await page.waitForTimeout(200); await ready(page); const n = await rows();
  check('it opens on the tab in use, and a choice opens that tab', opened.shown && opened.on && n.show.length === 1 && n.show[0].on === 'Costs' && await page.evaluate(() => location.hash.startsWith('#garage/')), JSON.stringify([opened, n]));
  for (const at of ['access', 'unit', 'live', 'platforms', 'settlement', 'salik/doubtful', 'optimise', 'forecast', 'safety', 'top-performers', 'charging', 'corporate', 'compliance', 'settings', 'unauthorized', 'driver-category']) {
    await go(page, at); const r = await rows(); const n1 = (r.row.length ? 1 : 0) + r.other;
    check(`#${at}: never a second row (${r.row.length || 'no'} tabs, ${r.show.length} list)`, n1 <= 1 && !(r.row.length && r.other) && new Set(r.show.map((s) => s.where)).size === r.show.length, JSON.stringify(r));
  }
  await go(page, 'driver/drv-0'); const d = await rows();
  check('a driver’s own tabs stay a row: no other row is above them', d.row.length === 0 && d.other === 1 && !d.show.length, JSON.stringify(d)); await ctx.close();
});

part('5 · my pages', async () => {
  const { ctx, page } = await open('garage'); const mine = () => page.evaluate(() => [...document.querySelectorAll('.nv-my .nv-a')].map((a) => a.dataset.page)); const pin = () => page.evaluate(() => { const b = document.querySelector('#pinBtn'); return b.hidden ? null : b.getAttribute('aria-pressed'); });
  check('at first they are everyone’s', (await mine()).join() === M.DESKS.ALL.pages.join() && await pin() === 'false', (await mine()).join());
  await page.click('#pinBtn'); check('the pin beside the title adds the page', (await mine()).at(-1) === 'garage' && await pin() === 'true', (await mine()).join());
  await page.hover('.nv-my .nv-w:has([data-page="to-do"])'); await page.click('.nv-my .nv-w:has([data-page="to-do"]) .nv-x'); check('…and a line’s own button takes it off', !(await mine()).includes('to-do'));
  await page.reload({ waitUntil: 'load' }); await ready(page); check('both are kept', (await mine()).includes('garage') && !(await mine()).includes('to-do'), (await mine()).join());
  await page.click('.nv-desk'); await page.locator('.nv-desks button', { hasText: M.DESKS.FIN.name }).click(); await page.waitForTimeout(100); const f = await mine();
  check('a desk brings its own list, and what was pinned stays', M.DESKS.FIN.pages.every((x) => f.includes(x)) && f.includes('garage'), f.join());
  await go(page, 'driver/drv-0'); check('a page reached from a link has no pin: its address is one person’s', await pin() === null); await ctx.close();
  /* Signed in, the list is the role's own, and only what that role may open. */
  for (const role of ['OPS', 'TEC']) {
    const r = ROLES.find((x) => x.code === role); const lv = r.levels;
    const me = { signedIn: true, kind: 'user', mode: 'open', user: { id: 7, name: 'Test Person', email: 'person@example.com' }, roles: [role], fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }],
      access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], fleets: ['ecosine', 'egari'], allScope: true } };
    const s = await open('to-do', { me }); const l = await s.page.evaluate(() => ({ mine: [...document.querySelectorAll('.nv-my .nv-a')].map((a) => a.dataset.page), desk: document.querySelector('.nv-desk')?.textContent.trim() }));
    check(`signed in as ${M.DESKS[role].name}: that role’s own pages, unasked`, l.desk.includes(M.DESKS[role].name) && l.mine.length > 2 && l.mine.every((x) => M.DESKS[role].pages.includes(x)), JSON.stringify(l)); await s.ctx.close();
  }
});

part('6b · the box', async () => {
  const { ctx, page } = await open('income'); const box = () => page.evaluate(() => ({ groups: [...document.querySelectorAll('.fi-g')].map((g) => [g.getAttribute('aria-label'), [...g.querySelectorAll('.fi-t')].map((t) => t.textContent)]), says: document.querySelector('.fi-s')?.textContent, focus: document.activeElement?.getAttribute('role') }));
  await page.keyboard.press('/'); await page.waitForSelector('.finder'); check('the / key opens it and the cursor is in it', (await box()).focus === 'combobox');
  await page.keyboard.type('garage'); await page.waitForTimeout(100); await page.keyboard.press('Enter'); await page.waitForTimeout(200); await ready(page);
  check('a page’s name and Enter open the page, and the box is gone', await page.evaluate(() => location.hash.startsWith('#garage') && !document.querySelector('.finder')));
  await page.keyboard.press('Control+k'); await page.waitForSelector('.finder'); await page.waitForTimeout(500);
  const who = await page.evaluate(async () => (await (await fetch('/api/people/names')).json()).people[0]); const w = who.name.split(' ')[0];
  await page.keyboard.type(w); await page.waitForTimeout(200); const p = await box();
  check('a driver’s first name finds the driver', p.groups.some(([g, l]) => g === 'Drivers' && l.some((x) => x.startsWith(w))), JSON.stringify(p));
  const to = await page.evaluate(() => document.querySelector('.fi-g[aria-label="Drivers"] a')?.getAttribute('href')); check('…and leads to that person', /^#driver\/p\d+/.test(to), to);
  const plate = await page.evaluate(async () => (await (await fetch('/api/cars/form')).json()).cars[0].plate); await page.fill('.fi-i input', plate.slice(1)); await page.waitForTimeout(150); const c = await box();
  check('part of a plate finds the car', c.groups.some(([g, l]) => g === 'Cars' && l.includes(plate)), JSON.stringify(c));
  await page.fill('.fi-i input', 'zzqq'); await page.waitForTimeout(100); check('nothing found is said', (await box()).says === 'Nothing here has that name.', (await box()).says);
  await page.keyboard.press('Escape'); check('Escape shuts it', !(await page.$('.finder')));
  for (const u of ['**/api/people/names*', '**/api/cars/form*']) await page.route(u, (r) => r.fulfill({ status: 500, body: '{}' })); await page.reload({ waitUntil: 'load' }); await ready(page);
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('fleet.swr')) localStorage.removeItem(k); });   // else the list this browser kept is shown, which is right
  await page.click('#findBtn'); await page.waitForSelector('.finder'); await page.keyboard.type('zzqq'); await page.waitForTimeout(700); check('a list that could not be read is said, not taken for nobody', /The list of (drivers and cars|cars and drivers) could not be read/.test((await box()).says), (await box()).says); await ctx.close();
});

/* The box is fetched the first time it is opened. On production what was typed in that
   half second was lost: "fuel" arrived as "uel" (2026-12-29). The file is held back here
   until the last key is down: held for 0.9 s it came first on a busy machine, one run in three. */
part('6c · typed before the box is there', async () => {
  const slow = async (keys, opens = true) => {
    const s = await open('income'); let asked = false; let gave = false; let give; const typed = new Promise((ok) => { give = ok; });
    await s.page.route('**/finder.js*', async (r) => { asked = true; await typed; gave = true; await r.continue(); });
    await s.page.keyboard.press('/'); await keys(s.page.keyboard);
    for (let i = 0; !asked && i < 100; i += 1) await s.page.waitForTimeout(100); /* the page may ask for the file after the last key on a busy machine: one run in three again, 2026-12-29 */
    const early = asked && !gave; give();
    if (opens) await s.page.waitForFunction(() => document.querySelector('.fi-l a') || !location.hash.startsWith('#income'), null, { timeout: 20000 }).catch(() => {});
    await s.page.waitForTimeout(opens ? 300 : 1600); await ready(s.page);
    const r = await s.page.evaluate(() => ({ v: document.querySelector('.fi-i input')?.value ?? null, first: document.querySelector('.fi-l a .fi-t')?.textContent, focus: document.activeElement?.getAttribute('role'), at: location.hash, nav: document.documentElement.dataset.nav }));
    return { ...r, early, page: s.page, shut: () => s.ctx.close() };
  };
  const a = await slow(async (k) => { await k.type('garagf['); await k.press('Backspace'); await k.press('Backspace'); await k.type('e'); });
  check('it is kept, in order, and looked for', a.early && a.v === 'garage' && a.first === 'Garage' && a.focus === 'combobox' && a.nav === 'open', JSON.stringify({ ...a, page: 0 }));
  await a.page.keyboard.type('x'); check('…and the next letter goes after it', await a.page.inputValue('.fi-i input') === 'garagex'); await a.shut();
  const b = await slow(async (k) => { await k.type('garage'); await k.press('Enter'); });
  check('Enter opens the first page found', b.early && b.v === null && b.at.startsWith('#garage'), JSON.stringify({ ...b, page: 0 })); await b.shut();
  const c = await slow(async (k) => { await k.type('gar'); await k.press('Escape'); }, false);
  check('Escape calls it off', c.early && c.v === null && c.at.startsWith('#income'), JSON.stringify({ ...c, page: 0 }));
  await c.page.keyboard.press('/'); await c.page.waitForSelector('.finder'); check('…and it opens empty the next time', await c.page.inputValue('.fi-i input') === ''); await c.shut();
});

part('7 · a narrow window', async () => {
  const { ctx, page } = await open('garage', { width: 760 }); const d = () => page.evaluate(() => { const r = document.querySelector('#rail'); return { shown: getComputedStyle(r).visibility === 'visible' && r.getBoundingClientRect().left >= 0, inert: document.querySelector('.main').inert, inside: r.contains(document.activeElement), names: document.querySelectorAll('.nv-b .lb').length && getComputedStyle(document.querySelector('.nv-b .lb')).opacity, over: document.documentElement.scrollWidth - innerWidth }; });
  check('the menu is out of the way', !(await d()).shown && (await d()).over <= 0, JSON.stringify(await d()));
  await page.click('#navOpen'); await page.waitForTimeout(400); const a = await d();
  check('its button brings the whole menu, takes the focus, and nothing behind it can be pressed', a.shown && a.inert && a.inside && a.names === '1', JSON.stringify(a));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400); const b = await d(); check('Escape shuts it and the page is back', !b.shown && !b.inert, JSON.stringify(b));
  await page.click('#navOpen'); await page.waitForTimeout(350); await page.click('.nv-my .nv-a[data-page="drivers"]'); await page.waitForTimeout(400); const c = await d();
  check('a choice shuts it and opens the page', !c.shown && !c.inert && await page.evaluate(() => location.hash.startsWith('#drivers')), JSON.stringify(c)); await ctx.close();
});

part('8 · the room', async () => {
  const { ctx, page } = await open('settlement/cash'); const fig = () => page.evaluate(() => { const n = document.querySelector('#view .glance .is-hero .n'); const c = getComputedStyle(n); return { text: n.textContent, lines: Math.round((n.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom)) / parseFloat(c.fontSize)), size: c.fontSize, over: document.documentElement.scrollWidth - innerWidth }; });
  const a = await fig(); check('beside the open menu at 1440 the leading figure is on one line', a.lines === 1 && a.over <= 0 && a.text.length > 12, JSON.stringify(a));
  const room = () => page.evaluate(() => { const d = document.createElement('div'); d.className = 'grid g2'; d.innerHTML = '<i></i><i></i>'; document.querySelector('#view').append(d); const n = getComputedStyle(d).gridTemplateColumns.split(' ').length; d.remove(); return [document.documentElement.dataset.room, n]; });
  await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(150); const b = await room(); await page.click('#navFold'); await page.waitForTimeout(400); const c = await room();
  check('at 1280 two charts stand one under the other beside the open menu, and side by side beside its icons', b[1] === 1 && c[1] === 2 && b[0].includes('1080') && !c[0].includes('1080'), JSON.stringify([b, c]));
  await page.keyboard.press('f'); await page.waitForTimeout(300); const z = await page.evaluate(() => [document.documentElement.dataset.room, Math.round(document.querySelector('.main').getBoundingClientRect().left), getComputedStyle(document.querySelector('#rail')).display]);
  check('the full page hides the menu and has the whole window', z[0] === '' && z[1] === 0 && z[2] === 'none', JSON.stringify(z)); await ctx.close();
});

part('9 · movement', async () => {
  const run = (page) => page.evaluate(() => { const i = document.querySelector('.nv-sec[data-sec="Fleet"] .nv-b .ico'); return { name: getComputedStyle(i).animationName, turns: getComputedStyle(i).animationIterationCount, dur: getComputedStyle(i).animationDuration }; });
  const m = await open('income', { q: '&motion=on' }); const still = await run(m.page); await m.page.hover('.nv-sec[data-sec="Fleet"] .nv-b'); const moves = await run(m.page);
  check('a mark is still until the hand is on it, then moves once, in under half a second', still.name === 'none' && moves.name.startsWith('ak-mv-') && moves.turns === '1' && parseFloat(moves.dur) < 0.5, JSON.stringify([still, moves]));
  const slide = await m.page.evaluate(() => [document.querySelector('#navFold').click(), document.querySelector('.main').classList.contains('nv-slide'), document.querySelector('.main').getAnimations().length].slice(1)); await m.page.waitForTimeout(500);
  const rest = await m.page.evaluate(() => [document.querySelector('.main').classList.contains('nv-slide'), getComputedStyle(document.querySelector('.main')).transform]);
  check('folding slides the page once, and leaves nothing on it', slide[0] && slide[1] >= 1 && !rest[0] && rest[1] === 'none', JSON.stringify([slide, rest])); await m.ctx.close();
  const r = await open('income', { q: '&motion=on', reduce: true }); await r.page.hover('.nv-sec[data-sec="Fleet"] .nv-b'); check('nothing moves for a reader who asked for less movement', (await run(r.page)).name === 'none'); await r.ctx.close();
});

await Promise.all(parts.map((p) => p()));
check('nothing thrown', !errs.length, errs.join(' | '));
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
