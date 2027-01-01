/* THE FORMS, ONE-HANDED, WITH ONE BAR OF SIGNAL.
   ─────────────────────────────────────────────────────────────────────────
   Taking cash, an advance, a bill, a garage visit, an answer about an
   unauthorized trip and the money of a recovered one are done standing beside
   a car. Measured on 2026-12-25 before this: a dropped connection said "Failed
   to fetch" (nobody could tell whether anything was saved), the button was
   pressed again, and a second garage note or a second bill was written; the
   phone zoomed the page on fields under 16 px; coming back online redrew the
   page under a half-filled form.

   What is held here:
     1. api/once_only.js: one key, one write; a refusal is not kept; two people
        never share an answer.
     2. The hand-in, whole: a tap on a driver fills the form; Preview and Save;
        the answer is lost on the way back; the words say so, every field is
        still there, the second press is answered by the first and the entry is
        written once.
     3. The other forms: two taps send one change; a lost answer keeps what was
        typed.
     4. Every field of every form is 16 px or more, every button 44 px, and a
        photo opens the camera.
     5. Coming back online does not empty a form somebody is typing in.

   PROVED by taking the change out: without app.use(onceOnly()) the second
   press writes again (2 fails); with fetch() back in deposit_core.js the words
   are the browser's (2 fails); with the 16 px rule of m/arkiv-m.css section 28 off the hand-in form 4 fails;
   without typed() in m/app.js 5 fails. */
import express from 'express';
import { launchChromium } from './browser.mjs';
import { onceOnly } from '../api/once_only.js';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${String(x).slice(0, 600)}`)); };

/* ══ 1. ONE KEY, ONE WRITE ════════════════════════════════════════════════ */
console.log('\none key, one write');
{
  let wrote = 0, clock = 0, no = 0;
  const a = express(); a.use(express.json());
  a.use((req, _res, next) => { req.fm = { kind: 'user', user: { id: req.get('x-who') || 1 } }; next(); });
  a.use(onceOnly({ keepMs: 1000, max: 3, now: () => clock }));
  a.post('/w', async (req, res) => { if (req.body.slow) await new Promise((r) => setTimeout(r, 120)); wrote += 1; res.json({ n: wrote }); });
  a.post('/no', (_req, res) => { no += 1; res.status(422).json({ refused: ['no'] }); });
  a.get('/w', (_req, res) => res.json({ n: wrote }));
  const s = a.listen(0); await new Promise((r) => s.once('listening', r));
  const u = `http://127.0.0.1:${s.address().port}`;
  const send = async (path, key, body = {}, who = '1') => { const r = await fetch(u + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-who': who, ...(key ? { 'x-request-key': key } : {}) }, body: JSON.stringify(body) });
    return { status: r.status, before: r.headers.get('x-request-answered'), ...(await r.json()) }; };
  const K = (n) => `${'0'.repeat(20)}${n}`;
  const one = await send('/w', K(1)), two = await send('/w', K(1));
  check('the same key is answered with what the first one did', wrote === 1 && one.n === 1 && two.n === 1 && two.before === 'before', JSON.stringify([one, two, wrote]));
  await send('/w', K(2));
  check('another key is another change', wrote === 2, wrote);
  await send('/w', null); await send('/w', null);
  check('a change without a key goes through as before', wrote === 4, wrote);
  const both = await Promise.all([send('/w', K(3), { slow: true }), send('/w', K(3), { slow: true })]);
  check('a second send that arrives while the first is being written waits for it', wrote === 5 && both[0].n === both[1].n, JSON.stringify([both, wrote]));
  const other = await send('/w', K(3), {}, '2');
  check('another person with the same key gets nobody else\u2019s answer', other.before == null && wrote === 6, JSON.stringify(other));
  await send('/no', K(4)); await send('/no', K(4));
  check('a refusal is not kept: the next try is asked again', no === 2, no);
  clock = 2000; await send('/w', K(1));
  check('an answer is kept for a while and not for ever', wrote === 7, wrote);
  check('a key that is not one of ours is ignored', (await send('/w', 'short')).before == null && (await send('/w', 'short')).before == null && wrote === 9, wrote);
  s.close();
}

/* ══ THE FORMS ════════════════════════════════════════════════════════════ */
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', reducedMotion: 'reduce' });

