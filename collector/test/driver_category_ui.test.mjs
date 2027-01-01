/* DRIVER CATEGORY in the browser (FIX-STATUS DCT): the page, the Drivers list
   column and filter, and the badge on the driver page — against mockapi.mjs,
   on the Arkiv page. (It opened ?skin=classic by default until the Classic
   screen was removed on 2026-12-25; every page it opens is Arkiv now, and
   the few checks on a sentence Arkiv folds under ⓘ read it with words().)
     · a visitor reads every count, flag and row, and is told to sign in to set
       one; no tick boxes and no Set buttons are drawn for them;
     · a signed-in holder of drivers.categorise ticks two people and sets them
       Investor: the POST carries exactly those two and the category, and the
       answer is said on the page;
     · the address filters: #driver-category/cancelled, and a flag as the
       second part;
     · a name opens that person's history;
     · the Drivers list carries a Category column and a category filter that
       narrows the table;
     · the driver page shows the badge, read-only.
   Synthetic data only. SHOTS=<dir> writes screenshots there. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const SHOTS = process.env.SHOTS || null;

const LEVELS = Object.fromEntries(['ID', 'CT', 'EARN', 'COND', 'ACCUSE', 'REV', 'BK', 'LOC', 'VEH', 'SYS', 'HR', 'CASH'].map((c) => [c, 'F']));
const meAs = (caps, levels = LEVELS) => ({
  mode: 'open', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], now: new Date().toISOString(),
  signedIn: true, kind: 'user', user: { id: 31, email: 'test.hr@example.test', name: 'Test HR', prefs: {}, totp: false },
  restricted: null, mfaRequired: false, owner: false, preview: null, roles: ['HRO'], grants: [], teams: [],
  access: { levels, levelsAny: levels, byFleet: { ecosine: levels, egari: levels }, caps, capsAny: caps,
    scope: ['ecosine', 'egari'], allScope: true, preview: null },
  stepupFresh: true,
});
const HR = meAs(['drivers.categorise', 'export', 'agent.ask']);
const FIN = { ...meAs(['cost.record', 'cost.approve', 'export']), user: { id: 32, email: 'test.fin@example.test', name: 'Test Finance', prefs: {}, totp: false } };
/* The HR officer as the role model holds it: no bookings (BK), no cash. */
const HRO_LEVELS = Object.fromEntries(['ID', 'CT', 'DOC', 'HR', 'MRG', 'COND', 'ACCUSE', 'VEH', 'SYS'].map((c) => [c, 'F']));
const HRO = meAs(['drivers.categorise', 'hr.import', 'export', 'agent.ask'], HRO_LEVELS);

