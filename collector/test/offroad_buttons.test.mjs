/* WHY A CAR STANDS, WITH ONE PRESS (api/public/offroad.js, OPS 2026-12-30),
   against mockapi.mjs and its made-up garage, on a desk and on a 360 px phone.
     · each reason is a button on the car's own row, and pressing it saves;
     · whoever has not said who they are is asked for the name, once;
     · "Another reason" asks for the words the server wants;
     · the row changes where it stands: the page does not jump, no other row moves;
     · a wrong press is put right with "Change the reason";
     · a question "no reason given" at the top carries the same buttons;
     · a role that may not record sees no button.
   REVERSIONS: see the end of the file. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { ROLES } from '../api/public/access_model.js';

let pass = 0; let fail = 0; const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x))?.slice(0, 700)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`; const browser = await launchChromium(); const errs = [];
const board = async () => (await fetch(`${base}/api/garage/off-road`)).json(); const rowOf = async (p) => (await board()).rows.find((r) => r.plate === p);
async function open({ phone = false } = {}) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 360, height: 780 } : { width: 1440, height: 1000 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); const sent = []; page.on('request', (r) => { if (r.method() === 'POST' && /garage\/out/.test(r.url())) sent.push(r.postDataJSON()); });
  await page.goto(`${base}/?ui=${phone ? 'phone' : 'desktop'}#off-road`, { waitUntil: 'networkidle' }); await page.waitForSelector('.g-roadlist'); await page.waitForTimeout(300);
  const row = (p) => page.locator('.g-roadlist tbody tr:not(.g-formrow)').filter({ has: page.locator(`button[data-plate="${p}"]`) }).first(); const words = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();
  const until = async (f) => { for (let i = 0; i < 40; i += 1) { if (await f()) return true; await page.waitForTimeout(100); } return false; }; return { page, sent, row, words, until, close: () => ctx.close() };
}

for (const phone of [false, true]) {
  const at = phone ? 'on a phone' : 'at the desk'; console.log(`\n${at}`); const S = await open({ phone }); const { page, row, words, until, sent } = S;
  const [a, b] = (await board()).rows.filter((r) => r.why === 'no_reason'); /* The second is asked about at the top as well. */ const card = page.locator(`.g-ask[data-plate="${b.plate}"][data-kind="no_reason"]`); const RB = (p, c) => row(p).locator(`button[data-code="${c}"]`);
  check('the five reasons are on the row, in short words', /No driver Papers For sale Police or RTA Another reason/i.test(await words(row(a.plate).locator('.of-why'))), await words(row(a.plate)));
  await RB(a.plate, 'no_driver').scrollIntoViewIfNeeded();
  const g = await page.evaluate(() => { const out = []; if (document.documentElement.scrollWidth > innerWidth) out.push(document.documentElement.scrollWidth); for (const w of document.querySelectorAll('.of-why')) { const r = w.getBoundingClientRect(); if (!r.height) continue; if (r.right > innerWidth + 1 || r.left < 0) out.push('wide'); for (const x of w.children) { const c = x.getBoundingClientRect(); if (x.scrollWidth > x.clientWidth + 1) out.push(`cut ${x.textContent}`); if (innerWidth < 500 && c.height < 43.5) out.push(`low ${x.textContent} ${c.height}`); } } return [...new Set(out)]; }); check('they fit, nothing is cut, and on a phone each is a thumb high', !g.length, g);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/c_offrow_${phone ? 'phone' : 'desk'}.png` });
  await RB(a.plate, 'no_driver').click(); const ask = page.locator('.g-formrow'); check('nobody has said who they are: the name is asked, and nothing is sent', /Recorded by Ahsan/i.test(await words(ask)) && sent.length === 0, await words(ask));
  const y = await page.evaluate(() => (document.querySelector('.m-deck.push') || document.scrollingElement).scrollTop); const order = () => page.evaluate(() => [...document.querySelectorAll('.g-roadlist tbody tr:not(.g-formrow)')].map((r) => r.querySelector('button[data-plate]')?.dataset.plate || r.querySelector('a')?.textContent)); const was = await order();
  await ask.locator('[data-by="hossam"]').click(); check('pressing the name is the answer: saved, out since the day the car stopped', await until(async () => (await rowOf(a.plate))?.out?.reason === 'no_driver') && sent.length === 1 && sent[0].from_day === a.since && sent[0].by === 'hossam', sent);
  await until(async () => /Change the reason/i.test(await words(row(a.plate)))); check('the row says it where it stands, and no row moved', /no driver/i.test(await words(row(a.plate))) && JSON.stringify(await order()) === JSON.stringify(was) && await ask.count() === 0, await words(row(a.plate)));
  check('the page did not jump', Math.abs(await page.evaluate(() => (document.querySelector('.m-deck.push') || document.scrollingElement).scrollTop) - y) < 160);
  const t = (await board()).totals; check('the sentence counts again', (await page.locator(phone ? '.m-deck.push' : '#view').innerText()).replace(/\s+/g, ' ').includes(`${t.no_reason} have no reason`) || t.no_reason < 2, t);
  check('the question at the top carries the same buttons', await card.locator('button[data-code]').count() === 5);
  await (phone ? RB(b.plate, 'papers') : card.locator('button[data-code="papers"]')).click(); check(`the next car takes one press, ${phone ? 'on its row' : 'on its question'}`, await until(async () => (await rowOf(b.plate))?.out?.reason === 'papers') && sent.length === 2 && await ask.count() === 0, sent); check('…and the question is gone', await until(async () => !(await card.count())));
  await until(async () => /Change the reason/i.test(await words(row(b.plate)))); await row(b.plate).locator('[data-do="change"]').click(); check('“Change the reason” offers the others', !/Papers/i.test(await words(ask.locator('.of-why'))) && await ask.locator('button[data-code]').count() === 4, await words(ask));
  await ask.locator('button[data-code="other"]').click(); await page.locator('.g-formrow .depactions .primary').click(); check('another reason needs its words', /Say what the reason is/.test(await words(ask)) && sent.length === 2, await words(ask));
  await page.locator('.g-formrow [data-field="note"] input').fill('Waits for a buyer'); await page.locator('.g-formrow [data-field="note"] input').press('Enter'); check('…and takes them, in place of the reason before', await until(async () => (await rowOf(b.plate))?.out?.reason === 'other') && sent.at(-1).instead === true && sent.at(-1).note === 'Waits for a buyer', sent.at(-1));
  await S.close(); for (const p of new Set(sent.map((x) => x.plate))) await fetch(`${base}/api/garage/out/end`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ plate: p, by: 'hossam' }) }).catch(() => null);
}
/* Two people signed in: one who may only read, and the Dispatcher, who may say why
   a car stands and may not open a garage visit ("All, texts included", 2026-12-30). */
for (const [role, caps] of [['MGT', []], ['DSP', ROLES.find((r) => r.code === 'DSP').caps]]) {
  const S = await open(); await S.page.route('**/api/auth/me*', (r) => r.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Practice Person', email: 'someone@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null, fleets: [], stepupFresh: true, access: { levels: { ID: 'F', VEH: 'F', GAR: 'F' }, levelsAny: { ID: 'F', VEH: 'F', GAR: 'F' }, byFleet: {}, caps, capsAny: caps, scope: null } } }));
  await S.page.goto('about:blank'); await S.page.goto(`${base}/?ui=desktop#off-road`, { waitUntil: 'networkidle' }); await S.page.waitForSelector('.g-roadlist'); const n = await S.page.locator('.g-roadlist button[data-code]').count(); const list = await S.page.locator('.g-roadlist').first().innerText();
  if (role === 'MGT') check('who may not record sees no reason to press', await S.page.locator('button[data-code]').count() === 0 && /view only/.test(list));
  else check('the Dispatcher says why a car stands, and sends none to a garage', n >= 5 && await S.page.locator('button[data-do="many"]').count() === 1 && !/Send to a garage/i.test(list) && await S.page.getByRole('button', { name: 'Dismiss' }).count() === 0, [n, list.slice(0, 300)]);
  await S.close();
}
check('nothing was thrown', !errs.length, errs);
await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

/* REVERSIONS, each run on 2026-12-30, each failed as named, then put back:
     offroad.js, the whole page drawn again after a press → "no row moved" and "the
       page did not jump", on the desk and on the phone;
     offroad.js, `from_day` today in place of the day the car stopped → "out since
       the day the car stopped";
     offroad.js, the name no longer the answer → "pressing the name is the answer";
     offroad.js as released that day (the garage's right alone) → "the Dispatcher
       says why a car stands".
   garage_routes.js, `instead`: corrected in place always, or never → section 10 of
   garage_routes.test.mjs. The grid of the buttons at 360 px (.of-why) is a matter
   of looks: without it they still fit, one under the other. */