const open = async (hash) => {
  const page = await ctx.newPage(); page.sent = []; page.lose = 0; page.errs = [];
  page.on('pageerror', (e) => page.errs.push(e.message));
  await page.route('**/api/**', async (route) => {
    const q = route.request();
    if (q.method() === 'GET') return route.continue();
    /* The server does the work; `lose` answers never come back. */
    const r = await route.fetch();
    const say = { path: new URL(q.url()).pathname, key: q.headers()['x-request-key'] || null, before: r.headers()['x-request-answered'] || null, status: r.status(),
      body: /json/.test(q.headers()['content-type'] || '') ? q.postDataJSON() : null };
    page.sent.push(say);
    if (page.lose > 0 && !(say.body && say.body.dry_run === true)) { page.lose -= 1; say.lost = true; return route.abort('internetdisconnected'); }
    return route.fulfill({ response: r });
  });
  await page.goto(`${base}/?ui=phone#${hash}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !document.querySelector('.m-deck .m-skel, .m-deck .skel'), null, { timeout: 15000 }).catch(() => {});
  return page;
};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const photo = { name: 'receipt.png', mimeType: 'image/png', buffer: png };
const chip = (page, words, i = 0) => page.locator('.m-deck .depchip:visible, .m-deck .m-chip:visible', { hasText: words }).nth(i).click();
/* Two taps in one instant: what a thumb does on a slow page. */
const twice = (page, sel) => page.locator(sel).first().evaluate((b) => { b.click(); b.click(); });
const LOST = /The connection dropped before the answer came\. What you typed is still here/;
const commits = (page, re) => page.sent.filter((s) => re.test(s.path) && !(s.body && s.body.dry_run === true));
const deckText = (page) => page.evaluate(() => document.querySelector('.m-deck').innerText);

console.log('\ntaking cash, with the connection dropping at the worst moment');
{
  const p = await open('deposits');
  const first = await p.$eval('.m-collect', (b) => [b.querySelector('.k b').textContent.trim(), b.querySelector('.v b').textContent.trim()]);
  await p.locator('.m-collect').first().click();
  const filled = await p.evaluate(() => [document.querySelector('.m-picked strong')?.textContent, document.querySelector('.m-amount').value, document.querySelector('.m-picked').innerText]);
  check('a tap on a driver to collect from fills in him and what he holds', filled[0] === first[0] && `AED ${Number(filled[1]).toLocaleString('en-US', { minimumFractionDigits: 2 })}` === first[1], JSON.stringify([first, filled]));
  check('and the form says he holds it, since when', /He holds (at most )?AED [\d,.]+, since \d+ \w{3}( \d{4})?\./.test(filled[2]), filled[2]);
  await p.locator('.m-supervisors .m-chip').first().click();
  await p.locator('.m-amount').fill('750');
  await p.locator('.m-file').setInputFiles(photo);
  await p.waitForFunction(() => /KB/.test(document.querySelector('.m-deck').innerText));
  await p.locator('.m-form input[type=text].m-noteinput').fill('counted at the car');
  await p.locator('.m-btn', { hasText: 'Preview' }).click();
  await p.waitForFunction(() => !document.querySelector('.m-btn.primary').disabled, null, { timeout: 8000 });
  const pv = await deckText(p);
  check('Preview says what will be written, that nothing is yet, and what he holds after it', /Nothing is recorded yet\. After it he holds (at most )?AED 1,530\.00\./.test(pv), (pv.match(/Nothing is recorded[^\n]*/) || [''])[0]);
  p.lose = 1;
  await twice(p, '.m-btn.primary');
  await p.waitForFunction(() => /connection dropped|Failed to fetch|Recorded\./.test(document.querySelector('.m-deck').innerText), null, { timeout: 8000 });
  const lost = await deckText(p);
  check('a lost answer is said in words, and never "Failed to fetch"', LOST.test(lost) && !/Failed to fetch/i.test(lost), lost.slice(-400));
  check('two taps sent one entry', commits(p, /ledger\/entry$/).length === 1, JSON.stringify(commits(p, /ledger\/entry$/).length));
  const kept = await p.evaluate(() => [document.querySelector('.m-amount').value, document.querySelector('.m-form input[type=text].m-noteinput').value, document.querySelector('.m-picked strong')?.textContent, document.querySelector('.m-shot').style.display !== 'none', document.querySelector('.m-btn.primary').disabled]);
  check('nothing typed was lost, and the button works again', kept[0] === '750' && kept[1] === 'counted at the car' && kept[2] === first[0] && kept[3] === true && kept[4] === false, JSON.stringify(kept));
  await p.locator('.m-btn.primary').click();
  await p.waitForFunction(() => /Recorded\./.test(document.querySelector('.m-deck').innerText), null, { timeout: 8000 });
  const two = commits(p, /ledger\/entry$/);
  check('the second press is answered by the first: one entry, not two', two.length === 2 && two[0].key && two[0].key === two[1].key && two[0].before == null && two[1].before === 'before' && two[1].status === 200, JSON.stringify(two.map((x) => [x.key?.slice(0, 6), x.before, x.status])));
  check('and the form is empty for the next driver', await p.evaluate(() => document.querySelector('.m-amount').value === '' && document.querySelector('.m-btn.primary').disabled));
  check('nothing was thrown', !p.errs.length, p.errs.join(' | '));
  await p.close();
}

console.log('\nthe other forms: one change for two taps, and nothing typed is lost');
{
  /* An advance, through the desktop's own form in the frame. */
  const p = await open('advance');
  await p.waitForSelector('.depform');
  await chip(p, 'Ahsan');
  const who = await p.$eval('.depform datalist option', (o) => o.value);
  await p.locator('.depform input[type=search]').fill(who); await p.locator('.depform input[type=search]').dispatchEvent('change');
  await p.locator('.depform .depamount').fill('300');
  await p.locator('.depform input[type=file]').setInputFiles(photo);
  await p.locator('.depform input[type=text]').last().fill('cash for the week');
  await p.waitForTimeout(400);
  await p.locator('.depform .btn', { hasText: 'Preview' }).click();
  await p.waitForFunction(() => !document.querySelector('.depform .btn.primary').disabled, null, { timeout: 8000 }).catch(() => {});
  p.lose = 1;
  await twice(p, '.depform .btn.primary');
  await p.waitForFunction(() => /connection dropped|Failed to fetch/.test(document.querySelector('.m-deck').innerText), null, { timeout: 8000 }).catch(() => {});
  check('an advance: a lost answer in words, one entry sent for two taps', LOST.test(await deckText(p)) && commits(p, /ledger\/entry$/).length === 1, `${commits(p, /ledger\/entry$/).length} :: ${(await deckText(p)).slice(0, 900)}`);
  const kept = await p.evaluate(() => [document.querySelector('.depform .depamount').value, [...document.querySelectorAll('.depform input[type=text]')].at(-1).value]);
  check('\u2026and the amount and the note are still there', kept[0] === '300' && kept[1] === 'cash for the week', JSON.stringify(kept));
  await p.locator('.depform .btn.primary').click();
  await p.waitForTimeout(700);
  const two = commits(p, /ledger\/entry$/);
  check('\u2026and pressed again it is one entry', two.length === 2 && two[1].before === 'before', JSON.stringify(two.map((x) => [x.key?.slice(0, 6), x.before, x.status])));
  await p.close();
}
{
  const p = await open('garage-visit/new');
  await p.waitForSelector('.depform');
  const plate = await p.$eval('#g-cars option, datalist.g-cars option, datalist option', (o) => o.value);
  await p.locator('.depform input[placeholder="Plate"]').fill(plate); await p.locator('.depform input[placeholder="Plate"]').dispatchEvent('change');
  await p.locator('.depform select').first().selectOption({ index: 1 });
  await p.locator('.depform textarea').fill('noise from the front left wheel');
  await chip(p, 'Ahsan');
  await p.waitForTimeout(500);
  p.lose = 1;
  await twice(p, '.depform .btn.primary');
  await p.waitForFunction(() => /connection dropped|Failed to fetch/.test(document.querySelector('.m-deck').innerText), null, { timeout: 8000 }).catch(() => {});
  const c1 = p.sent.filter((s) => /garage/.test(s.path));
  check('a garage visit: a lost answer in words, one visit sent for two taps', LOST.test(await deckText(p)) && c1.length === 1 && c1[0].status < 300, `${JSON.stringify(c1.map((x) => [x.path, x.status]))} :: ${(await deckText(p)).slice(0, 500)}`);
  check('\u2026and what is wrong with the car is still there', await p.locator('.depform textarea').inputValue().catch(() => '') === 'noise from the front left wheel');
  await p.locator('.depform .btn.primary').click(); await p.waitForTimeout(900);
  const c2 = p.sent.filter((s) => s.path === c1[0]?.path);
  check('\u2026and pressed again it is the same visit', c2.length === 2 && c2[1].before === 'before', JSON.stringify(c2.map((x) => [x.path, x.before, x.status])));
  await p.close();
}
{
  const p = await open('recovered-trip');
  await p.waitForSelector('.depform');
  await chip(p, 'Ahsan');
  await p.locator('.depform input[type=file]').setInputFiles(photo);
  await p.waitForTimeout(500);
  await p.locator('.depform .btn', { hasText: 'Preview' }).click();
  await p.waitForFunction(() => { const b = [...document.querySelectorAll('.depform .btn.primary')].at(-1); return b && !b.disabled; }, null, { timeout: 8000 }).catch(() => {});
  p.lose = 1;
  await p.locator('.depform .btn.primary').last().evaluate((b) => { b.click(); b.click(); });
  await p.waitForFunction(() => /connection dropped|Failed to fetch/.test(document.querySelector('.m-deck').innerText), null, { timeout: 8000 }).catch(() => {});
  const c = commits(p, /unbooked\/money$/);
  check('a recovered trip\u2019s money: a lost answer in words, one receipt for two taps', LOST.test(await deckText(p)) && c.length === 1, `${JSON.stringify(p.sent.map((x) => [x.path, x.status, x.body?.dry_run]))} :: ${(await deckText(p)).slice(300, 900)}`);
  await p.close();
}
{
  /* An unauthorized trip: the page of one trip, answered in one step. */
  const p = await open('to-review/405');
  await p.waitForSelector('.g-next .btn.primary', { timeout: 8000 }).catch(() => {});
  await p.locator('.g-next .btn.primary').first().click();
  await p.waitForSelector('.g-under .depform');
  await chip(p, 'Ahsan');
  await p.locator('.g-under .depform textarea').first().fill('he says it was a friend');
  p.lose = 1;
  await twice(p, '.g-under .depform .btn.primary');
  await p.waitForFunction(() => /connection dropped|Failed to fetch/.test(document.querySelector('.m-deck').innerText), null, { timeout: 8000 }).catch(() => {});
  const c = commits(p, /case\/step$/);
  check('an unauthorized trip: a lost answer in words, one step for two taps', LOST.test(await deckText(p)) && c.length === 1, `${JSON.stringify(p.sent.map((x) => [x.path, x.status]))} :: ${(await deckText(p)).slice(0, 400)}`);
  check('\u2026and what was written is still there', await p.locator('.g-under .depform textarea').first().inputValue().catch(() => '') === 'he says it was a friend');
  await p.close();
}
{
  const p = await open('record-cost');
  await p.waitForSelector('.depform');
  /* The camera button is the form's own, beside the file picker. */
  check('a bill: the camera is one tap', await p.locator('.depform .dep-camera').first().isVisible() && await p.locator('.depform .dep-camera').first().evaluate((b) => b.getBoundingClientRect().height >= 44));
  await p.close();
}

console.log('\nfields, buttons and the camera, on every form');
{
  const small = [], cams = [];
  for (const hash of ['deposits', 'advance', 'record-cost', 'garage-visit/new', 'recovered-trip', 'hotel-payment']) {
    const p = await open(hash);
    const r = await p.evaluate(() => { const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
      const f = [...document.querySelectorAll('.m-deck :is(.depform, .m-form) :is(input:not([type=checkbox]):not([type=radio]), select, textarea)')].filter(vis);
      return { n: f.length, small: f.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => `${e.type} ${getComputedStyle(e).fontSize}`),
        low: [...f, ...document.querySelectorAll('.m-deck :is(.depform, .m-form) button')].filter(vis).filter((e) => Math.max(e.getBoundingClientRect().height, e.closest('.m-day')?.getBoundingClientRect().height || 0) < 43.5).map((e) => `${e.type} ${Math.round(e.getBoundingClientRect().height)}`),
        file: [...document.querySelectorAll('.m-deck :is(.depform, .m-form) input[type=file]')].filter(vis).map((e) => e.getAttribute('capture') === 'environment' || !!e.parentElement.querySelector('.dep-camera')) }; });
    if (!r.n || r.small.length || r.low.length) small.push(`${hash}: ${r.n} fields, ${[...r.small, ...r.low].join(', ')}`);
    if (r.file.some((x) => !x)) cams.push(hash);
    await p.close();
  }
  check('every field is 16 px or more and every control 44 px high', !small.length, small.join(' | '));
  check('every photo opens the camera, or has the button that does', !cams.length, cams.join(', '));
}

console.log('\ncoming back online with a form half filled');
{
  const p = await open('deposits');
  await p.locator('.m-amount').fill('410');
  await p.locator('.m-form input[type=text].m-noteinput').fill('half a note');
  await ctx.setOffline(true); await p.waitForTimeout(150); await ctx.setOffline(false);
  await p.evaluate(() => dispatchEvent(new Event('online'))); await p.waitForTimeout(900);
  const kept = await p.evaluate(() => [document.querySelector('.m-amount')?.value, document.querySelector('.m-form input[type=text].m-noteinput')?.value]);
  check('what was typed is still on the screen', kept[0] === '410' && kept[1] === 'half a note', JSON.stringify(kept));
  await p.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
