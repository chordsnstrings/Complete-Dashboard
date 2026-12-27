/* POWERDRIVE ON THE PAGES THAT ARE NOT THE CHARGING PAGE — the Drivers
   directory's Charging wallet column, the driver money tab's wallet panel,
   and the vehicle page's charging panel, drawn against the mock in both
   skins.
   ═════════════════════════════════════════════════════════════════════════
   The operator, 2026-11-03: "show charging wallet balance for the drivers
   that we have" and "we can track how many times each vehicles are
   charging". The routes are test/yocharge.test.mjs's; the Charging page is
   test/charging_page.test.mjs's. What must hold here, on every other page
   that shows a wallet or a charge:
     · a linked wallet shows its balance; one below zero is marked; a
       fleet-wallet driver shows what is left of the company limit, tagged;
     · NO LINK IS NEVER AED 0 — a person with no wallet reads a dash with the
       reason, an account not placed on a person says that, and before
       PowerDrive has been read the column takes itself off the table with
       the route's own reason;
     · a car's charges carry how each reached the car, and its drivers open
       by the person address;
     · the Same person page carries the "Wallets to confirm" queue too (the
       operator, 2026-11-04) — see the last section.
   The mock's people: the directory's person ids are 100 + i (wallets on
   100–104: 182.40, −36.75, the fleet wallet with 912.30 left, 54.00,
   410.10); the driver page's profile ids are 401 + i (401 has a wallet, 402
   is on the fleet wallet, the rest have none). Synthetic names only. */
import { harness, settle } from './arkiv_pages.mjs';
import { whySuggested } from '../api/public/charging_review.js';
import { CLASSES } from '../api/public/access_model.js';

/* The window as the page writes it: 28 Nov to 27 Dec 2026, the year twice only when it differs. */
const dayW = (d, year) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).replace('Sept', 'Sep');
const spanWords = (a, b) => `${dayW(a, a.slice(0, 4) !== b.slice(0, 4))} to ${dayW(b, true)}`;
const ALL = Object.fromEntries(CLASSES.map((c) => [c.code, 'F']));
const ME = { signedIn: true, kind: 'user', mode: 'open', loaded: true, user: { id: 1, email: 'owner@example.test', name: 'Test Owner' }, owner: true, preview: null, restricted: null,
  roles: ['OWN'], fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }],
  access: { levels: ALL, levelsAny: ALL, caps: ['identity.merge'], capsAny: ['identity.merge'], byFleet: {}, scope: ['ecosine', 'egari'], allFleets: ['ecosine', 'egari'] } };

