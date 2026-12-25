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
  const v = await open('driver-category');
  const counts = await text(v.page, '[data-panel="dcat-counts"]');
  check('the counts: Company 4 (2 new, 1 commissioned, 1 fixed salary), Investor 1, Cancelled 1, Not yet set 2',
    /Company\s*4\s*2 new · 1 commissioned · 1 fixed salary/i.test(counts) && /Investor\s*1/i.test(counts) && /Cancelled\s*1/i.test(counts)
    && /Not yet set\s*2/i.test(counts), counts);
  const flags = await text(v.page, '[data-panel="dcat-flags"]');
  check('the five flags, each with its count', /Drove after his last working day · 1/i.test(flags) && /Still live on a platform or holding a car · 1/i.test(flags)
    && /Still owes money · 0/i.test(flags) && /Not yet set, and driving · 1/i.test(flags) && /New Driver nearing day 91 · 1/i.test(flags), flags);
  const edit = await text(v.page, '[data-panel="dcat-edit"]');
  check('the visitor is told to sign in, and no tick box or Set button is drawn',
    /Sign in to set a category/.test(edit) && await v.page.locator('[data-pick]').count() === 0 && await v.page.locator('[data-set]').count() === 0, edit);
  const people = await text(v.page, '[data-panel="dcat-people"]');
  check('the table says each category in words, the cancellation with its date and reason, Not yet set as itself',
    /Company · Commissioned/i.test(people) && /Cancelled · \d+ \w+ · Resigned/i.test(people) && /Not yet set/i.test(people)
    && /owes: nothing recorded/i.test(people), people.slice(0, 600));
  check('by default, the people who drove in the last 180 days or have a category: 7 of 8',
    /7 people shown/.test(people), people.slice(0, 200));
  await v.page.locator('#dcall').check();
  check('…and everyone on asking', /8 people shown/.test(await text(v.page, '[data-panel="dcat-people"]')));
  check('no page error', v.errs.length === 0, v.errs.join(' | '));
  await shot(v.page, 'dcat-visitor');
  await v.close();
}

