/* #hr-roster IN A REAL BROWSER — and the three pages it touches.
   ─────────────────────────────────────────────────────────────────────────
   Against the mock (mockapi.mjs), whose HR fixture dates are offsets from
   today so every status the page draws is present on every run. Checked:

     the roster      one row per person, each document in words ("Expired 5
                     days ago"), never a number; HR's label under its own
                     heading; who a later export removed; the matched accounts
                     linking to the existing driver page; every filter keeping
                     as many people as its tile counts. PROVED by taking out:
                     hrCounts() counting everybody ever listed, the sort put
                     back on the licence, "after the export" and the NO_FILTER
                     entry — each fails its own check
     the import      a synthetic workbook chosen, previewed, committed, and the
                     upload history grows; a wrong workbook is refused with its
                     reason and cannot be committed; a filename with no date
                     asks for one
     #compliance     HR's documents column, HR's date marked where it leads,
                     the platform's date kept beside it as a disagreement
     #same-person    an HR proposal marked as HR's, with the contradiction
     #driver         the Emirates ID number, the licence number and HR's
                     licence expiry — the one page that shows them

   reducedMotion 'reduce', because every .kpi figure counts up over 620ms and
   an assertion made mid-animation reads a number that was never in the data
   (docs/COVERAGE.md). Every workbook is synthetic. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { hrExport, person } from './hr_workbook.mjs';
import { HR_HEADERS } from '../src/hr_roster.js';
import { dubaiDay } from '../api/window.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
const text = (sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
/* A panel's words as written: Arkiv sets a panel heading in capitals with
   CSS, which innerText reports, so a check on a heading's wording reads
   textContent. */
const words = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

console.log('\nthe roster');
/* The Classic screen was removed (2026-12-25): this file used to open every
   page with ?skin=classic. It reads the Arkiv page now — the only one a
   browser can reach — whose panels, tiles and handles (data-panel, data-kpi)
   are the ones these checks always read; the four checks on a panel
   heading's wording read it through words() above. */
await page.goto(`${base}/#hr-roster`, { waitUntil: 'networkidle' });
const rendered = await page.waitForSelector('[data-panel="hr-roster"] table', { timeout: 20000 })
  .then(() => true).catch(() => false);
check('#hr-roster renders its roster table', rendered);
if (!rendered) {
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close(); process.exit(1);
}
{
  const onList = await text('[data-kpi="hr-on-list"]');
  check('the headline counts the people on the latest export', /\b6\b/.test(onList), onList.replace(/\n/g, ' | '));
  const off = await text('[data-kpi="hr-off-list"]');
  check('…and the people a newer export dropped, separately', /\b1\b/.test(off), off.replace(/\n/g, ' | '));
  await page.click('[data-panel="hr-roster"] .filters button[data-filter="removed"]');
  const roster = await text('[data-panel="hr-roster"]');
  /* The words of the side stage (2026-12-25): "180d ago expired" and "48d ≤90
     days" had to be decoded. The old symbols are refused by name. */
  for (const s of ['Expired 5 days ago', 'Due in 20 days', 'Due in 35 days', 'Due in 70 days', 'Valid to ', 'No date from HR']) {
    check(`a document can read "${s.trim()}"`, roster.includes(s));
  }
  check('…and no symbol or shorthand is left', !/≤|\d+d\b|\bok\b|\bmissing\b/.test(roster), (roster.match(/.{12}(≤|\d+d\b|\bok\b|\bmissing\b)/) || [])[0]);
  check('how many numbers HR filed is one column, not a line under every date', /4 of 4/.test(roster) && /3 of 4/.test(roster) && !/number on file|number not kept/.test(roster));
  check('no document NUMBER is on the page', !/PZ9Q|DL55\d|RT77|784-\d{4}-\d{7}-\d/.test(roster));
  check('HR’s label sits under its own heading, with the day it was true', /HR’s own label \(\d+ \w+ \d{4}\)/.test(roster) && /Compliant/.test(roster) && /Pending/.test(roster));
  check('…and a good label over a date that had already passed says so', /but its own date for the licence had already passed/.test(roster));
  check('someone dropped by a newer export says which export', /No, removed by the export of/.test(roster));
  check('a date carried from an earlier export says so', /from the .* export, blank in the latest/.test(roster));
  check('an HR id that cannot be matched says what was not found, and why, on the page', /Bolt id from HR not found in Bolt data/.test(roster) && /YAY: not collected by FleetMirror/.test(roster)
    && /Bolt refuses Ecosine the driver list/.test(await words('[data-panel="hr-roster"]')));
  const links = await page.$$eval('[data-panel="hr-roster"] a[href^="#driver/"]', (as) => as.map((a) => a.getAttribute('href')));
  check('matched accounts open the existing driver page, by person', links.some((h) => h.startsWith('#driver/p401')), links.slice(0, 6).join(' '));
  const rows = async () => page.$$eval('[data-hr="roster-table"] tbody tr', (trs) => trs.length);
  const all = await rows();
  check('every person is a row once the removed are shown', all === 7, String(all));
  await page.click('[data-panel="hr-roster"] .filters button[data-filter="removed"]');
  const mine = await rows();
  check('…and without them, as many rows as the tile counts', mine === 6 && !/In latest export/.test(await text('[data-hr="roster-table"]')), String(mine));
  const first = await page.$eval('[data-hr="roster-table"] tbody tr', (tr) => tr.children[2].innerText);
  check('the first row is the soonest expiry of any document, named', /^Passport expired 30 days ago/.test(first), first);
  await page.selectOption('[data-panel="hr-roster"] .filters select', 'egari');
  const eg = await rows();
  const egText = await text('[data-hr="roster-table"]');
  check('the fleet filter narrows to one fleet', eg === 2 && !/Ecosine/.test(egText), `${eg} rows`);
  await page.selectOption('[data-panel="hr-roster"] .filters select', '');
  const by = async (k) => { await page.click(`[data-panel="hr-roster"] .filters button[data-filter="${k}"]`); return rows(); };
  const n = async (k) => Number((await text(`[data-kpi="${k}"] .n`)).trim());
  check('each filter keeps as many people as its tile counts', await by('expired') === await n('hr-expired') && await by('due') === await n('hr-due') && await by('unlinked') === await n('hr-unlinked'),
    JSON.stringify([await n('hr-expired'), await n('hr-due'), await n('hr-unlinked'), await rows()]));
  const hist = await page.$$eval('[data-panel="hr-uploads"] tbody tr', (trs) => trs.length);
  check('the upload history lists each export', hist === 2, String(hist));
  check('…under plain headings, the file’s fingerprint only on hover', !/sha/i.test(await text('[data-panel="hr-uploads"]')) && !!(await page.$('[data-panel="hr-uploads"] td [title*="SHA-256"]')));
  check('the expiry table counts the people on the list per document',
    /Documents by expiry status/.test(await words('[data-panel="hr-expiry"]')));
  check('the shell offers no window or channel here: nothing on this page reads one', await page.evaluate(() => ![...document.querySelectorAll('#filters select, #filters .chip')].some((x) => x.offsetParent)));
  /* A tile's link opens the page already narrowed. The panel of before is
     marked: it is narrowed to the same one person by the click above, so a wait
     for one row alone was over before the new page was drawn, and the file of
     the next part went into a form about to be thrown away. */
  await page.evaluate(() => { document.querySelector('[data-panel="hr-roster"]').dataset.old = '1'; });
  await page.goto(`${base}/#hr-roster/unlinked`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => { const p = document.querySelector('[data-panel="hr-roster"]'); return p && !p.dataset.old && document.querySelectorAll('[data-hr="roster-table"] tbody tr').length === 1; }, null, { timeout: 10000 }).catch(() => {});
  check('#hr-roster/unlinked opens on the people no account is linked to', await rows() === 1, String(await rows()));
}