const { check, start, open, done } = harness('PowerDrive on the directory, the money tab and the vehicle page');
await start();
const txt = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() || '', sel);
/* The Charging wallet cell of every directory row, by its driver's id. */
const walletCells = (page) => page.evaluate(() => {
  const tbl = [...document.querySelectorAll('table')].find((t) => t.querySelector('th[data-key="charging_wallet"]'));
  if (!tbl) return null;
  const ths = [...tbl.querySelectorAll('thead th')];
  const at = ths.findIndex((t) => t.dataset.key === 'charging_wallet');
  return [...tbl.querySelectorAll('tbody tr')].map((tr) => {
    const td = tr.querySelectorAll('td')[at];
    return { id: (/#driver\/([^/?]+)/.exec(tr.querySelector('a[href*="#driver/"]')?.getAttribute('href') || '') || [])[1], cell: td?.textContent.replace(/\s+/g, ' ').trim() || '',
      bad: !!td?.querySelector('.bad'), title: td?.querySelector('[title]')?.getAttribute('title') || '' };
  });
});

for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#drivers — ${skin}`);
  const { ctx, page } = await open(skin, 'drivers');
  check('ten columns to begin with: the wallet waits under More columns', (await walletCells(page)) === null
    && await page.locator('[data-panel="drivers-list"] thead th').count() === 10);
  await page.click('#dmore'); await page.waitForTimeout(200);
  const cells = await walletCells(page);
  /* By the practice server's own ids: the repository is public and no name
     belongs in a test. */
  const of = (id) => cells?.find((c) => c.id === id);
  check('More columns brings the Charging wallet balance', Array.isArray(cells) && cells.length > 0, String(cells));
  check('a linked wallet shows its balance', of('drv-0')?.cell === '182.40', JSON.stringify(of('drv-0')));
  check('one below zero is marked, with what it means', of('drv-1')?.cell === '−36.75' && of('drv-1').bad
    && /owing PowerDrive/.test(of('drv-1').title), JSON.stringify(of('drv-1')));
  check('a fleet-wallet driver shows what is left of the company limit, tagged', of('drv-2')?.cell === '912.30 · fleet',
    JSON.stringify(of('drv-2')));
  const none = cells?.filter((c) => c.cell === '—') || [];
  check('a person with no linked wallet reads a dash with the reason — never AED 0',
    none.length > 0 && none.every((c) => /no PowerDrive charging wallet is linked to this person|not placed on a person/.test(c.title))
    && !cells.some((c) => c.cell === '0.00'), JSON.stringify(none.slice(0, 2)));
  /* REVERSION (run 2026-11-03): the column's render returning money(0) for
     a person with no wallet -> this check fails (rows read 0.00). */
  await ctx.close();
}
{
  console.log('\n#drivers — PowerDrive not read yet');
  const unread = 'PowerDrive has not been read yet — the charging collector runs every six hours once its key and client id are set (Settings → Charging).';
  const { ctx, page } = await open('arkiv', 'drivers', { fixtures: { '/api/charging/wallets': (_q, real) => ({ ...real, customers: 0, why: unread, rows: [] }) } });
  await page.click('#dmore'); await page.waitForTimeout(200);
  const cells = await walletCells(page);
  const body = await txt(page, '#view');
  check('the column takes itself off the table, and the reason the route gave is printed in its place',
    cells === null && body.includes('Charging wallet') && body.includes('PowerDrive has not been read yet'), `${String(cells)} ${body.slice(-600)}`);
  await ctx.close();
}

for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#driver …/money — ${skin}`);
  {
    const { ctx, page, answer } = await open(skin, 'driver/drv-0/money');
    const t = await txt(page, '[data-panel="driver-charging"]');
    check('a linked driver: the wallet balance and the last thirty days, as positions',
      /Charging wallet balance\s*AED 182\.40/.test(t) && /Charges, last 30 days\s*9/.test(t) && answer('/api/charging/driver')?.person_id === '401', t.slice(0, 300));
    const rows = await page.$$eval('[data-panel="driver-charging"] tbody tr', (r) => r.map((x) => x.textContent.replace(/\s+/g, ' ')));
    check('…its recent charges, each saying how it reached a car, or that it reached none',
      rows.length === 5 && /its own plate/.test(rows[2]) && /no car driven within 12 hours/.test(rows[4]), JSON.stringify(rows));
    check('…and whether the link was automatic, in words', /Linked automatically, by the mobile number on the PowerDrive account: it belongs to this person and to nobody else/.test(t), t.slice(-400));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(skin, 'driver/drv-1/money');
    const t = await txt(page, '[data-panel="driver-charging"]');
    check('a fleet-wallet driver: what is left of the limit leads, their own wallet beside it',
      /Company charging limit left\s*AED 912\.30/.test(t) && /Own wallet\s*AED 0\.00/.test(t) && /confirmed by a person/.test(t), t.slice(0, 300));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(skin, 'driver/drv-5/money');
    const t = await txt(page, '[data-panel="driver-charging"]');
    check('no wallet linked: the reason, and no figure', t.includes('No PowerDrive charging wallet is linked to this driver.') && !/AED/.test(t), t);
    await ctx.close();
  }
  {
    const { ctx, page, answers } = await open(skin, 'driver/U-TARIQ/money');
    const t = await txt(page, '[data-panel="driver-charging"]');
    check('an account not placed on a person: says so, and does not ask', /is not placed on a person/.test(t)
      && !answers.some((a) => a.path === '/api/charging/driver'), t);
    await ctx.close();
  }
}