console.log('\n2. HR sets two people at once');
{
  const posts = [];
  const v = await open('driver-category', { me: HR, posts });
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
  check('everyone is shown by default (who drove cannot be judged), and the switch says why',
    /8 people shown/.test(people) && await v.page.locator('#dcall').isDisabled() && await v.page.locator('#dcall').isChecked());
  const flags = await text(v.page, '[data-panel="dcat-flags"]');
  check('the bookings and cash flags say "not shown", not 0', /Drove after his last working day · not shown/i.test(flags)
    && /Still owes money · not shown/i.test(flags) && /Not yet set, and driving · not shown/i.test(flags)
    && /Still live on a platform or holding a car · 1/i.test(flags), flags);
  const counts = await words(v.page, '[data-panel="dcat-counts"]');
  check('the page says what the role does not see', /does not see bookings, driver cash/i.test(counts)
    && /who of them is driving is not shown to your role/i.test(counts), counts.slice(-400));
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
  check('a flag as the second part shows only those people', /day 91 in 10d/i.test(t) && await w.page.locator('[data-panel="dcat-people"] tbody tr').count() === 1, t.slice(0, 300));
  await w.page.locator('[data-hist]').first().click();
  await w.page.waitForTimeout(400);
  const h = await text(w.page, '[data-panel="dcat-history"]');
  check('History opens his changes, with what is in force', /History — /i.test(h) && /in force/i.test(h) && /day 91/i.test(h), h.slice(0, 300));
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
  const v = await open('driver-category');
  const heads = await v.page.locator('[data-panel="dcat-people"] th').allInnerTexts();
  check('the category table has last month\u2019s Tier column', heads.some((h) => /^Tier, /i.test(h.trim())), heads.join('|'));
  await v.page.selectOption('#dctier', 'A');
  const n = await text(v.page, '#dcn');
  check('…and a tier filter (two people are Tier A, one by override)', /^2 /.test(n.trim()), n);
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
  const mw = await words(t.page, '[data-panel="tier-month"]');
  check('…the money column is "Money in", never "Net money in", and its basis is said beside it — after commission, with the month\u2019s shares',
    tHeads.some((h) => /^Money in/i.test(h.trim())) && !tHeads.some((h) => /net money/i.test(h))
    && /after each platform\u2019s commission/.test(mw) && /less the 30\.3% by which Bolt\u2019s own net fell short of the price on the 144 priced /.test(mw)
    && /less the 22\.1% Yango kept/.test(mw) && /hotel at its fares, its platform fee not taken off/.test(mw)
    && !/before their commission/.test(mw), `${tHeads.join('|')} ${mw.slice(0, 900)}`);
  const cellTitle = await t.page.locator('[data-panel="tier-month"] td span[title*="before commission"]').first().getAttribute('title').catch(() => null);
  check('…a driver\u2019s Money in carries what it was before commission and what came off for each platform',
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
  const gt = await words(gross.page, '[data-panel="tier-month"]');
  check('a month worked out before the base was netted says its figures are Bolt and Yango at their trip prices, not after commission',
    /was worked out before Bolt and Yango counted after their commission/.test(gt) && /Bolt and Yango at their trip prices before their commission/.test(gt)
    && !/Money in is after each platform/.test(gt) && gross.errs.length === 0, gt.slice(0, 900));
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
  check('…a Money in not known after commission says why in its own words, not "see Why" over another reason',
    /no Bolt order/.test(unTitle || '') && /Yango\u2019s payment ledger/.test(unTitle || '') && !/see Why/.test(unTitle || '') && un.errs.length === 0, String(unTitle));
  await un.close();
  const OWN = meAs(['tiers.configure', 'drivers.categorise', 'export', 'agent.ask']);
  const tierPosts = [];
  const o = await open('driver-category/tiers', { me: OWN, tierPosts });
  await o.page.selectOption('form.dcat-form select[name="fleet_id"]', 'egari');
  await o.page.selectOption('form.dcat-form select[name="category"]', 'investor');
  await o.page.fill('form.dcat-form input[name="a_from"]', '9000');
  await o.page.fill('form.dcat-form input[name="b_from"]', '6000');
  const formCap = await text(o.page, '[data-panel="tier-add"]');
  check('the threshold form tells the person setting A and B what the base is: after each platform\u2019s commission (CAL-K5, TIERNET)',
    /last month\u2019s money in at or above/.test(formCap) && !/net money in/i.test(formCap)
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
  const v = await open('driver-category', { me: HR });
  const t = await text(v.page, '[data-panel="dcat-people"]');
  check('the page draws under the Arkiv skin, with no page error', /Company · Commissioned/i.test(t) && v.errs.length === 0, v.errs.join(' | ') || t.slice(0, 200));
  await shot(v.page, 'dcat-hr-arkiv');
  await v.close();
}

/* 7. INVESTOR FEES (docs/MASTER-PLAN.md stage 2, api/public/investor_fees.js).
   PROVED BY REVERTING, 2026-12-25: without `replaces_id` in the body the
   correction check fails; without the `!d.people.length` test in investorFees()
   the "nobody is an investor" check fails. */
console.log('\n7. investor fees');
{
  const sel = '[data-panel="dcat-investor-fees"]';
  const v = await open('driver-category', {});
  check('a visitor sees the fee and no form', /2,500\.00/.test(await text(v.page, sel)) && (await v.page.locator(`${sel} form`).count()) === 0, (await text(v.page, sel)).slice(0, 200));
  await v.close();

  const h = await open('driver-category', { me: HR });
  const row = `${sel} tbody tr`;
  check('the fee is listed with its days, its state and who entered it', /In force/i.test(await text(h.page, row)) && /every fee here still runs/.test(await words(h.page, sel)) && /hr@example\.test/.test(await text(h.page, row)), await text(h.page, row));
  const bodies = [];
  h.page.on('request', (q) => { if (q.method() === 'POST' && q.url().endsWith('/investor-fees')) bodies.push(JSON.parse(q.postData())); });
  await h.page.locator(`${sel} [data-fee]`).first().click();
  await h.page.fill(`${sel} input[name="monthly_aed"]`, '2750.50');
  await h.page.fill(`${sel} input[name="note"]`, 'The agreement says 2,750.50');
  await h.page.locator(`${sel} button[type=submit]`).click();
  await h.page.waitForTimeout(1200);
  check('a correction names the entry it corrects', bodies.length === 1 && bodies[0].replaces_id === 1 && bodies[0].monthly_aed === 2750.5 && bodies[0].ends_on === null, JSON.stringify(bodies));
  const after = (await h.page.locator(sel).innerText()).replace(/\s+/g, ' ');
  check('…both entries stay on the list, the first one marked corrected', /2,500\.00/.test(after) && /2,750\.50/.test(after) && /Corrected by entry 2/i.test(after) && /corrects 1/.test(after), after.slice(0, 400));
  await h.page.locator(`${sel} [data-fee="2"]`).click();
  await h.page.locator('#inf-drop').click();
  await h.page.waitForTimeout(1200);
  check('an entry that should not be there is marked as a mistake by a third one', bodies[1]?.remove === true && bodies[1].replaces_id === 2 && /Marks a mistake/i.test((await h.page.locator(sel).innerText())), JSON.stringify(bodies[1]));
  check('…and an investor with no fee in force is said', /1 investor with no fee in force today/.test(await words(h.page, sel)), await words(h.page, sel));
  check('no page error', h.errs.length === 0, h.errs.join(' | '));
  await shot(h.page, 'dcat-investor-fees');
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