const browser = await launchChromium();
async function open(hash, { me = null, posts = null, tierPosts = null, tiersPatch = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  if (posts) {
    await page.route('**/api/driver-category', async (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      posts.push(JSON.parse(r.request().postData() || '{}'));
      return r.fulfill({ json: { ok: true, written: 2, unchanged: [], shadowed: [], change: {} } });
    });
  }
  if (tierPosts) {
    await page.route('**/api/driver-category/{thresholds,tier-override}', async (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      tierPosts.push({ path: new URL(r.request().url()).pathname, body: JSON.parse(r.request().postData() || '{}') });
      return r.fulfill({ json: { ok: true, set: { id: 9, effective_month: '2026-11', fleet_id: 'egari', category: 'investor', subcategory: null }, recomputed: [], tier: { tier: 'C', overridden: true } } });
    });
  }
  /* The mock's month of tiers, changed by the test before the page reads it. */
  if (tiersPatch) {
    await page.route('**/api/driver-category/tiers*', async (r) => {
      if (r.request().method() !== 'GET') return r.fallback();
      const resp = await r.fetch();
      return r.fulfill({ response: resp, json: tiersPatch(await resp.json()) });
    });
  }
  await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  return { page, errs, close: () => ctx.close() };
}
const text = async (page, sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
/* textContent: a plain note that Arkiv's focus pass folds under ⓘ is in the
   page but not drawn, and innerText skips it. Folded is not absent. */
const words = async (page, sel) => (await page.locator(sel).first().textContent().catch(() => '') || '').replace(/\s+/g, ' ');
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

console.log('\n1. a visitor reads it, and is told how to set one');
{
  /* 2026-12-25, Stage 2: the bare address opens the working list. */
  const w = await open('driver-category');
  const list = await text(w.page, '[data-panel="dcat-people"]');
  check('the page opens on the drivers to categorize now, and says of how many', /Showing 1 of 8 \(no category, drove in the last 60 days\)/.test(list)
    && await w.page.locator('[data-panel="dcat-people"] tbody tr').count() === 1, list.slice(0, 300));
  check('three choices of one list, each with its number', /To categorize now \(60 days\) · 1/.test(list) && /Drove in the last 180 days · 7/.test(list) && /Everyone · 8/.test(list), list.slice(0, 300));
  check('a column nobody on the list has a value in is not there (Tier, Checks), and the count is said again at the foot',
    JSON.stringify((await w.page.locator('[data-panel="dcat-people"] thead th').allInnerTexts()).map((x) => x.trim())) === JSON.stringify(['Driver', 'Fleet', 'HR number', 'Platforms', 'Last trip', 'Category'])
    && /^1 driver 0 categorized$/.test((await text(w.page, '[data-panel="dcat-people"] tfoot')).replace(/\s+/g, ' ').trim()), await text(w.page, '[data-panel="dcat-people"] tfoot'));
  check('the answer: how many still need a category', /^1 of 7 drivers who drove in the last 60 days still needs a category\./.test(await text(w.page, '#pageAnswer')), await text(w.page, '#pageAnswer'));
  const steps = await text(w.page, '[data-panel="dcat-setup"]');
  check('the order things are made in, and how far each is', /1\. Set a category .* To do 6 of 7 done/i.test(steps) && /2\. Add tier thresholds.* Done 2 sets in force for/i.test(steps)
    && /3\. Tiers follow.* Done 4 drivers with a tier/i.test(steps), steps);
  await w.close();
  const v = await open('driver-category/recent');
  const counts = await text(v.page, '[data-panel="dcat-counts"]');
  check('the counts: Company 4 (2 new, 1 commissioned, 1 fixed salary), Investors 1, Cancelled 1, Not yet categorized 2 of 8',
    /Company drivers\s*4\s*New 2 · Commissioned 1 · Fixed Salary 1/.test(counts) && /Investors\s*1/.test(counts) && /Cancelled\s*1/.test(counts)
    && /Not yet categorized\s*2\s*of 8 person records/.test(counts) && /To categorize now\s*1/.test(counts), counts);
  const flags = await text(v.page, '[data-panel="dcat-flags"]');
  check('the checks, each with its count, the three about a cancellation saying so', /Cancelled, still driving · 1/.test(flags) && /Cancelled, account or car still live · 1/.test(flags)
    && /Cancelled, still owes advances · 0 \(1 not known\)/.test(flags) && /New Driver → Commissioned within 14 days · 1/.test(flags), flags);
  const means = await text(v.page, '[data-panel="dcat-means"]');
  check('what each category means, with its people adding up to every record', /Hotel drivers, on a basic salary\./.test(means) && /fixed amount a month/.test(means)
    && await v.page.evaluate(() => { const t = document.querySelector('[data-panel="dcat-means"] table'); const n = (x) => +x.textContent.trim();
      return [...t.querySelectorAll('tbody tr')].reduce((a, tr) => a + n(tr.lastElementChild), 0) === n(t.querySelector('tfoot td:last-child')); }), means);
  check('an HR number is HR’s own: a record the HR system numbered by the clock shows none', !/EMP-\d/.test(await words(v.page, '[data-panel="dcat-people"]')) && /E-1000/.test(await words(v.page, '[data-panel="dcat-people"]')));
  const edit = await text(v.page, '[data-panel="dcat-edit"]');
  check('the visitor is told to sign in, and no tick box or Set button is drawn',
    /Sign in to set a category/.test(edit) && await v.page.locator('[data-pick]').count() === 0 && await v.page.locator('[data-set]').count() === 0, edit);
  const people = await text(v.page, '[data-panel="dcat-people"]');
  check('the table says each category in words, the cancellation with its date and reason, Not yet categorized as itself',
    /Company · Commissioned/i.test(people) && /Cancelled · \d+ \w+( \d{4})? · Resigned/i.test(people) && /Not yet categorized/i.test(people)
    && /owes: nothing recorded/i.test(people), people.slice(0, 600));
  check('the people who drove in the last 180 days: 7 of 8, with the way to all of them',
    /Showing 7 of 8 \(drove in the last 180 days\) · Show all 8/.test(people), people.slice(0, 200));
  check('nobody is spoken of as "he"', !/\b(his|he|him)\b/i.test(await words(v.page, '#view')), ((await words(v.page, '#view')).match(/.{40}\b(his|he|him)\b.{30}/i) || [''])[0]);
  await v.page.locator('[data-panel="dcat-people"] a', { hasText: 'Show all 8' }).click(); await v.page.waitForTimeout(900);
  check('…and everyone on asking', /Showing 8 of 8/.test(await text(v.page, '[data-panel="dcat-people"]')));
  check('no page error', v.errs.length === 0, v.errs.join(' | '));
  await shot(v.page, 'dcat-visitor');
  await v.close();
}

console.log('\n2. HR sets two people at once');
{
  const posts = [];
  const v = await open('driver-category/recent', { me: HR, posts });
  check('the editor is drawn for a holder of drivers.categorise, with a tick box per row',
    await v.page.locator('form.dcat-form').count() === 1 && await v.page.locator('[data-pick]').count() > 0);
  await v.page.locator('[data-pick="105"]').check();
  await v.page.locator('[data-pick="107"]').check();
  const who = await text(v.page, '#dcf-who');
  check('the form names who it will set', /Setting 2 people/.test(who), who);
  await v.page.selectOption('select[name="category"]', 'investor');
  check('Subcategory and the cancellation fields are hidden for Investor',
    await v.page.locator('label[data-for="company"]').isHidden() && await v.page.locator('label[data-for="cancelled"]').first().isHidden());
  await shot(v.page, 'dcat-hr');
  await v.page.locator('form.dcat-form button[type=submit]').click();
  await v.page.waitForTimeout(1200);
  check('the POST carries exactly those two people and the category, nothing else chosen for them',
    posts.length === 1 && JSON.stringify(posts[0].person_ids.sort()) === '[105,107]' && posts[0].category === 'investor' && !('subcategory' in posts[0]),
    JSON.stringify(posts));
  check('the page is drawn again from a fresh read, and the answer is said on it',
    /Saved for 2 people/.test(await text(v.page, '#dcf-out')) && await v.page.locator('[data-pick]:checked').count() === 0, await text(v.page, '#dcf-out'));
  /* Set on one row fills the form with his current category. */
  await v.page.locator('[data-set="104"]').click();
  check('Set on one row fills the form with his current category and the cancellation fields',
    await v.page.locator('select[name="category"]').inputValue() === 'cancelled'
    && (await v.page.locator('input[name="last_working_day"]').inputValue()).length === 10
    && /Setting 1 person/.test(await text(v.page, '#dcf-who')));
  check('no page error', v.errs.length === 0, v.errs.join(' | '));
  await v.close();
}

console.log('\n2b. the HR officer, who holds no bookings and no cash, is told so — never shown "never" or 0');
{
  const v = await open('driver-category', { me: HRO });
  const people = await text(v.page, '[data-panel="dcat-people"]');
  check('Last trip says "not shown", never "never"', /not shown/i.test(people) && !/\bnever\b/i.test(people), people.slice(0, 400));
  check('everyone is shown by default (who drove cannot be judged), and the lists that need it are not offered',
    /Showing 8 of 8/.test(people) && !/Drove in the last 180 days|To categorize now \(/.test(people), people.slice(0, 300));
  const flags = await text(v.page, '[data-panel="dcat-flags"]');
  check('the bookings and cash checks say "not shown", not 0', /Cancelled, still driving · not shown/.test(flags)
    && /Cancelled, still owes advances · not shown/.test(flags) && /Cancelled, account or car still live · 1/.test(flags), flags);
  const counts = await words(v.page, '[data-panel="dcat-counts"]');
  check('the page says what the role does not see', /does not see bookings, driver cash/i.test(counts)
    && /To categorize now\s*who drove is not shown to your role/i.test(counts)
    && /Who of them drives is not shown to your role/.test(await text(v.page, '#pageAnswer'))
    && /Not known\s*who drove is not shown to your role/i.test(await text(v.page, '[data-panel="dcat-setup"]')), counts.slice(-400));
  check('no page error', v.errs.length === 0, v.errs.join(' | '));
  await shot(v.page, 'dcat-hro');
  await v.close();
}

console.log('\n3. the address filters, and a name opens the history');
{
  const v = await open('driver-category/cancelled');
  const rows = await v.page.locator('[data-panel="dcat-people"] tbody tr').count();
  check('#driver-category/cancelled shows only the cancellation', rows === 1, String(rows));
  await v.close();
  const w = await open('driver-category/all/nearing_90');
  const t = await text(w.page, '[data-panel="dcat-people"]');
  check('a flag as the second part shows only those people', /day 91 in 10 days/i.test(t) && await w.page.locator('[data-panel="dcat-people"] tbody tr').count() === 1, t.slice(0, 300));
  await w.page.locator('[data-hist]').first().click();
  await w.page.waitForTimeout(400);
  const h = await text(w.page, '[data-panel="dcat-history"]');
  check('History opens their changes, with what is in force', /History — /i.test(h) && /in force/i.test(h) && /day 91/i.test(h), h.slice(0, 300));
  await w.close();
}

console.log('\n4. the Drivers list and the driver page');
{
  const v = await open('drivers');
  await v.page.click('#dmore'); await v.page.waitForTimeout(200);
  const head = await text(v.page, '[data-panel] table thead');
  const allHeads = await v.page.locator('th').allInnerTexts();
  check('the Drivers list has a Category column', allHeads.some((x) => /^Category/i.test(x.trim())), allHeads.join('|').slice(0, 300) + head);
  const before = await v.page.locator('#dcatf').count();
  await v.page.selectOption('#dcatf', 'investor');
  await v.page.waitForTimeout(200);
  const n = await text(v.page, '#dn');
  check('…and a category filter that narrows it', before === 1 && /^1 /.test(n.trim()), n);
  check('no page error', v.errs.length === 0, v.errs.join(' | '));
  await v.close();
  const d = await open('driver/p401');
  const b = await text(d.page, '.dcat-badge');
  check('the driver page shows the badge, read-only, with a way to every category', /Category Company · Commissioned/i.test(b)
    && await d.page.locator('.dcat-badge a[href*="driver-category"]').count() === 1, b);
  await shot(d.page, 'dcat-driver-badge');
  await d.close();
}

console.log('\n5. the phone driver screen shows the badge, read-only');
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block', isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await page.goto(`${base}/?ui=phone#driver/drv-0`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const b = await text(page, '.dcat-badge');
  check('the phone driver screen shows the category, and offers no way to change it',
    /Category Company · Commissioned/i.test(b) && await page.locator('form.dcat-form, [data-set]').count() === 0 && errs.length === 0, `${b} ${errs.join(' | ')}`);
  await shot(page, 'dcat-phone-badge');
  await ctx.close();
}

console.log('\n5b. tiers: the column, the filter, the tab, a set and an override');
{
  const v = await open('driver-category/recent');
  const heads = await v.page.locator('[data-panel="dcat-people"] th').allInnerTexts();
  check('the category table has last month\u2019s Tier column', heads.some((h) => /^Tier, /i.test(h.trim())), heads.join('|'));
  await v.page.selectOption('#dctier', 'A');
  const n = await text(v.page, '#dcn');
  check('…and a tier filter (two people are Tier A, one by override)', /^Showing 2 of 8 /.test(n.trim()), n);
  await v.close();
  const d = await open('drivers');
  await d.page.click('#dmore'); await d.page.waitForTimeout(200);
  const dh = await d.page.locator('th').allInnerTexts();
  await d.page.selectOption('#dtierf', 'C');
  check('the Drivers list has a Tier column and a tier filter', dh.some((h) => /^Tier, /i.test(h.trim())) && /^1 /.test((await text(d.page, '#dn')).trim()),
    `${dh.slice(0, 6).join('|')} ${await text(d.page, '#dn')}`);
  await d.close();
  const b = await open('driver/p401');
  check('the driver page badge carries the tier', /Tier A/i.test(await text(b.page, '.dcat-badge')), await text(b.page, '.dcat-badge'));
  await b.close();
  const t = await open('driver-category/tiers');
  const sets = await text(t.page, '[data-panel="tier-sets"]');
  check('the Tiers tab: the sets in force, each group in words', /Every fleet · every tiered driver/i.test(sets) && /AED 12,000/.test(sets)
    && /Every fleet · Company · New Driver/i.test(sets), sets.slice(0, 400));
  const mt = await text(t.page, '[data-panel="tier-month"]');
  check('…the month\u2019s tiers with counts, each "no tier" with its reason, the override shown',
    /Tier A\s*2/i.test(mt) && /cancelled on the month/i.test(mt) && /Investor paid the full EMI early/.test(mt), mt.slice(0, 500));
  /* CAL-K5: the column was headed "Net money in" over a figure with Bolt
     and Yango BEFORE commission. TIERNET (2026-12-18): the figure is now
     after each platform's commission, and the month's sentence names the
     shares measured for it (the mock: Bolt 30.34% on 144, Yango 22.09%). */
  const tHeads = await t.page.locator('[data-panel="tier-month"] th').allInnerTexts();
  const mw = await words(t.page, '[data-panel="tier-base"]');
  /* 2026-12-25, Stage 2: "Money in" became Tier base, with a total row, a
     statement of how it is built, and words where nobody drove. */
  check('…the money column is "Tier base (AED)", never "Money in", and its basis is said on the page — after commission, with the month\u2019s shares',
    tHeads.some((h) => /^Tier base \(AED\)/.test(h.trim())) && !tHeads.some((h) => /money in/i.test(h))
    && /after each platform\u2019s commission/.test(mw) && /less the 30\.3% by which Bolt\u2019s own net fell short of the price on the 144 priced /.test(mw)
    && /less the 22\.1% Yango kept/.test(mw) && /hotel at its fares, its platform fee not taken off/.test(mw)
    && !/before their commission/.test(mw), `${tHeads.join('|')} ${mw.slice(0, 900)}`);
  const sum = await t.page.evaluate(() => {
    const num = (x) => { const m = /([−-]?)(?:AED )?([\d,]+\.\d\d)/.exec(x || ''); return m ? Math.round((m[1] ? -1 : 1) * +m[2].replace(/,/g, '') * 100) : null; };
    const tb = document.querySelector('[data-panel="tier-month"] #tn').closest('.pbody, .panel').querySelectorAll('table'); const x = tb[tb.length - 1];
    const col = [...x.querySelectorAll('thead th')].findIndex((h) => /^Tier base/.test(h.textContent.trim()));
    return { rows: [...x.querySelectorAll('tbody tr')].map((r) => r.children[col].textContent.trim()), foot: num(x.querySelector('tfoot tr').children[col].textContent),
      cells: [...x.querySelectorAll('tbody tr')].reduce((a, r) => a + (num(r.children[col].textContent) || 0), 0),
      lines: [...document.querySelectorAll('[data-panel="tier-base"] .stmt tr')].map((r) => num(r.querySelector('.num').textContent)) };
  });
  check('…the column adds up to its foot, and the statement to the same figure', sum.foot > 0 && sum.cells === sum.foot && sum.lines.at(-1) === sum.foot
    && sum.lines[0] + sum.lines[1] + sum.lines[2] === sum.lines.at(-1) && sum.lines[3] === null, JSON.stringify(sum));
  check('…somebody who did not drive reads that, never AED 0.00', sum.rows.includes('did not drive') && !sum.rows.some((x) => /^(AED )?0\.00$/.test(x)), sum.rows.join(' | '));
  check('…the month says it is final, and what is on either side of it', /‹ \w+ \d{4}: before the first month worked out/.test(mt) && (new Date(Date.now() + 4 * 3600e3).getUTCDate() < 5 ? /Provisional until 5 \w+ \d{4}/i : /Final since 5 \w+ \d{4}/i).test(mt) && /not over yet ›/.test(mt), mt.slice(0, 260));
  check('…the reasons for no tier are grouped, and add up to the tile', /Reason for no tier Drivers no category on the month’s last day 2 .* No tier 4/.test(mt), mt.slice(0, 700));
  check('…the answer names the tiers', /2 drivers in Tier A, 1 in Tier B and 1 in Tier C\. 4 have no tier\./.test(await text(t.page, '#pageAnswer')), await text(t.page, '#pageAnswer'));
  const cellTitle = await t.page.locator('[data-panel="tier-month"] td span[title*="before commission"]').first().getAttribute('title').catch(() => null);
  check('…a driver\u2019s tier base carries what it was before commission and what came off for each platform',
    /before commission/.test(cellTitle || '') && /AED 412\.50 off for Bolt/.test(cellTitle || '') && /AED 96\.20 off for Yango/.test(cellTitle || '') && !/kept/.test(cellTitle || ''), String(cellTitle));
  check('…and a visitor is told how to set thresholds, with no Override button',
    /Sign in to set thresholds/.test(await text(t.page, '[data-panel="tier-add"]')) && await t.page.locator('[data-ov]').count() === 0);
  check('no page error', t.errs.length === 0, t.errs.join(' | '));
  await shot(t.page, 'tiers-visitor');
  await t.close();
  /* The review of TIERNET. A month worked out BEFORE the base was netted
     carries no basis (the route's commission is null): production's
     November from the deploy to the next pass. Its figures are Bolt and
     Yango at their trip prices, so the page must say that — not the netted
     sentence over gross figures. */
  const gross = await open('driver-category/tiers', { tiersPatch: (b) => {
    b.commission = null;
    for (const r of b.rows) Object.assign(r, { money_gross: null, bolt_off: null, yango_off: null });
    return b;
  } });
  const gt = await words(gross.page, '[data-panel="tier-base"]');
  check('a month worked out before the base was netted says its figures are Bolt and Yango at their trip prices, not after commission',
    /was worked out before Bolt and Yango counted after their commission/.test(gt) && /Bolt and Yango at their trip prices before their commission/.test(gt)
    && !/The tier base is after each platform/.test(gt) && !/Less:/.test(gt) && gross.errs.length === 0, gt.slice(0, 900));
  await gross.close();
  /* A figure not known after commission, on a driver whose Why gives an
     EARLIER reason (not the whole month): the cell says its own reason,
     never "see Why". */
  const un = await open('driver-category/tiers', { tiersPatch: (b) => {
    const r = b.rows.find((x) => x.revenue != null);
    Object.assign(r, { revenue: null, money_gross: 5000, bolt_off: null, yango_off: null, tier: null, computed: null,
      overridden: false, reason: 'not_whole_month', reason_text: b.reasons.not_whole_month, threshold: null });
    return b;
  } });
  const unTitle = await un.page.locator('[data-panel="tier-month"] td span[title^="not known after commission"]').first().getAttribute('title').catch(() => null);
  check('…a tier base not known after commission says why in its own words, not "see Why" over another reason',
    /no Bolt order/.test(unTitle || '') && /Yango\u2019s payment ledger/.test(unTitle || '') && !/see Why/.test(unTitle || '') && un.errs.length === 0, String(unTitle));
  await un.close();
  const OWN = meAs(['tiers.configure', 'drivers.categorise', 'export', 'agent.ask']);
  const tierPosts = [];
  const o = await open('driver-category/tiers', { me: OWN, tierPosts });
  await o.page.selectOption('form.dcat-form select[name="fleet_id"]', 'egari');
  await o.page.selectOption('form.dcat-form select[name="category"]', 'investor');
  await o.page.fill('form.dcat-form input[name="a_from"]', '9000');
  await o.page.fill('form.dcat-form input[name="b_from"]', '6000');
  const formCap = await words(o.page, '[data-panel="tier-add"]');
  check('the threshold form tells the person setting A and B what the base is: after each platform\u2019s commission (CAL-K5, TIERNET)',
    /Tier A: a tier base at or above/.test(formCap) && !/money in/i.test(formCap)
    && /after each platform\u2019s commission/.test(formCap) && /Bolt and Yango after theirs/.test(formCap), formCap.slice(0, 500));
  await shot(o.page, 'tiers-owner');
  await o.page.locator('[data-panel="tier-add"] button[type=submit]').click();
  await o.page.waitForTimeout(1200);
  const p0 = tierPosts.find((x) => x.path.endsWith('/thresholds'));
  check('the Owner adds a set: the POST carries the group and both figures',
    p0 && p0.body.fleet_id === 'egari' && p0.body.category === 'investor' && p0.body.a_from === '9000' && p0.body.b_from === '6000' && p0.body.subcategory === null, JSON.stringify(tierPosts));
  await o.page.locator('[data-ov="102"]').click();
  await o.page.selectOption('[data-panel="tier-override"] select[name="tier"]', 'B');
  await o.page.fill('[data-panel="tier-override"] input[name="reason"]', 'Two weeks off sick');
  await o.page.locator('[data-panel="tier-override"] button[type=submit]').click();
  await o.page.waitForTimeout(1200);
  const p1 = tierPosts.find((x) => x.path.endsWith('/tier-override'));
  check('…and overrides one person\u2019s tier, with the reason', p1 && p1.body.person_id === 102 && p1.body.tier === 'B'
    && p1.body.reason === 'Two weeks off sick' && /^\d{4}-\d{2}$/.test(p1.body.month), JSON.stringify(p1));
  check('no page error', o.errs.length === 0, o.errs.join(' | '));
  await o.close();
}

console.log('\n6. the Arkiv skin draws the page');
{
  const v = await open('driver-category/recent', { me: HR });
  const t = await text(v.page, '[data-panel="dcat-people"]');
  check('the page draws under the Arkiv skin, with no page error', /Company · Commissioned/i.test(t) && v.errs.length === 0, v.errs.join(' | ') || t.slice(0, 200));
  await shot(v.page, 'dcat-hr-arkiv');
  await v.close();
}

/* 7. INVESTOR FEES (docs/MASTER-PLAN.md stage 2, api/public/investor_fees.js).
   PROVED BY REVERTING, 2026-12-25: without `replaces_id` in the body the
   correction check fails; without the `!d.people.length` test in investorFees()
   the "nobody is an investor" check fails. 2026-12-28: with `f.mistake` read off
   the amount again, "a role that is not shown the amount" fails. */
console.log('\n7. investor fees');
{
  const sel = '[data-panel="dcat-investor-fees"]';
  const v = await open('driver-category', {});
  check('a visitor sees the fee and no form', /2,500\.00/.test(await text(v.page, sel)) && (await v.page.locator(`${sel} form`).count()) === 0, (await text(v.page, sel)).slice(0, 200));
  await v.close();

  /* HR marks a driver Investor and is not shown the amount: no form, and who enters it. */
  const hr = await open('driver-category', { me: HR }); check('who sets categories reads who enters the amount, and has no form', (await hr.page.locator(`${sel} .inf-form, ${sel} button[data-do]`).count()) === 0 && /Finance enters these amounts/.test(await words(hr.page, sel)), await words(hr.page, sel)); await hr.close();

  /* The amounts are emptied for a role without driver cash. The page read empty as
     "marks a mistake" and "no fee in force", for every investor (walked as the
     Operations manager, 2026-12-28). */
  const blind = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })).newPage(); await blind.route('**/api/auth/me*', (r) => r.fulfill({ json: HR }));
  await blind.route('**/api/driver-category/investor-fees*', async (r) => { const res = await r.fetch(); const d = await res.json(); return r.fulfill({ response: res, json: { ...d, _withheld: { CASH: '' }, people: d.people.map((x) => ({ ...x, monthly_aed: null, fees: x.fees.map((f) => ({ ...f, monthly_aed: null })) })) } }); });
  await blind.goto(`${base}/?ui=desktop#driver-category`, { waitUntil: 'networkidle' }); await blind.waitForSelector(sel); const bt = await text(blind, sel);
  check('a role that is not shown the amount reads that, and no fee is called a mistake or missing', /not shown to your role/.test(bt) && /In force/i.test(bt) && !/mistake|no fee in force/i.test(bt), bt.slice(0, 400)); await blind.context().close();

  const h = await open('driver-category', { me: FIN });
  const row = `${sel} tbody tr`; const go = async (scope, name) => { await h.page.locator(scope).getByRole('button', { name, exact: true }).first().click(); await h.page.waitForTimeout(900); };
  check('the fee is listed with its days, its state and who entered it', /In force/i.test(await text(h.page, row)) && /no fee here has a last day yet/.test(await words(h.page, sel)) && /2,500\.00/.test(await text(h.page, row)), await text(h.page, row));
  const bodies = [];
  h.page.on('request', (q) => { if (q.method() === 'POST' && q.url().endsWith('/investor-fees')) { const b = JSON.parse(q.postData()); if (b.dry_run === false) bodies.push(b); } });
  await go(sel, 'Correct');
  await h.page.fill(`${sel} [data-field="inf-aed"] input`, '2750.50');
  await h.page.fill(`${sel} [data-field="inf-note"] input`, 'The agreement says 2,750.50');
  await go(`${sel} .inf-form`, 'See what it does'); check('the check says that a second person approves it, and saves nothing', /once a second person approves it/.test(await words(h.page, `${sel} .inf-form`)) && !bodies.length, await words(h.page, `${sel} .inf-form`));
  await go(`${sel} .inf-form`, 'Save the correction');
  check('a correction names the entry it corrects', bodies.length === 1 && bodies[0].replaces_id === 1 && bodies[0].monthly_aed === 2750.5 && bodies[0].ends_on === null, JSON.stringify(bodies));
  const mid = await words(h.page, sel); check('it waits, and the entry before it is still in force', /Waits for a second person/i.test(mid) && /In force/i.test(mid), mid.slice(0, 500));
  await shot(h.page, 'dcat-investor-fees'); await go(row, 'Approve'); await go('tr.g-formrow', 'See what it does'); await go('tr.g-formrow', 'Approve');
  const after = (await h.page.locator(sel).innerText()).replace(/\s+/g, ' ');
  check('…approved, both entries stay on the list, the first one marked corrected', /2,500\.00/.test(after) && /2,750\.50/.test(after) && /Corrected by entry 2/i.test(after) && /corrects 1/.test(after), after.slice(0, 500));
  await go(row, 'It is a mistake'); await h.page.fill(`tr.g-formrow [data-field="why"] input`, 'It is another driver'); await go('tr.g-formrow', 'Mark it as a mistake');
  await go(row, 'Turn it down'); await h.page.fill(`tr.g-formrow [data-field="why"] input`, 'It is right'); await go('tr.g-formrow', 'Turn it down');
  check('an entry named a mistake waits too, and turned down it changes nothing', bodies[1]?.remove === true && bodies[1].replaces_id === 2 && /turned it down: It is right/.test(await words(h.page, sel)) && /In force/i.test(await words(h.page, sel)), JSON.stringify(bodies[1]));
  check('no page error', h.errs.length === 0, h.errs.join(' | '));
  await h.close();

  /* Nobody is or was an investor: no panel, no empty line. */
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.route('**/api/driver-category/investor-fees*', (r) => r.fulfill({ json: { today: '2026-12-25', people: [] } }));
  await page.goto(`${base}/?ui=desktop#driver-category`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  check('with nobody ever an investor there is no panel at all', (await page.locator(sel).count()) === 0 && (await page.locator('[data-panel="dcat-people"] tbody tr').count()) > 0);
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
