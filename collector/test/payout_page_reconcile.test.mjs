/* WHAT THE SETTLEMENTS PAGE MAY SAY ABOUT A VARIANCE IT CANNOT MAKE, and the
   page beside it that asks Uber about a day (#payouts/ask).
   ═══════════════════════════════════════════════════════════════════════════
   A Variance column has one tempting wrong answer for a payout that states no
   week, and it is 0: a number that sorts, sums and reads as agreement over a
   comparison nobody made. Production holds 205 such Bolt payouts.

   FOUR THINGS ARE ASSERTED:
     1. a settlement that cannot be checked prints WHY, in one form ("Not
        checkable: …"), and prints no zero;
     2. #payouts/ask states HOW MANY days no Uber statement is held for, and
        that such a day is not a day with no payout;
     3. a day the live ask could not learn anything about prints the reason
        VERBATIM;
     4. "an ask is already running" is a refusal, not a failure, and is toned
        as one.

   REWRITTEN 2026-12-25 with the page (UI audit, payouts 1–13): the register
   leads with one period, the comparison's columns sit on the settlement's own
   row, and the form that asks Uber is a page of its own.

   Run in a real browser against the shipped modules. No server and no
   database: window.fetch is replaced and the fixtures are this file's own.

   TAKEN OUT, AND WATCHED FAIL (2026-12-25): varianceCell printing
   `signedMoney(r.delta || 0)` (two checks of section 1); the reasons loop in
   payout_ask.js run() (section 3); its 409 branch (section 4). */
import express from 'express';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* ── the fixtures ────────────────────────────────────────────────────────
   Field for field the shape api/payout_routes.js serves. The figures are the
   ones measured live on production on 2026-09-17. */

/* Bolt's reason, which is the one that must never become a zero: Bolt files
   175 transfers and states the period of none of them. */
const BOLT_WHY = 'bolt does not state which period a transfer settles, so there is no window '
  + 'to sum our own figure over. Nothing is compared here, and that is not a difference of zero.';

const UBER_WHY = 'sum of driver_payout_day.earnings for uber/ecosine over 2026-09-07 to '
  + '2026-09-13 — 7 of 7 days carrying rows, 1,204 driver-days. This is the same quantity Bank '
  + 'reconciliation calls "bank payout"; it is what the drivers earned, not a transfer.';

/* 2026-08-23 .. 2026-09-16 inclusive is 25 days, and four of them are Mondays
   (24 Aug, 31 Aug, 7 Sep, 14 Sep). 2026-09-14 is the day that carries the
   111,179.66 wire and was the 25th missing day in ecosine's queue — one past
   the nightly budget of 24, which is why it had never been asked for. */
const ECOSINE_UNASKED = [];
for (let t = Date.UTC(2026, 7, 23); t <= Date.UTC(2026, 8, 16); t += 864e5) {
  ECOSINE_UNASKED.push(new Date(t).toISOString().slice(0, 10));
}
const EGARI_UNASKED = ['2026-09-14', '2026-09-15', '2026-09-16'];
const UNASKED_TOTAL = ECOSINE_UNASKED.length + EGARI_UNASKED.length;   // 28

const UNCHECKED_WHY = 'Uber publishes a one-day organisation statement for ecosine and no '
  + 'statement row is stored for these 25 days, so nobody has asked. The nightly walk fills '
  + 'them oldest first, Mondays ahead of the rest, bounded per run.';