let many;
/* Long lists fold (production's first read: 180 wallets, 124 suggestions,
   51 cars — 15,000px of page, 87,000 on a phone). */
{
  console.log('\n#charging — long lists fold');
  many = (list, n) => Array.from({ length: n }, (_, i) => ({ ...list[i % list.length], yc_user_id: `yc-${i}`, person_id: String(100 + (i % 10)) }));
  const { ctx, page } = await open('arkiv', 'charging', { fixtures: {
    '/api/charging/wallets': (_q, real) => ({ ...real, rows: many(real.rows, 30) }),
    '/api/charging/sessions': (_q, real) => ({ ...real, vehicles: Array.from({ length: 20 }, (_, i) => ({ ...real.vehicles[0], plate: `C${i}` })) }),
  } });
  const r = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null && !e.hidden).length;
    const btn = (panel) => document.querySelector(`[data-panel="${panel}"] .foldbtn`)?.textContent.trim() || '';
    return { wallets: vis('[data-panel="charging-wallets"] tbody tr'), wBtn: btn('charging-wallets'),
      cars: vis('[data-panel="charging-cars"] tbody tr'), cBtn: btn('charging-cars') };
  });
  check('the wallets and the cars show their first rows and say how many more there are',
    r.wallets === 12 && /Show the other 18 wallets/.test(r.wBtn)
    && r.cars === 12 && /Show the other 8 cars/.test(r.cBtn), JSON.stringify(r));
  await ctx.close();
}
/* The queue left this page on 2026-12-25 (UI audit, charging 7: matching
   people does not belong on a money page). Its fold is checked where it is
   drawn now, on the Same person page. */
{
  const { ctx, page } = await open('arkiv', 'same-person', { fixtures: {
    '/api/charging/review': (_q, real) => ({ ...real, review: many(real.review, 25) }) } });
  await page.waitForSelector('[data-panel="sp-charging-review"] .foldbtn', { timeout: 20000 });
  const seen = () => page.evaluate(() => [...document.querySelectorAll('[data-panel="sp-charging-review"] .pd-review tbody tr')].filter((e) => !e.hidden).length);
  const first = await seen(), words = await page.textContent('[data-panel="sp-charging-review"] .foldbtn');
  await page.click('[data-panel="sp-charging-review"] .foldbtn');
  check('the queue of wallets to confirm folds too, and opens whole on a click', first === 10 && /Show the other 15 suggestions/.test(words) && await seen() === 25, JSON.stringify([first, words]));
  await ctx.close();
}
/* REVERSION (run 2026-11-03): the queue's fold removed -> the first check
   fails (all 25 suggestions shown, no control). */

/* The overview's line in Status (the operator, 2026-11-03: "the driver pages
   should also have charging wallet"). A line of Status since Stage 5, named
   for what it is: a company limit left is not a wallet's balance.
   REVERSION: drop chargingLine from tabOverview's Status and all four fail. */
const tileOf = (page) => page.evaluate(() => {
  const r = [...document.querySelectorAll('[data-panel="driver-status"] tr')].find((x) => /^Charging (wallet balance|credit left)/i.test(x.textContent.trim()));
  if (!r) return null;
  const c = [...r.children].map((n) => n.textContent.replace(/\s+/g, ' ').trim());
  return { value: c[1], sub: c[2] || '', na: c[1] === '\u2014' ? c[2] : '', href: r.querySelector('a')?.getAttribute('href') || '' };
});
for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#driver overview — ${skin}`);
  for (const [addr, test] of [
    ['drv-0', (t) => t?.value === 'AED 182.40' && /PowerDrive, read/.test(t.sub) && /#driver\/[^/]+\/money/.test(t.href)],
    ['drv-1', (t) => t?.value === 'AED 912.30' && /of the company\u2019s limit/.test(t.sub)],
    ['drv-5', (t) => t && !/AED/.test(t.value) && /No PowerDrive charging wallet is linked to this driver/.test(`${t.sub} ${t.na}`)],
    ['U-TARIQ', (t) => t && !/AED/.test(t.value) && /not placed on a person/.test(`${t.sub} ${t.na}`)],
  ]) {
    const { ctx, page } = await open(skin, `driver/${addr}`);
    const t = await tileOf(page);
    check(`${addr}: the overview carries what is left to charge with — ${addr === 'drv-0' ? 'its balance, opening the Money tab'
      : addr === 'drv-1' ? 'the fleet limit left' : addr === 'drv-5' ? 'no wallet: the reason, not AED 0' : 'not placed: says so'}`, test(t), JSON.stringify(t));
    await ctx.close();
  }
}
/* REVERSION (run 2026-11-03): chargingWalletTile left out of OV_TILES -> the
   four overview checks fail in both skins (no tile at all). */

