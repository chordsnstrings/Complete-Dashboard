/* MONEY › WHERE THE MONEY IS — the page, in a browser, against the mock.
   ─────────────────────────────────────────────────────────────────────
   docs/WHERE-THE-MONEY-PLAN.md; api/public/where.js. The arithmetic is
   test/where_money.test.mjs; this file asserts what operations SEE:
   1. the six places as tiles, the check line that adds them back up to what
      was earned, and the bar — drawn from the very answer the page read;
   2. a place not measured prints its reason, never a bare dash;
   3. the cash list, oldest first, and "Received" opening the one hand-in
      form on that driver and the amount they hold (Phase 2);
   4. both skins, and a phone-width page that does not overflow sideways. */
import { chromium } from 'playwright';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const W = 'from=2026-12-01&to=2026-12-23';

console.log('\nthe page under Arkiv');
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?ui=desktop#where?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="where-collect"] table', { timeout: 20000 });
  const d = await page.evaluate(async (w) => (await fetch(`/api/money/where?${w}`)).json(), W);
  const txt = await page.evaluate(() => document.querySelector('#view').innerText);
  check('it is the Money section’s first page', await page.evaluate(() => {
    const strip = [...document.querySelectorAll('a')].filter((a) => /#where/.test(a.getAttribute('href') || ''));
    return strip.length > 0;
  }));
  check('the six places are on the face', ['In the bank', 'With the office', 'With drivers', 'Owed by platforms', 'Owed by hotels', 'Unexplained']
    .every((l) => new RegExp(l, 'i').test(txt)), txt.slice(0, 300));
  check('earned is the hero, at the figure the API returned',
    txt.includes(d.top.earned.toLocaleString('en-US', { minimumFractionDigits: 2 })), String(d.top.earned));
  check('the check line adds the places back up to it, in the shared name (REV1)', /Check: .* = AED [\d,.]+ Net Revenue/.test(txt));
  check('With the office is AT LEAST while no driver hand-in is recorded, and says why',
    /at least AED/i.test(txt) && /no driver hand-in is recorded/i.test(txt));
  check('With drivers is AT MOST, and says why', /at most AED/i.test(txt));
  check('the bar is drawn and labelled for a reader who cannot see it',
    /Where the AED/.test(await page.$eval('.where-bar', (e) => e.getAttribute('aria-label') || '')));
  check('Unexplained, and why, lists every reason the API itemised',
    (d.places.find((p) => p.key === 'unexplained').reasons || []).every((r) => txt.includes(r.why.slice(0, 40))));
  check('owed money says when it lands', /When the owed money lands/.test(txt));
  const heads = await page.$$eval('[data-panel="where-top"] th', (ths) => ths.map((t) => t.textContent.trim().toLowerCase()));
  check('tips, tolls and refunds are three columns, not one (the operator, 2026-12-24)',
    ['tips', 'tolls (salik)', 'refunds and expenses'].every((h) => heads.includes(h)) && !heads.includes('tips and refunds'), JSON.stringify(heads));
  check('the daily check lists every flag the API raised, under Needs attention (Phase 3)',
    /Needs attention/.test(txt) && (d.flags || []).every((f) => txt.includes(f.text)), JSON.stringify(d.flags));
  check('nothing on the page threw', errors.length === 0, errors.join(' | '));

  const rows = await page.$$eval('[data-panel="where-collect"] tbody tr', (trs) => trs.length);
  check('the cash list is there, one row per driver holding cash', rows === d.collect.people.length, `${rows} vs ${d.collect.people.length}`);
  const btn = await page.$('[data-panel="where-collect"] .where-recv');
  check('each row has a Received button for a reader who may record cash', !!btn);
  await btn.click();
  await page.waitForSelector('.where-handin .depform', { timeout: 10000 });
  const form = await page.evaluate(() => {
    const f = document.querySelector('.where-handin');
    const inputs = [...f.querySelectorAll('input')];
    return { heading: f.querySelector('h3')?.textContent || '', person: inputs.find((i) => i.type === 'search')?.value || '',
      amount: f.querySelector('.depamount')?.value || '' };
  });
  const first = d.collect.people[0];
  /* On THAT driver, not merely on somebody (review of 2026-12-24: a
     non-empty picker passed whoever it named). */
  check('Received opens the hand-in form on that driver', form.heading.includes(first.name) && form.person.startsWith(first.name)
    && !/new to the ledger/.test(form.person), JSON.stringify(form));
  check('…with the amount they hold already in it', form.amount === Number(first.with_driver).toFixed(2), `${form.amount} vs ${first.with_driver}`);

  /* PHASE 2: a hotel payment is checked before it can be saved, and the
     page sends exactly the kind, the dates and the reference typed. */
  const sent = [];
  await page.route('**/api/money/hotel-payment', (r) => {
    const b = JSON.parse(r.request().postData()); sent.push(b);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, dry_run: b.dry_run !== false, id: b.dry_run === false ? 7 : null,
      total: 25070, bookings: 223, sentence: `${b.dry_run === false ? 'Recorded' : 'Would record'} a hotel payment (synthetic).` }) });
  });
  const hp = '[data-panel="where-hotelpay"]';
  check('Record a hotel payment is there while hotels owe money', !!(await page.$(hp)));
  check('…and Record waits for a check', await page.$eval(`${hp} .btn.primary`, (b) => b.disabled));
  await page.fill(`${hp} input[type="text"] >> nth=1`, 'INV-DEC');
  await page.click(`${hp} .btn:not(.primary)`);
  await page.waitForSelector(`${hp} .depsentence`);
  check('Check shows what the server would record, and enables Record', /Would record/.test(await page.$eval(`${hp} .depsentence`, (e) => e.textContent))
    && !(await page.$eval(`${hp} .btn.primary`, (b) => b.disabled)));
  check('…having sent a dry run with the kind, the dates and the reference', sent.length === 1 && sent[0].dry_run === true
    && sent[0].settlement_class === 'on_account' && sent[0].covers_from === '2026-12-01' && sent[0].covers_to === '2026-12-23'
    && sent[0].reference === 'INV-DEC', JSON.stringify(sent[0]));
  /* A mistyped amount goes to the server as typed, to be refused — never as
     NaN → null → "take the bookings' total" (review of 2026-12-24). */
  await page.fill(`${hp} input[type="text"] >> nth=0`, '12 500');
  await page.click(`${hp} .btn:not(.primary)`);
  await page.waitForFunction((n) => window.__hpSent >= n, 2, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  check('a mistyped amount is sent as typed, not dropped', sent.length === 2 && sent[1].amount === '12 500', JSON.stringify(sent[1]));
  await page.fill(`${hp} input[type="text"] >> nth=0`, '');
  await page.click(`${hp} .btn:not(.primary)`);
  await page.waitForTimeout(300);
  await page.click(`${hp} .btn.primary`);
  await page.waitForTimeout(500);
  check('Record saves with the total the check showed, so the large-amount re-confirmation can see it',
    sent.length === 4 && sent[3].dry_run === false && sent[3].amount === 25070, JSON.stringify(sent.slice(2)));
  await ctx.close();
}

console.log('\nthe page under the classic skin');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?skin=classic#where?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="where-top"] table', { timeout: 20000 });
  const bare = await page.$$eval('.kpi .n', (ns) => ns.filter((n) => n.textContent.trim() === '—').length);
  const subs = await page.$$eval('.kpi', (ks) => ks.map((k) => k.innerText));
  check('it draws under the classic skin too', subs.length >= 7, String(subs.length));
  check('a dash on a tile carries its reason beside it', bare === 0 || subs.some((t) => /—/.test(t) && /recorded|measured|placed/.test(t)));
  check('nothing threw', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

console.log('\nat phone width');
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/?ui=desktop#where?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="where-collect"] table', { timeout: 20000 });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('the page does not scroll sideways (wide tables scroll in their own box)', over <= 1, `${over}px`);
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
