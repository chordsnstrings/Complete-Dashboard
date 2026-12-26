/* The reader's words, not the database's: a lint of the RENDERED text.
   ──────────────────────────────────────────────────────────────────────────
   The audit of 2026-12-24 found the same six habits on page after page: a
   column name ("driver_did_not_respond"), a provider's own code ("kcp pg",
   "foc-complimentary"), statistics notation ("r 0.07", "3.5σ"), a machine's
   date ("2026-12-24"), a fleet written "ecosine", and two spellings of one
   language. Each was fixed where it was seen, and nothing stopped the next.
   So the pages are drawn and their text is read: what is visible, the hover
   words, and the titles a chart carries. A fold that is shut is not read: an
   audit row may name a column, and says so on its own label.

   Six pages of Operations today (Airport, Platforms, Every booking, When
   bookings come in, Why bookings changed, Automated findings), on the desktop
   and on the phone. A page added to PAGES is held to the same rules.
   ONLY=<route> narrows a run.

   Taken out to prove it:
   · bookingwords.js's name for `braintree` dropped (payment types print the
     processor's code) fails "#trips";
   · dayMonth ← the raw ISO day in causes.js fails "#causes" on dates;
   · the list's day ← `UTC 2026-12-25` in api/airport_routes.js fails "#airport";
   · `platforms` out of the phone's names (m/screens.js) fails its header. */
import { harness } from './arkiv_pages.mjs';

const H = harness('The reader\u2019s words: no code names, statistics notation or machine dates in the rendered text');
const { check, start, open, done } = H;
await start();
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const PAGES = ['airport', 'platforms', 'platforms/tiers', 'platforms/funnel', 'trips', 'demand', 'causes',
  'analyst', 'analyst/refuted', 'analyst/immaterial', 'analyst/unsupported', 'analyst/rules'];

const MON = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
export const RULES = [
  /* name, what it looks like, and whether the hover words are held to it too:
     a provider's own code is kept on hover, with who files it. */
  ['a column or code name', /\b[a-z]+(?:_[a-z0-9]+)+\b/g],
  ['a file or an address of the API', /\b[\w-]+\.(?:m?js|sql|md|json)\b|\/api\/\w+/g, true],
  ['a provider\u2019s own code', /\b(?:braintree|zaakpay|kcp[ _]pg|foc-complimentary|posted-for-salary|(?:cash|pos)-(?:driver|supervisor)|room-charge|hotel-charge|alipay2)\b/gi],
  ['statistics notation', /\br²?\s*(?:=\s*)?[−-]?[01]\.\d+|\bp\s*[<=>]\s*0|\dσ|\b(?:p-value|least squares|confidence interval|prediction interval|correlation|two-sided|Lorenz|z-score)\b/gi],
  ['a database word', /\b(?:NULL|baseline|segment_n|payload|endpoint|upsert)\b/g, true],
  ['a machine\u2019s or a US date', new RegExp(`\\b20\\d\\d-(?:0\\d|1[0-2])(?:-\\d\\d)?\\b|\\b\\d{1,2}/\\d{1,2}/20\\d\\d\\b|\\b${MON}[a-z]* \\d{1,2}, 20\\d\\d\\b`, 'g'), true],
  ['a fleet in lower case', /\b(?:ecosine|egari)\b/g, true],
  ['British spelling', /\b\w*(?:utilis|organis|recognis|prioritis|summaris|normalis|authoris|categoris)\w*|\b(?:colour|centre|behaviour|favour|neighbour|programme|licence)\w*/gi, true],
];

const read = (page) => page.evaluate(() => {
  const v = document.querySelector('.m-deck') || document.querySelector('#view');
  const seen = [v?.innerText || '', document.querySelector('#pageFoot')?.innerText || ''].join('\n'), parts = [];
  for (const n of (v || document).querySelectorAll('[title], [aria-label]')) if (n.offsetParent || n.closest('svg')) parts.push(n.getAttribute('title') || '', n.getAttribute('aria-label') || '');
  for (const n of (v || document).querySelectorAll('svg title')) parts.push(n.textContent);
  return { seen, hover: parts.join('\n') };
});
for (const r of PAGES.filter((x) => !ONLY || ONLY.includes(x))) {
  for (const phone of [false, true]) {
    if (phone && r.includes('/')) continue;
    const { ctx, page } = await open('arkiv', r, phone ? { width: 390 } : {});
    if (phone) {
      await page.goto(`${H.base}/?ui=phone#${r}`, { waitUntil: 'load' });
      await page.reload({ waitUntil: 'load' });
      await page.waitForTimeout(2500);
    }
    const { seen, hover } = await read(page);
    const bad = RULES.flatMap(([name, re, hoverToo]) => [seen, hoverToo ? hover : ''].flatMap((text) => [...new Set(text.match(re) || [])].slice(0, 6).map((m) => {
      const at = text.indexOf(m); return `${name}: "${text.slice(Math.max(0, at - 30), at + m.length + 20).replace(/\s+/g, ' ')}"`; })));
    /* The phone answers a wide page with its name and a way to the desktop. */
    const drew = seen.length > (phone ? 150 : 400);
    check(`#${r}${phone ? ' on the phone' : ''}: ${drew ? 'every word is the reader\u2019s' : 'drew nothing to read'}`, drew && !bad.length, `\n      ${bad.join('\n      ')}`);
    /* Which days these are, on the first line of the page and not only as
       "This month" (the audit: the control said "Last 30 days" over pages of
       other dates). REVERSION: windowNote ← windowLabel fails the four. */
    if (!phone) {
      const when = await page.evaluate(() => document.querySelector('#view .cband .sechd-note, #view .sechd-note')?.textContent.trim() || '');
      check(`\u2026and its first line says which dates (\u201c${when.slice(0, 60)}\u201d)`, r === 'analyst/rules' || /\d{1,2} \w{3}\b.* (?:\u2013|to) .*\d{1,2} \w{3}|\w{3} \d{4} to \w{3} \d{4}|^Today, \w{3},? \d{1,2} \w{3} \d{4}/.test(when), when);
    }
    if (phone) {
      const name = await page.evaluate(() => [...document.querySelectorAll('h1')].find((h) => h.getClientRects().length)?.textContent.trim() || '');
      check(`…and its header is the page\u2019s name, not the address (\u201c${name.slice(0, 30)}\u201d)`, !!name && !name.startsWith(r), name);
    }
    await ctx.close();
  }
}
await done();