for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#vehicle — ${skin}`);
  {
    const { ctx, page, answer } = await open(skin, 'vehicle/L45235');
    const t = await txt(page, '[data-panel="veh-charging"]');
    const a = answer('/api/charging/vehicle');
    check('a car\'s charges in the window, with the window the route answered', /Charges\s*11/.test(t) && a && t.includes(spanWords(a.from, a.to)), t.slice(0, 300));
    check('…how they reached the car, in a line and on every row', /Matched to this car: by the nearest booking 1, by the only car its driver drove within 12 hours 8, by its own plate 2\./.test(t)
      && /its own plate/.test(t) && /the only car driven within 12 hours/.test(t), t.slice(0, 500));
    /* The recent charges' table (the first); the day-by-day table below it
       links its drivers the same way (CCD). */
    const links = await page.$$eval('[data-panel="veh-charging"] table', (ts) => ts.map((t) => [...t.querySelectorAll('tbody a')].map((e) => e.getAttribute('href'))));
    check('…and each driver opens by the person address', links[0]?.length === 2 && links.flat().length > 2
      && links.flat().every((h) => /^#driver\/p40\d/.test(h || '')), JSON.stringify(links.map((l) => l.slice(0, 3))));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(skin, 'vehicle/L12615');
    const t = await txt(page, '[data-panel="veh-charging"]');
    check('a car with no charge: says so, and why one might be missing — never a nought',
      /No PowerDrive charge was put on L12615 from \d{1,2} [A-Z][a-z]{2}/.test(t) && /another network/.test(t) && !/Charges\s*0/.test(t), t);
    await ctx.close();
  }
}

/* ── The queue on the Same person page too ─────────────────────────────────
   The operator, 2026-11-04: "yes add it to the same person page too" — the
   PowerDrive "Wallets to confirm" queue, until then a panel on #charging
   only, beside the name pairs on #same-person (on production 48 of its 124
   suggestions existed because one driver has two records on our side). The
   drawing is api/public/charging_review.js, shared with #charging, whose own
   checks are test/charging_page.test.mjs's; what must hold HERE is the
   wiring on this page, in both skins:
     · the panel is on the page, between the pairs waiting and the pairs
       answered (sameperson.js powerDriveQueue says why there);
     · its caption says what it decides — which of our drivers owns a
       PowerDrive account, not whether two records are one person — and the
       reader can SEE all of it: the Arkiv skin's focus pass cuts a caption
       over fifteen words to one line, and the first render's 45 words were
       cut after "— not…";
     · the wallets themselves are one click away, on #charging;
     · the suggestions are the route's, each with its reason and both
       buttons;
     · "Same driver" / "Not this driver" send exactly the pair on screen and
       the decision, and the queue is read again after each;
     · PowerDrive not read yet: the reason and no figure; the queue not
       readable: said in words, and the pairs still draw. */
const SPQ = '[data-panel="sp-charging-review"]';
const until = async (page, f, ms = 10000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (await f()) return true; await page.waitForTimeout(100); }
  return false;
};
const queueText = (page) => page.evaluate((s) => {
  const b = document.querySelector(`${s} .pbody`);
  return { t: b?.textContent.replace(/\s+/g, ' ').trim() || '', rows: b?.querySelectorAll('tbody tr').length ?? null,
    btn: b?.querySelectorAll('button').length ?? null, pairs: document.querySelectorAll('#view .sp-pair').length };
}, SPQ);
for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#same-person — the PowerDrive queue, ${skin}`);
  {
    /* Signed in: the server answers 401 to anybody else, so since 2026-12-26
       a visitor is offered the sign-in instead (second_reading_records). */
    const { ctx, page, answers } = await open(skin, 'same-person', { fixtures: { '/api/auth/me': ME } });
    const heads = await page.evaluate(() => [...document.querySelectorAll('#view .panel>h3')].map((h) => h.textContent.trim()));
    const at = heads.indexOf('Charging accounts (PowerDrive) to match');
    check('the panel is on the page, between the pairs waiting and the pairs answered',
      at > 0 && heads[at - 1] === 'Pairs to review' && heads[at + 1] === 'Decisions so far', JSON.stringify(heads));
    /* REVERSION (run 2026-11-04): the panel appended after "Already
       answered" instead -> this check fails (both skins); the panel not
       appended at all -> this check and the three below fail. */
    const cap = await page.evaluate((s) => {
      const c = document.querySelector(`${s} > p.cap`);
      if (!c) return null;
      const cs = getComputedStyle(c);
      return { t: c.textContent, shown: cs.display !== 'none' && c.offsetHeight > 0, clamp: cs.webkitLineClamp || 'none',
        link: document.querySelector(`${s} .pbody a.lnk`)?.getAttribute('href') || '' };
    }, SPQ);
    check('…its caption says it decides which of our drivers owns a PowerDrive account, not whether two records are one person — all of it on the face of the page',
      !!cap && /which of our drivers/i.test(cap.t) && /not whether two (?:of our )?records are one person/.test(cap.t) && cap.shown && cap.clamp === 'none',
      JSON.stringify(cap));
    /* REVERSION (run 2026-11-04): the first render's 45-word caption ("Each
       answer here decides which of our drivers a PowerDrive charging account
       belongs to — not whether two of our records are one person, …")
       restored -> this check fails under Arkiv (clamp 1: focus.js cut it to
       one line) and passes under classic, which focus.js never marks. */
    check('…and the wallets themselves are one click away, on Charging', /^#charging\b/.test(cap?.link || ''), JSON.stringify(cap));
    const real = answers.find((a) => a.path === '/api/charging/review')?.body;
    /* A table since 2026-12-25, and the reason in plain words
       (charging_review.js whySuggested); the route's own reason is unchanged. */
    const items = await page.$$eval(`${SPQ} tbody tr`, (li) => li.map((x) => ({ t: x.textContent.replace(/\s+/g, ' '),
      b: [...x.querySelectorAll('button')].map((b) => b.textContent) })));
    check('…the route’s suggestions, each with its reason and both buttons',
      !!real && real.review.length === 2 && items.length === 2 && items.every((x, i) => x.t.includes(real.review[i].yc_name)
        && x.t.includes(real.review[i].our_name) && x.t.includes(whySuggested(real.review[i].reason)) && x.b.join('|') === 'Same driver|Not this driver'),
      JSON.stringify(items));
    /* A decision is the reader's, sent as exactly the pair on screen; the
       queue is read again after it (this page's own `again`). */
    const sent = [];
    await page.route('**/api/charging/link', async (route) => {
      sent.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });
    const reads = () => answers.filter((a) => a.path === '/api/charging/review').length;
    const r0 = reads();
    /* Guarded, so a page without the queue fails the check below instead of
       dying on a click that waits 30 s for a button that is not there. */
    if (items.length === 2) {
      await page.click(`${SPQ} tbody tr:nth-child(1) button.btn:not(.ghost)`);
      await until(page, () => reads() > r0);
      await until(page, async () => (await page.$$(`${SPQ} tbody button:not([disabled])`)).length === 4);
      const r1 = reads();
      await page.click(`${SPQ} tbody tr:nth-child(2) button.ghost`);
      await until(page, () => reads() > r1);
    }
    check('"Same driver" and "Not this driver" send that customer, that person and the decision — and the queue is read again after each',
      sent.length === 2 && sent[0].yc_user_id === 'yc-r1' && sent[0].person_id === 105 && sent[0].decision === 'confirm'
      && sent[1].yc_user_id === 'yc-r2' && sent[1].person_id === 106 && sent[1].decision === 'refuse' && reads() === r0 + 2,
      JSON.stringify({ sent, reads: [r0, reads()] }));
    /* REVERSION (run 2026-11-04): decide('confirm') sending decision:
       'refuse' (charging_review.js) -> this check fails; this page's `again`
       made a no-op (the queue not read after a decision) -> this check
       fails. */
    /* The queue's route failing, on the page opened afresh (#zzz-not-a-page
       is the cheapest page to step through). */
    await page.route('**/api/charging/review*', (route) => route.fulfill({ status: 500, contentType: 'application/json',
      body: JSON.stringify({ error: 'internal', detail: 'the database did not answer' }) }));
    await page.evaluate(() => { location.hash = '#zzz-not-a-page'; });
    await page.waitForTimeout(600);
    await page.evaluate(() => { location.hash = '#same-person'; });
    await settle(page);
    await until(page, async () => /could not be read/.test((await queueText(page)).t));
    const e = await queueText(page);
    check('the queue not readable: the panel says so in words, and the pairs around it still draw',
      /The queue could not be read: 500 internal: the database did not answer/.test(e.t) && e.rows === 0 && e.pairs > 0, JSON.stringify(e));
    /* REVERSION (run 2026-11-04): readReview without its .catch -> this
       check fails (the panel stays on its skeleton, and the rejection is a
       page error). */
    await ctx.close();
  }
  {
    const unread = 'PowerDrive has not been read yet — the charging collector runs every six hours once its key and client id are set (Settings → Charging).';
    const { ctx, page } = await open(skin, 'same-person', { fixtures: {
      '/api/charging/review': (_q, real) => ({ ...real, customers: 0, why: unread, review: [], unplaced: [] }) } });
    const q = await queueText(page);
    check('PowerDrive not read yet: the panel gives the reason and no figure — no suggestion, no button, no count',
      q.t.includes(unread) && q.rows === 0 && q.btn === 0 && !/\d/.test(q.t) && q.pairs > 0, JSON.stringify(q));
    /* REVERSION (run 2026-11-04): drawReview's unread branch keyed on the
       list alone (`w.why ||` dropped) -> this check fails: the panel says
       "Nothing waiting", a claim nobody measured, in place of the reason. */
    await ctx.close();
  }
}