const REC = {
  window: ['2026-08-19', '2026-09-17'],
  rows: [
    /* The row the whole panel was built for. */
    { platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-09-14',
      wire: 111179.66, period_start: '2026-09-07', period_end: '2026-09-13',
      calculated: 110962.09, calculated_basis: UBER_WHY,
      delta: 217.57, delta_pct: 0.2,
      opening_balance: 111279.92, balance_delta: -100.26,
      checked_at: null, source: 'uber_payments_org' },
    /* The row that can never be compared. */
    { platform: 'bolt', fleet_id: 'ecosine', paid_on: '2026-09-07',
      wire: 3184.22, period_start: null, period_end: null,
      calculated: null, calculated_basis: BOLT_WHY,
      delta: null, delta_pct: null,
      opening_balance: null, balance_delta: null,
      checked_at: null, source: 'bolt_payouts' },
  ],
  totals: { wire: 114363.88, calculated: 110962.09, delta: 217.57,
    wire_comparable: 111179.66, rows: 2, comparable_rows: 1,
    basis: 'wire totals all 2 transfers in this window. calculated and delta cover only the 1 '
      + 'that names a period AND has driver-day rows stored for it.' },
  unchecked: [
    { platform: 'uber', fleet_id: 'ecosine', days: ECOSINE_UNASKED,
      count: ECOSINE_UNASKED.length, why: UNCHECKED_WHY },
    { platform: 'uber', fleet_id: 'egari', days: EGARI_UNASKED,
      count: EGARI_UNASKED.length,
      why: 'Uber publishes a one-day organisation statement for egari and no statement row is '
        + 'stored for these 3 days, so nobody has asked.' },
  ],
  note: 'Each row is one settlement a platform reports, beside Uber’s payout report for the week '
    + 'that transfer settles. On the one week where both sides are known, Ecosine 7–13 Sep '
    + '2026: ours 110,962.09, wire 111,179.66 paid on Monday 14 Sep, delta +217.57 — 0.20%.',
};