console.log('\nthe import: preview, then commit on purpose');
{
  const good = hrExport([person(1), person(2, { fleet: 'egari' })]);
  await page.setInputFiles('[data-panel="hr-import"] input[type=file]',
    { name: `active-drivers-${dubaiDay(new Date())}.xlsx`, mimeType: XLSX, buffer: good });
  check('commit is not offered before a preview', await page.$eval('[data-panel="hr-import"] .btn.primary', (b) => b.disabled));
  await page.click('[data-panel="hr-import"] .btnrow .btn:not(.primary)');
  await page.waitForSelector('[data-kpi="hrp-rows"]', { timeout: 10000 });
  const pv = await text('[data-panel="hr-preview"]');
  check('the preview says how many rows it read', /Rows read\s*\n?\s*2\b/i.test(pv), pv.slice(0, 200).replace(/\n/g, ' | '));
  check('…the fleet split', /Ecosine 1 · Egari 1/.test(pv));
  check('…how they matched, and that nothing matches by name', /never matched by name/.test(pv));
  const pvWords = await words('[data-panel="hr-preview"]');
  check('…the document expiry, per document', /Document expiry on this file/.test(pvWords));
  check('…the proposals, which are not merges', /none is a merge/.test(pv));
  check('…and the contradictions', /Where HR contradicts a link already held/.test(pvWords));
  check('commit is offered once the preview is clean', !(await page.$eval('[data-panel="hr-import"] .btn.primary', (b) => b.disabled)));
  await page.click('[data-panel="hr-import"] .btn.primary');
  check('committing without saying who is refused on the page', /Say who is uploading/.test(await text('[data-panel="hr-preview"]')));
  await page.fill('[data-panel="hr-import"] input[type=text]', 'Page Tester');
  await page.click('[data-panel="hr-import"] .btn.primary');
  await page.waitForSelector('[data-panel="hr-result"]', { timeout: 10000 });
  check('the commit reports what it wrote', /Written: upload \d+/.test(await text('[data-panel="hr-result"]')));
  await page.waitForFunction(() => document.querySelectorAll('[data-panel="hr-uploads"] tbody tr').length === 3, null, { timeout: 10000 }).catch(() => {});
  const hist = await page.$$eval('[data-panel="hr-uploads"] tbody tr', (trs) => trs.length);
  check('…and the upload history now has it', hist === 3, String(hist));

  const renamed = hrExport([person(3)], { headers: HR_HEADERS.map((h) => (h === 'Visa Expiry' ? 'Visa Expiration' : h)) });
  await page.setInputFiles('[data-panel="hr-import"] input[type=file]',
    { name: 'active-drivers-2026-09-01.xlsx', mimeType: XLSX, buffer: renamed });
  await page.click('[data-panel="hr-import"] .btnrow .btn:not(.primary)');
  await page.waitForSelector('.hr-refusals', { timeout: 10000 });
  const ref = await text('[data-panel="hr-preview"]');
  check('a workbook that is not the export is refused, with the column named',
    /cannot be imported/.test(ref) && /Visa Expiration/.test(ref) && /renamed/.test(ref), ref.slice(0, 300));
  check('…and cannot be committed', await page.$eval('[data-panel="hr-import"] .btn.primary', (b) => b.disabled));

  await page.setInputFiles('[data-panel="hr-import"] input[type=file]',
    { name: 'drivers.xlsx', mimeType: XLSX, buffer: hrExport([person(4)]) });
  check('a filename with no date shows the date field', await page.$eval('[data-panel="hr-import"] input[type=date]',
    (i) => !i.closest('.depfield').hidden));
}

