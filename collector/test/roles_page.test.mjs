/* THE APP TRUE AND USABLE FOR EVERY ROLE, on the pages (docs/RUN-PLAN.md, ROLES).
   ─────────────────────────────────────────────────────────────────────────
   Every page of the menu was opened as nine roles on a computer and a phone,
   2026-12-28 (bin/role-sweep.mjs). A figure the gate had left out was printed
   as nought or as a reason that was not true: "Active Drivers: 0", "Nobody
   holds an expired licence", "none on the hotel plan", "It did not load"; the
   car page broke for whoever does not read costs; and four roles began their
   day on a page about somebody else's work.

   The practice server's answers, shaped here by the gate's own rules
   (api/access/shape.js) for the role that reads them, a refusal included.

   Taken out 2026-12-28 in a scratch copy, one at a time, each watched to fail
   by name: FIRST_PAGE emptied in access.js; mayJob letting every job through;
   trueTile giving the tile back as it was; sourceLine adding up what is not shown;
   nameless giving the plain word back; `!st.lines` in car_ui.js; `blind` on
   the phone's Drivers; the "Who drove" filter left out of the question;
   mayPaper asking for garage.record alone; the crossings page on LOC again;
   Joiners and leavers judged without HR's own class; the Excel button drawn
   without the right to download; REFUSED_READ in trueWhy; the "same figure for another
   day" rule of hiddenColumns; the BK question before the header strip. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { shapeBody, liftForRoles, liftLevels, subjectsFor } from '../api/access/shape.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLE, withheldSentence } from '../api/public/access_model.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();

/** The gate's answer to one read, for a role that holds these levels. */
function gate(role, path, json) {
  const e = lookupEntry('GET', path); if (!e || e.public) return { json };
  const L = { ...ROLE[role].levels }; liftLevels(L, e); liftForRoles(L, e, [role]);
  const held = subjectsFor(e, [role]).map((c) => L[c] || ''); const best = held.some((l) => l === 'F' || l === 'M') ? 'F' : held.includes('A') ? 'A' : '';
  if (!best || (best === 'A' && ['record', 'list'].includes(e.grain))) return { status: 403, json: { error: 'withheld', class: e.subject, level: best, detail: withheldSentence(e.subject, { level: best }) } };
  if (!json || typeof json !== 'object') return { json };
  const { body, withheld } = shapeBody(json, e, L, { roles: [role] }); return { json: body, header: Object.keys(withheld).join(',') };
}
async function as(role, { phone = false } = {}) {
  const r = ROLE[role]; const lv = { ...r.levels };
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1500, height: 1000 }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = []; const refused = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.route('**/api/**', async (x) => {
    const u = new URL(x.request().url());
    if (u.pathname.startsWith('/api/auth/me')) return x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'enforced', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } });
    if (x.request().method() !== 'GET') return x.continue();
    const resp = await x.fetch(); if (!/json/.test(resp.headers()['content-type'] || '') || !resp.ok()) return x.fulfill({ response: resp });
    const g = gate(role, u.pathname, await resp.json()); if (g.status) { refused.push(u.pathname); return x.fulfill({ status: g.status, json: g.json }); }
    return x.fulfill({ response: resp, json: g.json, headers: { ...resp.headers(), ...(g.header ? { 'x-fm-withheld': g.header } : {}) } });
  });
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const go = async (hash) => { await page.goto(`${base}/?ui=${phone ? 'phone' : 'desktop'}${hash ? `#${hash}` : ''}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(700); };
  return { page, errs, refused, words, go, at: () => page.evaluate(() => location.hash.replace(/^#/, '').split('?')[0]), close: () => ctx.close() };
}
const main = '#view, main';

console.log('\n1. the first page, and the jobs on it');
const HOME = { OPS: 'to-do', TEC: 'off-road', DSP: 'online-time', SAF: 'to-review', HRO: 'to-do' };
for (const [role, home] of Object.entries(HOME)) for (const phone of [false, true]) {
  const u = await as(role, { phone }); await u.go('');
  check(`${role} begins on ${home}${phone ? ' on the phone' : ''}`, (await u.at()) === home, await u.at());
  if (phone) {
    const jobs = await u.page.locator('.m-jobs a').allInnerTexts().catch(() => []); const all = jobs.join(' ');
    check(`…and is offered no job ${role} is refused`, !/Take cash(?! for Accounts)|Give an advance|Record a bill|Record a fine/.test(all) && /Take cash for Accounts/.test(all) === (role === 'OPS') && (role !== 'TEC' || /Hand over a car/.test(all)), all);
  } else if (role === 'OPS') check('…and has the revenue file, which is theirs to read', /Excel/i.test(await u.words('body')));
  else check(`…with no button for the revenue file`, !/Excel\s*⤓?\s*today/i.test(await u.words('body')));
  await u.close();
}
{ const u = await as('FIN'); await u.go(''); check('Finance begins on Today as before, with the revenue file', !Object.values(HOME).includes(await u.at()) && /Excel/.test(await u.words('body')), await u.at()); await u.close(); }
{ const u = await as('FIN', { phone: true }); await u.go(''); const all = (await u.page.locator('.m-jobs a').allInnerTexts()).join(' '); check('and on the phone with the jobs of the money', /Take cash/.test(all) && !/Hand over a car/.test(all), all); await u.close(); }

console.log('\n2. a figure that is not shown is not nought');
{ const u = await as('HRO', { phone: true }); await u.go('people'); const t = await u.words('body');
  check('HR on the phone reads the drivers, not that nobody drove', !/No driver took a booking|Active Drivers:? ?0/i.test(t) && /not shown to your role/i.test(t), t.slice(0, 300));
  const tile = await u.page.evaluate(async () => { const x = await import('/access.js'); return [x.trueTile({ label: 'Bookings', value: '0', sub: 'in these dates' }), x.trueTile({ label: 'Bookings', value: '12' }), x.trueTile({ label: 'Drivers on leave', value: '0' })]; });
  const line = await u.page.evaluate(async () => { const x = await import('/ui.js'); const r = (n) => [{ platform: 'uber', bookings: n, window_bookings: n, rows_seen: n }]; return [x.sourceLine(r(null)).textContent, x.sourceLine(r(0)).textContent]; });
  check('counts not shown are not platforms that brought nothing', /not shown to your role/.test(line[0]) && !/nothing/.test(line[0]) && /contributed nothing/.test(line[1]), line);
  check('a tile about bookings says so in place of 0, and no other tile changes', tile[0].value === null && /not shown to your role/i.test(tile[0].na) && tile[1].value === '12' && tile[2].value === '0', tile); await u.close(); }
/* The second walk, 2026-12-28 evening: a refusal called a failed read, a true nought taken away, a strip that asked for what it is never told. */
{ const u = await as('FIN'); await u.go('low-performers'); const t = await u.words(main); check('Low performers opens for Finance, who reads no conduct', !/could not load/i.test(t) && !u.errs.length, [t.slice(0, 200), u.errs]);
  const w = await u.page.evaluate(async () => { const x = await import('/access.js'); const ui = await import('/ui.js'); const say = 'These could not be read: Not shown to your role: vehicles.. Nothing is counted for them.';
    const n = ui.note(say, 'bad'); const f = ui.note('These could not be read: no answer.', 'bad'); x.noteWithheld('COND'); const cols = [{ label: 'Platform', key: 'p' }, { label: 'Cancelled, today', key: 'a' }, { label: 'Cancelled, yesterday', key: 'b' }, { label: 'Cancelled', key: 'c' }];
    return { n: n.textContent, bad: n.classList.contains('bad'), f: f.textContent, fbad: f.classList.contains('bad'), tile: x.trueWhy(say), hid: x.hiddenColumns(cols, [{ p: 'Uber', a: 0, b: 10, c: 0 }], (c, r) => String(r[c.key])).map((c) => c.label) }; });
  check('a refused read is worded as one, in no alarm colour, and a failed one stays failed', w.n === 'Not shown to your role: vehicles.' && !w.bad && /could not be read/.test(w.f) && w.fbad && /not shown to your role/i.test(w.tile), w);
  check('a nought beside the same figure for another day is true, and stays', w.hid.join() === 'Cancelled', w.hid); await u.close(); }
{ const u = await as('HRO'); const asked = []; u.page.on('request', (r) => { if (/\/api\/(day|kpis)\?/.test(r.url())) asked.push(r.url()); }); await u.go('to-do'); await u.go('hr-roster');
  check('the line at the top of every page asks nothing HR is never told', !asked.length, asked); await u.close(); }
{ const u = await as('SAF'); await u.go('compliance'); const t = await u.words(main); const body = await (await fetch(`${base}/api/compliance/drivers`)).json(); const n = body.papers_by_kind.find((k) => k.kind === 'licence').expired;
  check('Safety reads how many licences have run out', n > 0 && new RegExp(`\\b${n}\\b`).test(t) && !/Nobody on this list holds an expired licence/.test(t), t.slice(0, 500)); check('…and no code word or bullets', !/•••|_/.test(t.replace(/\S+@\S+/g, '')), t.match(/.{20}(•••|_).{20}/)?.[0]); await u.close(); }
{ const u = await as('TEC'); await u.go('compliance'); const t = await u.words(main); check('the Technician is told the drivers’ papers are not shown, not that all are in order', /not shown to your role/i.test(t) && !/Nobody on this list holds|0 drivers? with an expired/i.test(t), t.slice(0, 400)); check('and nothing broke', !u.errs.length, u.errs); await u.close(); }
{ const u = await as('OPS'); await u.go('people');
  const said = await u.page.evaluate(async () => { const a = await import('/access.js'); a.noteRefused('/api/made-up'); return [a.unread('/api/made-up', 'It did not load.'), a.unread('/api/other', 'It did not load.')]; });
  check('a read that was refused did not "fail to load"', /not shown to your role/i.test(said[0]) && said[1] === 'It did not load.', said); await u.close(); }

console.log('\n3. the car page and Profit per car');
const car = (await (await fetch(`${base}/api/cars/form`)).json()).cars.find((c) => !c.left).plate;
for (const role of ['OPS', 'ANL']) {
  const u = await as(role); await u.go(`vehicle/${car}`); const t = await u.words(main);
  check(`the car page opens for ${role}`, !u.errs.length && !/COULD NOT LOAD THIS VIEW/i.test(t) && /What this car made/.test(t), u.errs[0] || t.slice(0, 200));
  check('…with what it brought in, and its costs and its profit not shown', /brought in AED/.test(t) && /Its profit is not shown to your role/i.test(t) && /Costs of this car — not shown to your role/i.test(t), t.match(/What this car made.{0,700}/)?.[0]);
  check('…and nothing says a price is not recorded', !/Price, without VAT.{0,140}not recorded/.test(t));
  const menu = await u.page.evaluate(() => [...document.querySelectorAll('a[href*="profit-car"]')].length); check('Profit per car is not offered', menu === 0, menu); await u.close();
}
{ const u = await as('FIN'); await u.go(`vehicle/${car}`); const t = await u.words(main); check('Finance reads every line', /Car Profit/.test(t) && !/Costs of this car/.test(t), t.match(/What this car made.{0,400}/)?.[0]); await u.close(); }

console.log('\n4. bookings with no driver named');
{ const u = await as('OPS'); await u.go('trips'); const t = await u.words(main); check('the page counts them by channel', /finished bookings? in these dates names? no driver.{0,80}(Uber|Bolt|Yango|Hotel) \d/.test(t), t.match(/.{60}no driver.{80}/)?.[0]);
  const asked = u.page.waitForRequest((r) => /\/api\/trips\/list/.test(r.url()) && /named=none/.test(r.url()), { timeout: 8000 }).then(() => true, () => false); await u.page.getByRole('button', { name: 'Show them' }).click(); check('and one press lists them', await asked); await u.page.waitForTimeout(900);
  const names = await u.page.locator('table').first().evaluate((x) => { const i = [...x.tHead.rows[0].cells].findIndex((c) => /^Driver/.test(c.innerText)); return [...x.tBodies[0].rows].map((r) => r.cells[i]?.innerText.trim()); });
  check('…each with nobody on it', names.length > 0 && names.every((n) => n === '—'), names.slice(0, 5)); await u.close(); }

console.log('\nthe pages opened by a link, not from the menu');
/* One day. A list the role may not see arrives as nothing: the Dispatcher's
   page counted the driving alerts it had not been sent, and all of it fell
   (2026-12-28). REVERSION: take the `||= []` out of day.js -> "Cannot read
   properties of null"; ask for Net Revenue as every role -> the refused question. */
{ const day = new Date(Date.now() + 4 * 3600e3 - 3 * 864e5).toISOString().slice(0, 10);
  const u = await as('DSP'); await u.go(`day/${day}`); const t = await u.words(main);
  check('the Dispatcher opens one day', !u.errs.length && !/could not load|cannot read/i.test(t) && /Trips Completed/.test(t) && !/Net Revenue AED/.test(t), u.errs[0] || t.slice(0, 200));
  check('…and it asks for no money it may not see', !u.refused.some((x) => /income-statement/.test(x)), u.refused); await u.close(); }
/* The tracker went quiet before this day. REVERSION: the `trackerQuiet` tile
   taken out of day.js -> "0"; `r.stopped` out of the verdict -> "no history here". */
{ const day = new Date(Date.now() + 4 * 3600e3 - 3 * 864e5).toISOString().slice(0, 10); const u = await as('MGT');
  await u.page.route('**/api/day?*', async (x) => { const j = await (await x.fetch()).json(); j.headline.telematics = 0; j.headline.telematics_km = null;
    const f = j.coverage.find((c) => c.source === 'fms'); Object.assign(f, { rows: 0, stopped: true, inside_span: false, last_day: '2026-12-26' });
    j.collection = { silent: [{ source: 'fms', normally: 260, last_day: '2026-12-26' }], thin: [], warning: 'FMS telematics sent nothing for this day.' }; return x.fulfill({ json: j }); });
  await u.go(`day/${day}`); const t = await u.words(main); const tile = t.match(/Tracker journeys.{120}/)?.[0] || ''; const cell = await u.page.locator('#view td .pill').allInnerTexts().then((x) => x.join(' | '));
  check('a day without the tracker says so, never "0 journeys"', /^Tracker journeys (?!0)/.test(tile) && /the tracker sent nothing for this day, nothing since .*26 Dec/.test(tile), tile);
  check('…and the table of sources says since when, not "no history here"', /nothing since [^.]{0,12}26 Dec/i.test(cell) && !/no history here/i.test(t) && !u.errs.length, u.errs[0] || cell); await u.close(); }
/* One journey, opened by HR for the driver's conduct. Bookings are not HR's:
   the list arrives as nothing and `.length` of it ended the page. REVERSION:
   take the `== null` line out of segments.js. */
{ const list = await (await fetch(`${base}/api/segments`)).json(); const s = (list.rows || [])[0] || {};
  const u = await as('HRO'); await u.go(`segment/${encodeURIComponent(s.plate)}/${encodeURIComponent(s.started_at)}`); const t = await u.words(main);
  check('HR opens one unauthorized journey', !!s.plate && !u.errs.length && !/could not load|cannot read/i.test(t) && /What the tracker recorded/.test(t), u.errs[0] || t.slice(0, 200));
  check('…and reads that the bookings near it are not shown, not that there were none', /4 hours before and after Every booking near the journey, not only the nearest one not shown to your role/i.test(t) && !/No booking on any platform we read touched this car/.test(t), t.match(/.{80}4 hours before and after.{160}/)?.[0]); await u.close(); }

console.log('\n5. Download (Excel)');
{ const u = await as('TEC'); await u.go('off-road'); const b = u.page.getByRole('button', { name: 'Download (Excel)' }).first(); await b.waitFor({ timeout: 8000 });
  const onPage = await u.page.locator('[data-panel="off-road-cars"] tbody tr, [data-panel="off-road-long"] tbody tr').count();
  const [req, file] = await Promise.all([u.page.waitForRequest((r) => /list\.xlsx/.test(r.url())), u.page.waitForEvent('download'), b.click()]); const sent = req.postDataJSON();
  check('the file has the rows of the page, folded ones too', sent.list === 'off-road' && sent.sheets.reduce((n, s) => n + s.rows.length, 0) === onPage && onPage > 0, { onPage, sent: sent.sheets.map((s) => s.rows.length) });
  check('…its columns, without the buttons', sent.sheets[0].cols.length > 2 && !sent.sheets[0].cols.some((c) => /action/i.test(c.label)) && !JSON.stringify(sent.sheets).includes('Say why it stands'), sent.sheets[0].cols.map((c) => c.label));
  check('…and it arrives', /^off-road-.*\.xlsx$/.test(file.suggestedFilename()), file.suggestedFilename()); await u.close(); }
{ const u = await as('CLK'); await u.go('roster'); check('a role that may not download is offered none', !/Download \(Excel\)/.test(await u.words('body'))); await u.close(); }

console.log('\n6. the forms, for the role whose job it is');
{ const u = await as('SAF'); await u.go(`vehicle/${car}`); const p = u.page.locator('[data-panel="veh-papers"]'); check('Safety records the paper of a car', await p.getByRole('button', { name: /Record (a renewal|it)/ }).count() > 0, await u.words('[data-panel="veh-papers"]')); check('and is offered no handover or new plate', !/It has a new plate|Record a handover/.test(await u.words(main))); await u.close(); }
{ const u = await as('FIN'); await u.go('salik/doubtful'); const t = await u.words(main); check('Finance opens the crossings it decides', !/not open to your role/i.test(t) && /crossing/i.test(t), t.slice(0, 200)); await u.close(); }
{ const u = await as('ANL'); await u.go('safety'); const t = await u.words(main); check('the Analyst reads that a driver’s name is not shown, never "null"', !/\bnull\b/.test(t) && /name not shown to your role/.test(t), t.match(/.{60}\bnull\b.{30}/)?.[0] || t.slice(0, 300));
  await u.go('cancellations'); const c = await u.words(main); check('…and on Cancellations, never "(unnamed)"', !/\(unnamed\)/.test(c) && /name not shown to your role/.test(c), c.slice(0, 300)); await u.close(); }
{ const u = await as('MGT'); await u.go('compliance'); const t = await u.words(main); check('Management is not told that no HR list was loaded', /Papers due|licence/i.test(t) && !/No HR list has been loaded/.test(t), t.slice(0, 200)); await u.close(); }
{ const u = await as('HRO'); await u.go('retention'); const t = await u.words(main); check('HR opens Joiners and leavers', !/not open to your role/i.test(t) && /Leavers/.test(t) && !u.errs.length, u.errs[0] || t.slice(0, 200)); await u.close(); }
{ const u = await as('FIN'); await u.go('pay-rules/people'); const t = await u.words(main); check('Finance reads who is on the hotel plan', !/No driver is on the hotel plan. 0 of 0/.test(t), t.match(/.{40}hotel plan.{80}/)?.[0]); await u.close(); }

console.log(`\n${pass} passed, ${fail} failed`); await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