/* The register endpoint: the settlements themselves. */
const REGISTER = {
  payouts: [
    { platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-09-14T00:00:00.000Z', amount: '111179.66', period_start: '2026-09-07T00:00:00.000Z', period_end: '2026-09-13T00:00:00.000Z', source: 'uber_payments_org', collected_at: '2026-09-14T20:00:00.000Z' },
    { platform: 'bolt', fleet_id: 'ecosine', paid_on: '2026-09-07T00:00:00.000Z', amount: '3184.22', period_start: null, period_end: null, source: 'bolt_payouts', collected_at: '2026-09-10T08:00:00.000Z' },
  ],
  coverage: [
    { platform: 'uber', publishes_payouts: true, how: 'one-day organisation statement',
      in_window: [], record_span: [], cadence: 'Monday', absent: null },
  ],
  days: [],
  note: 'Bank reconciliation and this page count different events.',
};

/* A live ask that learned nothing. The limiter refusal is the important one:
   it is a fact about this minute, not about 2026-09-16. */
const LIMITER_WHY = 'Uber’s payment-report limiter is shut — it refuses new reports for '
  + 'several minutes once about three are in flight. This is a fact about right now and not '
  + 'about 2026-09-16; nothing was learned and nothing was stored. Uber said: Payment report '
  + 'generation limit reached';
const REFUSED_WHY = 'the Dubai day 2026-09-17 is not finished (today is 2026-09-17). Uber '
  + 'would answer with a partial statement, and storing a partial as a final one would make '
  + 'the nightly walk skip this day for ever.';

const VERIFY_FAILED = {
  platform: 'uber', fleet: 'ecosine', asked_at: '2026-09-17T09:00:00.000Z',
  days: [{ day: '2026-09-16', asked: true, uber: null, wire: null, settles: null,
    stored_before: { wire: null, had_statement: false },
    calculated: null, delta: null, balance_check: null, stored: false, why: LIMITER_WHY }],
  refused: [{ day: '2026-09-17', why: REFUSED_WHY }],
  note: 'A day that could not be asked carries its reason and no numbers at all.',
};

const ALREADY_WHY = 'a live ask is already running (ecosine: 2026-09-15 since '
  + '2026-09-17T08:58:00.000Z). Uber’s payment-report limiter shuts for minutes once about '
  + 'three reports are in flight, so this process runs one ask at a time. Nothing was asked '
  + 'of Uber. Try again when it finishes.';
const VERIFY_BUSY = {
  status: 409,
  body: {
    platform: 'uber', fleet: 'ecosine', asked_at: '2026-09-17T09:00:00.000Z',
    days: [],
    refused: [{ day: '2026-09-16', why: 'not asked — another live ask was already running.' }],
    error: ALREADY_WHY,
  },
};

const app = express();
app.use(express.static('api/public'));
const server = app.listen(0);
const port = server.address().port;

const browser = await launchChromium();

/* A FRESH PAGE PER SCENARIO, and localStorage cleared inside it.
   api/public/swr.js stores every GET body in localStorage keyed on the URL and
   serves it immediately on the next read — so a second render with a different
   fixture would paint the FIRST fixture's numbers and the assertions would be
   about a page nobody built. */
async function render(fixtures, param = '2026-09') {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
  /* WAIT FOR THE SHELL'S OWN FIRST RENDER BEFORE RENDERING THE PROBE.
     ─────────────────────────────────────────────────────────────────────────
     index.html boots the whole app, and app.js's render() starts with
     data.js newRender(). payouts.js takes currentGen() when it paints, and
     after the live ask's fetch it drops the answer unless alive(gen) — the
     stale-render guard that stops an abandoned page writing into a new one.
     If the shell's first render lands AFTER the probe has painted, it bumps
     the generation, the probe's ask is treated as abandoned, and the panel
     sits on "Asking Uber…" until §3 times out.

     That is what happened from the reskin's STEP 0 on (25734ca): ui.js began
     importing tokens.js, one more module on the shell's path, and the shell's
     render started later than the probe's. Measured: at e98d5f4, 55 passed
     twice; at 25734ca and after, §3 timed out every run. The product was
     never affected, because on a real page the shell IS the render.
     renderNav() runs in the same tick as newRender(), so a link in #nav means
     the shell's render has begun, and every generation the probe takes is
     later than it. */
  await page.waitForFunction(() => document.querySelectorAll('#nav a').length > 0, null, { timeout: 15000 });
  await page.evaluate(async ([fx, sub]) => {
    try { localStorage.clear(); } catch { /* nothing cached, nothing to clear */ }
    const orig = window.fetch.bind(window);
    window.fetch = async (url, opts) => {
      const path = String(url).split('?')[0];
      const hit = fx[path];
      if (!hit) return orig(url, opts);
      window.__sent = window.__sent || [];
      window.__sent.push({ path, method: (opts && opts.method) || 'GET', body: opts && opts.body });
      return new Response(JSON.stringify(hit.body), {
        status: hit.status || 200, headers: { 'content-type': 'application/json' } });
    };
    const host = document.createElement('div');
    host.id = 'probe';
    document.body.append(host);
    const m = await import('/payouts.js');
    window.__mod = m;
    await m.renderPayouts(host, sub);
  }, [fixtures, param]);
  return page;
}

const BASE = {
  '/api/finance/payouts': { body: REGISTER },
  '/api/finance/payouts/reconcile': { body: REC },
};

/* ══ 1. A SETTLEMENT THAT CANNOT BE CHECKED PRINTS ITS REASON, NOT A ZERO ══ */
console.log('a settlement with no stated period is not checkable, with the reason');
{
  const page = await render(BASE);
  const r = await page.evaluate(() => {
    const p = document.querySelector('[data-panel="payout-reconcile"]');
    if (!p) return { missing: true };
    const tx = (x) => x.textContent.replace(/\s+/g, ' ').trim();
    const heads = [...p.querySelectorAll('thead th')].map(tx);
    const at = (h) => heads.indexOf(h);
    return { heads, title: tx(p.querySelector('h3')), text: tx(p),
      rows: [...p.querySelectorAll('tbody tr')].map((tr) => ({ day: tx(tr.children[0]), variance: tx(tr.children[at('Variance')]), cls: tr.children[at('Variance')].className,
        report: tx(tr.children[at('Payout per Uber report, same days')]), period: tx(tr.children[at('Period settled')]) })),
      foot: [...p.querySelectorAll('tfoot tr > *')].map(tx), view: document.querySelector('#probe').innerText };
  });
  check('the period’s settlements are on the page, named for the period', !r.missing && r.title === 'Settlements paid in Sep 2026', r.title);
  check('one name for the report figure, and a Variance column', ['Payout per Uber report, same days', 'Variance'].every((h) => (r.heads || []).includes(h)), (r.heads || []).join(' | '));
  check('“Asked live” and “Against the opening balance” are not columns here', !/Asked live|opening balance/i.test((r.heads || []).join(' ')));
  const bolt = (r.rows || []).find((x) => x.day.startsWith('7 Sep')), uber = (r.rows || []).find((x) => x.day.startsWith('14 Sep'));
  check('the uncheckable row shows no figure at all, and certainly no zero', !!bolt && !/\d/.test(bolt.variance), bolt && bolt.variance);
  check('…it says which absence it is, in the one form', !!bolt && bolt.variance === 'Not checkable: Bolt states no period', bolt && bolt.variance);
  check('…and takes no verdict color', !!bolt && !/v-(good|warn|serious|critical)/.test(bolt.cls), bolt && bolt.cls);
  check('…and one line says what that means, once', (r.text.match(/is not a variance of zero/g) || []).length === 1, r.text);
  check('the checked one prints its sign, two decimals and its share', !!uber && uber.variance === '+AED 217.57 (+0.20%)', uber && uber.variance);
  check('Uber’s payout report prints beside it, to the fils', !!uber && uber.report === 'AED 110,962.09', uber && uber.report);
  check('the foot adds the settlements, and the variance over the checkable ones only', (r.foot || []).includes('AED 114,363.88') && (r.foot || []).some((x) => x === '+AED 217.57 over the 1 checkable'), JSON.stringify(r.foot));
  check('nothing on the page says the bank was read, and the † band says it is not', !/reached the bank|to the bank|wired?\b/i.test(r.view) && /Bank statement\s+Not read/i.test(r.view), (r.view.match(/.{0,60}(reached the bank|to the bank|\bwired?\b).{0,40}/i) || [''])[0]);
  check('no fleet in lower case, no database word', !/\b(ecosine|egari)\b|driver_payout_day|delta|REPORT_TYPE/.test(r.view), (r.view.match(/.{0,40}\b(ecosine|egari|driver_payout_day|delta)\b.{0,40}/) || [''])[0]);
  check('there is no form on the page', await page.evaluate(() => !document.querySelector('#probe button[data-ask], #probe .chips button, #probe form')));
  check('…only the count and the way to it', (r.view.match(/28\s+A day with no statement is not a day with no payout\. Ask Uber about a day/) || []).length === 1
    && await page.evaluate(() => [...document.querySelectorAll('#probe a')].some((a) => /#payouts\/ask$/.test(a.getAttribute('href')))));
  await page.close();

  const fail2 = await render({ ...BASE, '/api/finance/payouts/reconcile': { status: 500, body: { error: 'x' } } });
  const f = await fail2.evaluate(() => document.querySelector('#probe').innerText);
  check('the comparison failed: the settlements still print, and no variance is invented', /AED 111,179\.66/.test(f) && /not loaded/.test(f) && !/Not checkable/.test(f), f.slice(0, 300));
  await fail2.close();
}

/* ══ 2. THE DAYS NOBODY ASKED ABOUT ══════════════════════════════════════ */
console.log('\nthe unchecked band states the count and says what such a day is not');
{
  const page = await render(BASE, 'ask');
  const r = await page.evaluate(() => {
    const p = document.querySelector('[data-panel="payout-unchecked"]');
    if (!p) return { missing: true };
    return {
      text: p.textContent.replace(/\s+/g, ' ').trim(),
      chips: p.querySelectorAll('.chips button').length,
      mondayChips: [...p.querySelectorAll('.chips button')]
        .filter((b) => / · Mon$/.test(b.textContent)).length,
      buttons: [...p.querySelectorAll('.btnrow button')].map((b) => b.textContent.trim()),
      goDisabled: [...p.querySelectorAll('.btnrow button')]
        .filter((b) => /^Ask Uber/.test(b.textContent)).map((b) => b.disabled),
    };
  });

  check('the band is on the page', !r.missing);
  /* REVERSION: remove `countOf(total, 'day')` from the sentence in
     drawUnchecked() and write "some days". This fails — and the band stops
     being a measurement. */
  check('it states how many days in total nobody has asked about',
    (r.text || '').includes(`${UNASKED_TOTAL} days`), (r.text || '').slice(0, 160));
  /* REVERSION: delete the sentence. The band becomes a list of dates with a
     button, and the whole reason this page can be trusted goes with it. */
  check('…and says, in the page’s own words, what such a day is NOT',
    (r.text || '').includes('A day with no statement is not a day with no payout'));
  /* Matched on the CLAIM rather than on one phrasing of it. The sentence around
     it changed when "nobody has asked" was corrected to "we hold no statement —
     either nobody asked, or the ask was refused", and an assertion pinned to
     the old wording fails on a copy fix while the property it cares about is
     still true. The property is: the page says these days are not zeros. */
  check('…and that none of them is shown as a zero',
    /none of them is counted as zero/.test(r.text || ''), (r.text || '').slice(0, 200));
  check('the count is broken down per fleet',
    (r.text || '').includes(`${ECOSINE_UNASKED.length} days`)
    && (r.text || '').includes(`${EGARI_UNASKED.length} days`));
  check('…and both ways a day lands here are named, neither asserted', /never asked for, or Uber refused/.test(r.text || ''));

  /* Every unasked day gets a button — none is dropped by the fold, which only
     hides them. */
  check('there is a button for every unasked day',
    r.chips === UNASKED_TOTAL, `${r.chips} of ${UNASKED_TOTAL}`);
  /* Uber has only ever been seen to wire on a Monday, so a day picked at
     random is a day almost certain to come back with an empty bank column. */
  check('the Mondays are marked, because that is where a wire is',
    r.mondayChips === 5, String(r.mondayChips));
  check('and there is a Monday shortcut',
    (r.buttons || []).some((b) => /^Pick the newest 4 Mondays$/.test(b)), (r.buttons || []).join(' | '));
  check('the ask button starts disabled, because nothing is picked yet',
    (r.goDisabled || []).every((x) => x === true), JSON.stringify(r.goDisabled));

  /* The cap is refused HERE, with the reason, rather than being sent and
     refused by the route. */
  const capped = await page.evaluate(() => {
    const p = document.querySelector('[data-panel="payout-unchecked"]');
    const row = p.querySelector('.btnrow');
    const chips = [...row.parentElement.querySelectorAll('.chips button')];
    chips.slice(0, 6).forEach((b) => b.click());
    return {
      picked: row.parentElement.querySelectorAll('.chips button.on').length,
      said: row.querySelector('.cap').textContent.replace(/\s+/g, ' ').trim(),
      label: [...row.querySelectorAll('button')]
        .filter((b) => /^Ask Uber/.test(b.textContent))[0].textContent.trim(),
    };
  });
  /* REVERSION: drop the `sel.size >= MAX_ASK` branch in askControl(). Six days
     are picked, the route refuses the whole request, and the operator is told
     nothing until after they have waited for it. */
  check('a sixth day cannot be picked', capped.picked === 5, String(capped.picked));
  check('…and the page says why, naming the limiter',
    /5 days is the most for one request/.test(capped.said) && /report limit/.test(capped.said), capped.said.slice(0, 120));
  check('the button counts what is picked',
    capped.label === 'Ask Uber about 5 days', capped.label);

  await page.close();
}

/* ══ 3. A DAY THE ASK COULD NOT LEARN ANYTHING ABOUT ═════════════════════ */
console.log('\na live ask that learned nothing prints the reason, verbatim');
{
  const page = await render({ ...BASE,
    '/api/finance/payouts/verify': { body: VERIFY_FAILED } }, 'ask');

  await page.evaluate(() => {
    const p = document.querySelector('[data-panel="payout-unchecked"]');
    const row = p.querySelector('.btnrow');
    row.parentElement.querySelector('.chips button').click();
    [...row.querySelectorAll('button')].filter((b) => /^Ask Uber/.test(b.textContent))[0].click();
  });
  await page.waitForFunction(() => {
    const p = document.querySelector('[data-panel="payout-verify"]');
    return !!p && !!p.querySelector('table');
  }, null, { timeout: 15000 });

  const r = await page.evaluate(() => {
    const p = document.querySelector('[data-panel="payout-verify"]');
    const heads = [...p.querySelectorAll('thead th')].map((h) => h.textContent.trim());
    const wire = heads.indexOf('Uber payout');
    const tr = p.querySelector('tbody tr');
    return {
      text: p.textContent.replace(/\s+/g, ' ').trim(),
      heads,
      wireCell: tr.children[wire].textContent.replace(/\s+/g, ' ').trim(),
      warnNotes: [...p.querySelectorAll('.note.warn')]
        .map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
      sent: (window.__sent || []).filter((s) => s.method === 'POST'),
    };
  });

  check('the ask was a POST to the verify route',
    r.sent.length === 1 && r.sent[0].path === '/api/finance/payouts/verify',
    JSON.stringify(r.sent));
  check('…carrying the fleet and the picked day',
    JSON.parse(r.sent[0].body).fleet === 'ecosine'
    && JSON.parse(r.sent[0].body).days.length === 1, r.sent[0].body);

  /* REVERSION THAT PROVES THIS: delete the
     `for (const r of rows) { if (r && r.why) … }` loop in run(). The day stays
     in the table as a line of absences and the reason vanishes — the page then
     shows a day that was asked about and found empty, which is not what
     happened. */
  check('the day’s reason is printed word for word',
    (r.text || '').includes(LIMITER_WHY), (r.text || '').slice(0, 200));
  /* REVERSION: delete the loop over body.refused. A day the route declined to
     ask about disappears from the page entirely, and an operator who asked
     about it will believe it was checked. */
  check('a refused day is printed word for word too',
    (r.text || '').includes(REFUSED_WHY));
  check('both reasons are toned as findings, not as numbers',
    r.warnNotes.length >= 2, String(r.warnNotes.length));
  /* REVERSION: render the wire as `money(r.wire || 0)`. The cell reads
     "AED 0" for a day Uber never answered about — a wire that never happened,
     printed as a measurement. */
  check('the day carries no figure, and certainly no zero',
    !/\d/.test(r.wireCell), r.wireCell);
  check('…and says instead that nothing was learned',
    /nothing learned/.test(r.wireCell), r.wireCell);

  await page.close();
}

/* ══ 4. "ALREADY RUNNING" IS A REFUSAL, NOT A FAILURE ════════════════════ */
console.log('\nan ask that is already running is its own message');
{
  const page = await render({ ...BASE, '/api/finance/payouts/verify': VERIFY_BUSY }, 'ask');

  await page.evaluate(() => {
    const p = document.querySelector('[data-panel="payout-unchecked"]');
    const row = p.querySelector('.btnrow');
    row.parentElement.querySelector('.chips button').click();
    [...row.querySelectorAll('button')].filter((b) => /^Ask Uber/.test(b.textContent))[0].click();
  });
  await page.waitForFunction(() => {
    const p = document.querySelector('[data-panel="payout-verify"]');
    return !!p && p.querySelectorAll('.note').length > 0
      && !/Asking Uber about/.test(p.textContent);
  }, null, { timeout: 15000 });

  const r = await page.evaluate(() => {
    const p = document.querySelector('[data-panel="payout-verify"]');
    return {
      text: p.textContent.replace(/\s+/g, ' ').trim(),
      errNotes: p.querySelectorAll('.note.err').length,
      warnNotes: [...p.querySelectorAll('.note.warn')]
        .map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
      goDisabled: [...document.querySelectorAll('[data-panel="payout-unchecked"] .btnrow button')]
        .filter((b) => /^Ask Uber/.test(b.textContent))[0].disabled,
    };
  });

  /* REVERSION THAT PROVES THIS: remove the `res.status === 409` branch in
     run(). The message falls through to the `!res.ok` branch, renders red, and
     tells an operator something is broken when the correct move is to wait a
     minute. */
  check('the refusal is toned as a refusal, not as an error', r.errNotes === 0, String(r.errNotes));
  check('…and says what is happening, in the route’s own words',
    (r.text || '').includes(ALREADY_WHY), (r.text || '').slice(0, 200));
  check('…and the days it did not ask about are still named',
    /not asked — another live ask was already running\./.test(r.text || ''));
  /* A refusal is retryable, so the button comes back. REVERSION: leave
     `ui.go.disabled = true` set on this path — the operator can never try
     again without reloading. */
  check('the ask button is usable again', r.goDisabled === false, String(r.goDisabled));

  await page.close();
}

/* ══ 5. THE WRONG-WEEK CLAIM IS NOT RENDERED ANYWHERE ════════════════════ */
console.log('\nthe retracted 7.1% comparison survives only as a retraction');
{
  /* Asserted against the module's SOURCE with the block comments stripped, so
     the header may — and should — quote the sentence it retracts, while no
     string this page can ever PRINT carries it. A test for the bare substring
     would forbid the retraction from naming what it retracts. */
  const src = await (await fetch(`http://127.0.0.1:${port}/payouts.js`)).text();
  const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ');

  /* REVERSION THAT PROVES THIS: put `+ '7.1% apart, because they count '` back
     into any rendered string on the page. Both of these fail. */
  check('no rendered string on the page says "7.1%"', !/7\.1\s*%/.test(code),
    (code.match(/.{0,60}7\.1\s*%.{0,60}/) || [''])[0]);
  check('…and none quotes the wrong week’s wire as the comparison',
    !/103,?567\.54/.test(code), (code.match(/.{0,60}103,?567\.54.{0,60}/) || [''])[0]);

  /* The retraction itself, and the measurement that replaces it, are in the
     header where the next person to read this file will find them. */
  check('the header states the corrected difference', /217\.57/.test(src));
  check('…and the corrected percentage', /0\.20%/.test(src));
  /* The second retracted claim: "the transfer equals the previous week's
     closing balance to the fils, proven over two consecutive weeks". It holds
     on one of the three Ecosine Mondays now measurable. */
  check('…and retracts the "to the fils" claim with all three Mondays',
    /to the fils/.test(src) && /57,810\.41/.test(src) && /111,179\.66/.test(src));
  /* WHITESPACE-INSENSITIVE, BECAUSE THE SOURCE-LEVEL GUARD WAS DEFEATED BY A
     LINE BREAK.
     ───────────────────────────────────────────────────────────────────────
     This read `!/to the fils/.test(code)` and the page already contains the
     phrase — "…are not expected to match to the fils; the size of the gap is
     the finding" — split across two concatenated literals as `'…match to '` +
     `'the fils; …'`. The copy is honest (it DENIES the equality) but the guard
     was proving less than its name claimed: a re-introduction that happened to
     wrap would have sailed past it. Matched across the join now, and the
     assertion is about ASSERTING the equality rather than mentioning it — so
     a denial is allowed and a claim is not. */
  const flat = code.replace(/'\s*\+\s*'/g, '').replace(/\s+/g, ' ');
  /* SCOPED TO THE CLAIM, NOT TO THE PHRASE. The retracted sentence is "the
     transfer equals the previous week's CLOSING BALANCE to the fils". "To the
     fils" on its own is this product's idiom for exactness and appears in
     honest sentences about other quantities — the audit band says Uber's two
     REPORTS agree to the fils, which is a measured finding and not the claim
     this guard exists to stop. Requiring the word "balance" nearby is what
     makes the difference; without it the guard fails correct copy, and a check
     that flags correct code is one people learn to ignore. */
  const fils = [...flat.matchAll(/.{0,120}to the fils.{0,80}/g)].map((m) => m[0])
    .filter((h) => /balance/i.test(h));
  check('no rendered string asserts the wire equals the balance, however it wraps',
    fils.every((h) => /not expected|does not|never|retract|used to|not reliably/i.test(h)),
    JSON.stringify(fils));

  /* AND THE SAME CHECK OVER WHAT THE PAGE ACTUALLY RENDERED, not over its
     source. The page prints the SERVER's note verbatim (`note(d.note)`), so a
     source-only guard says nothing about the sentence an operator reads — it
     was true of the file and false of the page for as long as any fixture
     served the old wording. */
  const rendered = await render(BASE);
  const shown = await rendered.evaluate(() => document.body.innerText);
  check('and the rendered page says "7.1%" nowhere', !/7\.1\s*%/.test(shown),
    (shown.match(/.{0,80}7\.1\s*%.{0,80}/) || [''])[0]);
  check('and the rendered page does not assert the wire equals the balance',
    [...shown.matchAll(/.{0,120}to the fils.{0,80}/g)]
      .filter((m) => /balance/i.test(m[0]))
      .every((m) => /not expected|does not|never|retract|used to|not reliably/i.test(m[0])),
    (shown.match(/.{0,140}balance.{0,60}to the fils/) || [''])[0]);
}

/* ══ 6. MONTH BY MONTH, UNDER THE WIRES ══════════════════════════════════
   The operator, 2026-10-21: "this should have monthly reconciliation at the
   bottom for a quick overview which will help us understand actual monthly
   income … live till date". The panel must sit BELOW the wire table, mark the
   month in progress as to date, say what was earned since the last settled
   week, flag a month far outside ±1% with the week that carries it, say why a
   transfer was not compared — and drop the columns a selection cannot fill. */
console.log('\nmonth by month, under the wires');
{
  const M = (o) => ({ to_date: false, through: null, transfers: 2, wire: 1000, wire_by_platform: { uber: 1000 },
    compared: null, not_compared: null, earned: null, earned_days: 0, earned_through: null, ...o });
  const REC3 = { ...REC, months: [
    M({ month: '2026-10', to_date: true, through: '2026-10-21', transfers: 3, wire: 578321.21,
      wire_by_platform: { uber: 572962.63, bolt: 5358.58 },
      compared: { rows: 2, wire: 572962.63, calculated: 573487.5, delta: -524.87, delta_pct: -0.09,
        unusual: false, unusual_weeks: [] },
      not_compared: { rows: 1, wire: 5358.58, why: { provider_states_no_period: { rows: 1, wire: 5358.58 } } },
      earned: 562134.79, earned_days: 21, earned_through: '2026-10-21' }),
    M({ month: '2026-02', transfers: 4, wire: 606861.82, wire_by_platform: { uber: 606861.82 },
      compared: { rows: 3, wire: 443754.55, calculated: 223358.43, delta: 220396.12, delta_pct: 49.67,
        unusual: true, unusual_weeks: [{ platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-02-16', delta_pct: 80.35 }] },
      not_compared: { rows: 1, wire: 163093.27, why: { part_week: { rows: 1, wire: 163093.27 } } },
      earned: 389574.55, earned_days: 23, earned_through: '2026-02-28' }),
  ], pending: [{ platform: 'uber', fleet_id: 'ecosine', settled_through: '2026-10-18', earned: 18234.4,
    days: 3, from: '2026-10-19', through: '2026-10-21' }] };
  const page = await render({ ...BASE, '/api/finance/payouts/reconcile': { body: REC3 } });
  const r = await page.evaluate(() => {
    const p = document.querySelector('[data-panel="payout-monthly"]');
    if (!p) return { missing: true };
    const tx = (x) => x.textContent.replace(/\s+/g, ' ').trim();
    return { heads: [...p.querySelectorAll('thead th')].map(tx), rows: [...p.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map(tx)),
      foot: [...p.querySelectorAll('tfoot tr > *')].map(tx), notes: [...p.querySelectorAll('.note')].map(tx), links: [...p.querySelectorAll('tbody a')].map((a) => a.getAttribute('href')) };
  });
  check('the month table holds the money, the checkable count, the report, the variance and the month’s own days',
    ['Month', 'Total received', 'Checkable', 'Payout per Uber report, same days', 'Variance', 'Payout per Uber report, the month’s own days']
      .every((h) => (r.heads || []).includes(h)), JSON.stringify(r.heads));
  check('the month in progress has its date in a footnote, not in the cell', (r.rows || [])[0]?.[0] === 'Oct 2026 *' && r.notes.some((t) => /^\* Oct 2026 is counted to 21 Oct 2026/.test(t)),
    JSON.stringify([(r.rows || [])[0], r.notes]));
  check('…and each month opens its own settlements', (r.links || []).includes('#payouts/2026-02'), JSON.stringify(r.links));
  check('a month far outside the others is marked in its row', (r.rows || [])[1]?.some((c) => /\+49\.67%\) ?check/i.test(c)), JSON.stringify((r.rows || [])[1]));
  check('…and a warning names the week that carries it', (r.notes || []).some((t) => /Feb 2026/.test(t)
    && /Uber · Ecosine paid 16 Feb 2026/.test(t) && /\+80\.35%/.test(t) && /\+49\.67%/.test(t)), JSON.stringify(r.notes));
  check('what is not paid yet, and that it is Uber’s report', (r.notes || []).some((t) => /^Not paid yet: Uber · Ecosine AED 18,234\.40 for 19 Oct 2026 – 21 Oct 2026/.test(t) && /Uber’s payout report/.test(t)), JSON.stringify(r.notes));
  check('why settlements are not checkable is one line, never a zero', (r.notes || []).filter((t) => /not a variance of zero/.test(t)).length === 1
    && r.notes.some((t) => /1 settlement \(AED 163,093\.27\), Uber’s payout report holds only part of the week/.test(t) && /does not say which week/.test(t)), JSON.stringify(r.notes));
  check('the foot adds the months', (r.foot || []).includes('1,185,183.03') && r.foot.includes('5 of 7') && r.foot.some((x) => /^\+219,871\.25/.test(x)), JSON.stringify(r.foot));
  await page.close();

  /* A Bolt-only selection: no Uber money, nothing earned — those columns go. */
  const BOLT = { ...REC, months: [M({ month: '2026-10', to_date: true, through: '2026-10-21', transfers: 1,
    wire: 813.4, wire_by_platform: { bolt: 813.4 },
    not_compared: { rows: 1, wire: 813.4, why: { provider_states_no_period: { rows: 1, wire: 813.4 } } } })],
    pending: [] };
  const pb = await render({ ...BASE, '/api/finance/payouts/reconcile': { body: BOLT } });
  const h = await pb.evaluate(() => [...document.querySelectorAll('[data-panel="payout-monthly"] thead th')]
    .map((x) => x.textContent.trim()));
  check('a Bolt-only selection drops the Uber and report columns rather than printing dashes',
    h.includes('Bolt') && !h.includes('Uber') && !h.includes('Payout per Uber report, the month’s own days'), JSON.stringify(h));
  await pb.close();
}

await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