console.log('\n#compliance shows HR’s documents, HR’s date first');
{
  await page.goto(`${base}/#compliance`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="compliance-people"] table', { timeout: 20000 });
  const t = await text('[data-panel="compliance-people"]');
  check('an HR documents column', /HR documents/i.test(t));
  /* Since 2026-12-25 the cell names the paper that needs somebody, and the
     row opens with every paper HR holds. */
  check('…with the paper that needs somebody', /Licence: Expired/i.test(t), t.slice(0, 300));
  await page.click('[data-panel="compliance-people"] tbody button, [data-panel="compliance-people"] tbody summary');
  const opened = await text('[data-panel="compliance-people"]');
  check('…and every document, with whether a number is on file, when the row is opened', /Passport/i.test(opened) && /RTA driver permit/i.test(opened)
    && /number/i.test(opened), opened.slice(0, 900));
  check('HR’s date is marked where it leads', /HR’s date/.test(t));
  check('…and the platform’s different date is kept beside it', /Hotel says/i.test(t));
  check('a person on HR’s list with no account is not called an unplaced account', /on HR’s list only/.test(t));
  /* textContent: on the Arkiv page this sentence is a plain note, which the
     focus pass folds under ⓘ once the page settles — innerText then reads
     it or not depending on whether the fold has run yet (seen both ways on
     2026-12-25). Folded is not absent. */
  const body = await page.evaluate(() => document.getElementById('view').textContent);
  check('the page says HR’s date is the one counted', /decides wherever it has a date/.test(body));
}

console.log('\n#same-person carries HR’s proposals and contradictions');
{
  await page.goto(`${base}/#same-person`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.sp-hr', { timeout: 20000 });
  const card = await text('.sp-hr');
  check('an HR proposal is marked as HR’s, with the employee', /HR’s list/i.test(card) && /employee\s+D101/i.test(card), card.slice(0, 200));
  check('…says a Yes merges nothing', /it merges nothing/.test(card));
  check('…and sends the reader to the contradiction, which is first on the page', /Settle the merge at the top of this page first/.test(card));
  /* First on the page since 2026-12-25, and in names and dates: the merge HR
     disagrees with was last, half folded, and quoted account ids. */
  const contra = await words('[data-panel="sp-hr-contra"]');
  check('the merge HR disagrees with has its own panel', /Review first: a merge HR disagrees with/i.test(contra), contra.slice(0, 200));
}

console.log('\n#driver shows the Emirates ID, the licence number and HR’s licence expiry');
{
  await page.goto(`${base}/#driver/drv-0`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.idcard', { timeout: 20000 });
  const eid = await text('.idcard [data-hr="emirates_id"]');
  const lic = await text('.idcard [data-hr="licence_no"]');
  const exp = await text('.idcard [data-hr="licence_expires"]');
  check('the Emirates ID number, marked as HR’s', /784-1990-\d{7}-1/.test(eid) && /HR/.test(eid), eid);
  check('the UAE licence number', /DL55\d{5}/.test(lic), lic);
  check('HR’s licence expiry', /Licence expires/i.test(exp), exp);
  const card = await text('.idcard');
  check('the licence pill is HR’s, with the platform’s different date beside it', /· HR/i.test(card) && /Hotel record: licence expire[sd]/i.test(card),
    card.slice(0, 300).replace(/\n/g, ' | '));
}

console.log('\nat phone width');
{
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const mp = await m.newPage();
  mp.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  await mp.goto(`${base}/#hr-roster`, { waitUntil: 'networkidle' });
  await mp.waitForSelector('[data-panel="hr-roster"] table', { timeout: 20000 });
  const over = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('the page does not scroll sideways at 390px', over <= 1, `${over}px`);
  await m.close();
}

check('no page error anywhere', errs.length === 0, errs.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
srv.close();
process.exit(fail ? 1 : 0);