/* ── Every car's charging, day by day (CCD) ────────────────────────────────
   The operator, 2026-12-14: "let's start tracking charging sessions per car
   per day from now on". The route is test/yocharge.test.mjs's; what must
   hold on the pages, in both skins:
     · #charging draws one column a day the route answered, the charges on
       no car in their own FIRST row (never folded into a car's zero), a
       number where a car charged, a dot where it took bookings and was not
       charged, blank where neither — so a car that worked and never charged
       at PowerDrive is a row of dots, not a row of noughts;
     · a battery reading of 0 is "no reading" (the chargers' value when they
       did not read the car, measured on production 2026-12-14), never 0%;
     · a window cut to 62 days says so; at phone width the grid scrolls in
       its own box, the page does not slide sideways;
     · the vehicle page lists the car's days, a worked day with no charge
       as "none on record". */
const gridOf = (page) => page.evaluate(() => {
  const p = document.querySelector('[data-panel="charging-car-days"]');
  const tbl = p?.querySelector('table');
  if (!tbl) return null;
  const ths = [...tbl.querySelectorAll('thead th')].map((t) => t.textContent.trim());
  const trs = [...tbl.querySelectorAll('tbody tr')];
  return { ths, first: trs[0]?.textContent.replace(/\s+/g, ' ').trim() || '',
    rows: trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim())),
    titled: p.querySelectorAll('.cd-n[title]').length, low: tbl.querySelectorAll('.cd-low').length,
    /* textContent, not innerText: under Arkiv the long captions fold under
       the panel's "ⓘ notes" (api/public/focus.js) — in the page, one click
       away — and the tile labels are set in capitals by CSS. */
    text: p.textContent.replace(/\s+/g, ' '),
    plugCells: [...p.querySelectorAll('table')].slice(1).flatMap((t) => {
      const at = [...t.querySelectorAll('thead th')].findIndex((h) => /Lowest at plug-in/.test(h.textContent));
      return at < 0 ? [] : [...t.querySelectorAll('tbody tr')].map((tr) => tr.querySelectorAll('td')[at]?.textContent.trim() || '');
    }) };
});
for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#charging — every car, day by day — ${skin}`);
  {
    const { ctx, page, answer } = await open(skin, 'charging');
    const g = await gridOf(page);
    const a = answer('/api/charging/car-days');
    check('one column a day the route answered, between the car and its total', g && a && g.ths.length === a.days.length + 3
      && g.ths[0] === 'Car' && /^Sessions/.test(g.ths[g.ths.length - 1]), JSON.stringify(g?.ths));
    check('the sessions linked to no car stand in their own first row', /^Not linked/.test(g?.first || '') && a.off_car.length === a.days.length, g?.first);
    const never = a.cars.find((c) => c.days_worked && !c.charges);
    const row = never && g.rows.find((r) => r[0] === never.plate);
    check('a car that worked and was never charged at PowerDrive is a row of dots and blanks — never a nought',
      row && row.slice(2, -1).every((c) => c === '·' || c === '') && row.slice(2, -1).includes('·') && !row.slice(2, -1).includes('0'),
      JSON.stringify(row));
    check('every charged cell carries its detail, and a low battery at plug-in is marked',
      g.titled === a.rows.length && g.low === a.rows.filter((r) => r.soc_low).length && g.low > 0, `${g.titled} ${g.low}`);
    check('the key to the grid stands beside it, on the face of the page: ↓, · and empty each say what they mean',
      await page.evaluate(() => { const k = document.querySelector('[data-panel="charging-car-days"] .cd-key');
        return !!k && k.offsetHeight > 0 && /↓: one started below 20% battery/.test(k.textContent) && /·: the car took bookings and had no PowerDrive session/.test(k.textContent) && /Empty: neither/.test(k.textContent); }));
    check('…and every day fits the page: nothing off the right edge at 1500 px',
      await page.evaluate(() => { const s2 = document.querySelector('.cd-grid .tscroll'); return s2 && s2.scrollWidth <= s2.clientWidth + 1; }));
    check('a charge with no battery reading reads "no reading" — no cell reads 0%',
      g.plugCells.includes('no reading') && !g.plugCells.some((c) => c === '0%'), JSON.stringify(g.plugCells.slice(0, 12)));
    check('the worked-and-not-charged count, and why a charge may be missing, in the tiles',
      /Cars worked with no session\s*1 car/.test(g.text) && /may have needed no charge, charged on another network, or used a wallet that is not linked/.test(g.text), g.text.slice(0, 600));
    check('…and the charges on no car with their reasons under the ledger',
      new RegExp(`${a.totals.off_car} sessions in these dates are linked to no car: ${a.totals.off_car_reasons.no_link} by a PowerDrive customer linked to none of our drivers`).test(g.text),
      g.text.slice(-500));
    await ctx.close();
  }
  /* REVERSION (run 2026-12-14): cellOf returning esc(fmt(0)) for a worked
     day with no charge -> the dots check fails (the row reads 0s). */
  {
    const { ctx, page } = await open(skin, 'charging', { fixtures: {
      '/api/charging/car-days': (_q, real) => ({ ...real, capped: { asked_from: '2026-01-01', max_days: 62 } }) } });
    const g = await gridOf(page);
    check('a window cut to 62 days says so, and from which day it was asked', /reads at most 62 days: this shows .* not from 1 Jan 2026/.test(g?.text || ''),
      (g?.text || '').slice(0, 300));
    await ctx.close();
  }
}
/* The review of 2026-12-14: a reader whose role may not see sites (LOC),
   who charged (ID) or amounts (CASH) is sent those fields as null, named in
   `_withheld` (api/access/shape.js) — the Finance manager holds no LOC, the
   HR officer no CASH. The first build joined them unguarded: the drawing
   threw, and with it the whole Charging page. Now the panel says "not shown
   to your role", the other panels still draw, and a window where no charge
   carried a battery reading shows "—", not "0 charges". */
{
  console.log('\n#charging — every car, day by day — fields withheld from the role');
  const { ctx, page } = await open('classic', 'charging', { fixtures: {
    '/api/charging/car-days': (_q, real) => ({ ...real, _withheld: { LOC: 'none', ID: 'none', CASH: 'none' },
      rows: real.rows.map((r) => ({ ...r, sites: null, drivers: null, driver_refs: null, cost: null, soc_known: 0, soc_min: null, soc_low: 0 })),
      totals: { ...real.totals, cost: null, soc_known: 0, soc_low: 0 } }) } });
  const g = await gridOf(page);
  const others = await page.evaluate(() => ['charging-wallets', 'charging-cars']
    .map((k) => !!document.querySelector(`[data-panel="${k}"] table, [data-panel="${k}"] .kpi`)));
  check('withheld sites, drivers and amounts read "not shown to your role", and the page still draws',
    g && /not shown to your role/.test(g.text) && !/no linked driver/.test(g.text) && others.every(Boolean), JSON.stringify([others, (g?.text || '').slice(-400)]));
  check('no battery reading in the window: the low-battery tile is "—" with why, never "0 charges"',
    /Sessions started below 20% battery\s*—\s*none of/.test(g?.text || ''), (g?.text || '').slice(0, 700));
  await ctx.close();
}
/* REVERSION (run 2026-12-14): the ledger's `r.sites.join` unguarded -> the
   first check fails and the file's page-error check names the TypeError. */
{
  console.log('\n#vehicle — a car that worked and was never charged keeps its days');
  const { ctx, page } = await open('classic', 'vehicle/L12615', { fixtures: {
    '/api/charging/car-days': (q2, real) => (q2.plate === 'L12615' ? { ...real, rows: [] } : real) } });
  const t = await txt(page, '[data-panel="veh-charging"]');
  check('…the panel says no charge was put on it, and still lists the days it worked as "none on record"',
    /No PowerDrive charge was put on L12615/.test(t) && /Day by day/.test(t) && /none on record/.test(t), t.slice(0, 400));
  await ctx.close();
}
{
  console.log('\n#charging — every car, day by day — phone');
  const { ctx, page } = await open('arkiv', 'charging', { width: 390 });
  const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth,
    grid: !!document.querySelector('[data-panel="charging-car-days"] .tscroll table') }));
  check('at phone width the grid scrolls in its own box; the page does not slide sideways', w.grid && w.doc <= 391, JSON.stringify(w));
  await ctx.close();
}
for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#vehicle — day by day — ${skin}`);
  const { ctx, page, answer } = await open(skin, 'vehicle/L45235');
  const a = answer('/api/charging/car-days', (qq) => qq.plate === 'L45235');
  const v = await page.evaluate(() => {
    const p = document.querySelector('[data-panel="veh-charging"]');
    const tbl = [...(p?.querySelectorAll('table') || [])].find((t) => /Lowest at plug-in/.test(t.querySelector('thead')?.textContent || ''));
    return { head: /Day by day/.test(p?.innerText || ''), rows: tbl ? tbl.querySelectorAll('tbody tr').length : -1, text: (tbl?.innerText || '').replace(/\s+/g, ' ') };
  });
  check('the car\'s own days: every day it charged or worked, as the route answered for this plate',
    a && v.head && v.rows === a.rows.length + a.worked_only.length && a.plate === 'L45235', JSON.stringify([v.rows, a?.rows.length, a?.worked_only.length]));
  check('…a day it worked without a PowerDrive charge reads "none on record", and a 0 battery reads "no reading"',
    (!a.worked_only.length || /none on record/.test(v.text)) && (!a.rows.some((r) => !r.soc_known) || /no reading/.test(v.text)) && !/\b0%/.test(v.text),
    v.text.slice(0, 300));
  await ctx.close();
}
await done();
