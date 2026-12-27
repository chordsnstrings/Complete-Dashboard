/* The six Records and set-up pages at the edges: a read that failed, a provider
   that answered with nothing, a credential nobody has to renew.
   ═══════════════════════════════════════════════════════════════════════════
   Found by the independent review of 2026-12-25, reading each page as somebody
   who had never seen it, over answers the practice data does not hold:

     #coverage printed "0 … every booking is inside the statements' dates" when
       the read behind it had failed, and "Missing trip days in the last 30
       days" over a page asked for this month;
     #providers counted an endpoint that sent nothing as "responding with data",
       called one nobody asked "refused", and used "Not stored" for two counts;
     #sources said the card money reached this hour, which is when the sheet was
       last read and not when a card was last used;
     #settings asked for a new copy of a key it says may stay empty, and put a
       token a job renews every four hours first among those a person must;
     #identity and #same-person left "Nothing to show" and three headings over a
       failed read, and gave one count's sub-line the other verdict's figure;
     and across the six, reasons of more than 15 words, which focus.js cuts to
       one line, so the half that said why was not on the screen.

   Proved by taking each change out (copies/sd, 2026-12-25): the page's own
   check below fails. Made-up people only. */
import { harness, shape, settle } from './arkiv_pages.mjs';
import { answerFor } from '../api/public/answers.js';
import { pairAcross } from '../api/public/merge_statement.js';

const { check, start, open, done } = harness('Records and set-up at the edges');
await start();
const text = (page, sel = '#view') => page.evaluate((s) => document.querySelector(s)?.innerText.replace(/\s+/g, ' ') || '', sel);
const heads = async (page) => (await shape(page)).heads;
/* The practice server always answers; a failed read is made here, in the page. */
const openFailed = async (hash, ...paths) => {
  const o = await open('arkiv', hash);
  await o.page.route((u) => paths.includes(new URL(u).pathname), (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"made-up failure"}' }));
  /* The page keeps its last answers for a reload; this reader has none. */
  await o.page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await o.page.reload({ waitUntil: 'load' });
  await settle(o.page);
  return o;
};
const line = (rule, data) => answerFor(rule, data, { win: 'This month', href: (...a) => `#${a.join('/')}`, now: new Date('2026-12-25T08:00:00Z') });

console.log('\n#coverage');
{
  const { ctx, page } = await openFailed('coverage', '/api/coverage');
  const s = await shape(page), t = await text(page);
  check('what we hold did not load: the figures that rest on it are absent, and say it was not read',
    ['Bookings with no earnings statement', 'Other missing days'].every((k) => /could not be read just now/.test(s.na[k] || '')), JSON.stringify([s.na, s.values]));
  check('…and nothing claims every booking is inside the statements’ dates', !/every booking is inside/.test(t) && !/no booking is older/i.test(t), t.slice(0, 900));
  await ctx.close();
  const b = await openFailed('coverage', '/api/coverage/verified');
  const s2 = await shape(b.page), t2 = await text(b.page);
  check('Uber’s check did not load: its two figures are absent for that reason, not "never checked"',
    ['Uber trips we also hold', 'Extra trips we hold'].every((k) => /could not be read just now/.test(s2.na[k] || '')) && !/no report has been checked|never been checked/i.test(t2), JSON.stringify(s2.na));
  await b.ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'coverage?period=month');
  const s = await shape(page), t = await text(page);
  check('the count for the dates chosen names those dates, not "the last 30 days"', s.labels.includes('Missing trip days in these dates')
    && s.subs['Missing trip days in these dates'] === 'This month' && !/last 30 days/i.test(t), JSON.stringify(s.labels));
  await ctx.close();
}

console.log('\n#providers');
{
  /* One endpoint of each kind the practice answer lacks: one that answers with
     nothing, and one that was never asked. */
  let asked = null;
  const mixed = (q, d) => {
    const surfaces = d.surfaces.map((s) => ({ ...s }));
    const live = surfaces.filter((s) => s.outcome === 'data' && s.endpoint_name && !s.retired);
    Object.assign(live[0], { outcome: 'empty', said: 'Answered, with nothing in it', record_count: 0, fields: [], sent_n: 0, record_n: 0, dropped_n: 0 });
    Object.assign(live[1], { outcome: 'not_asked', said: 'No login is set' });
    asked = { data: live.length - 2, name: live[1].endpoint_name };
    return { ...d, surfaces };
  };
  const { ctx, page } = await open('arkiv', 'providers', { fixtures: { '/api/probe/results': mixed } });
  const s = await shape(page), t = await text(page);
  check('an endpoint that sent nothing is not "responding with data", and is counted beside it', new RegExp(`^${asked.data} of `).test(s.values['Responding with data'] || '')
    && /1 sent nothing/.test(s.subs['Responding with data'] || ''), JSON.stringify([s.values, s.subs, asked]));
  check('one nobody asked is not called refused', s.heads.includes('Refused, not reachable or not asked'), JSON.stringify(s.heads));
  check('…nor counted among what a refused endpoint would send', (() => { const a = s.abs.find((x) => /refused endpoint/i.test(x.label)); return a && !a.why.includes(asked.name) && !a.fig.startsWith(String(+(s.values['Refused or not reachable'] || 0) + 1)); })(), JSON.stringify(s.abs));
  const cols = await page.evaluate(() => [...document.querySelectorAll('#view th')].map((x) => x.innerText.trim()));
  check('"Not stored" is one count: the table’s column is "Not kept"', cols.includes('Not kept') && !cols.includes('Not stored') && s.labels.includes('Fields not stored'), cols.join('|'));
  check('a 404 is an answer: the money table says what it sends is not known', /what it sends is not known: not found \(404\)/.test(t) && !/did not answer: not found/.test(t), (t.match(/.{30}404.{10}/) || [''])[0]);
  await ctx.close();
}

console.log('\n#sources');
{
  const DAY = '2026-12-02';
  const { ctx, page } = await open('arkiv', 'sources', { fixtures: { '/api/coverage': (q, d) => ({ ...d, cards: { to_day: DAY } }),
    '/api/status': (q, d) => [...d, { ...d[0], source: 'network_cards', fleet_id: 'ecosine', status: 'ok', error: null, last_wrote_at: new Date().toISOString(), finished_at: new Date().toISOString(), rows_written: 9000 },
      { ...d[0], source: 'tesla', fleet_id: 'ecosine', status: 'ok', error: null }] } });
  const row = await page.evaluate(() => [...document.querySelectorAll('[data-panel="src-money"] tbody tr')].map((r) => r.innerText.replace(/\s+/g, ' ')).find((x) => /^Card machines/.test(x)) || '');
  check('card money reaches the day of the last payment, not the hour the sheet was read', /2 Dec 2026/.test(row), row);
  const runs = await text(page, '[data-panel="src-runs"]');
  check('Tesla is named as Tesla', /\bTesla\b/.test(runs) && !/\btesla\b/.test(runs), runs.slice(0, 500));
  const axis = await page.evaluate(() => [...document.querySelectorAll('[data-panel="src-why"] svg')].map((v) => [...v.querySelectorAll('text')].map((x) => x.textContent.trim()).filter((x) => /^\d+$/.test(x))));
  check('no axis names one count twice', axis.length > 0 && axis.every((l) => new Set(l).size === l.length), JSON.stringify(axis));
  const ages = await page.evaluate(() => [...document.querySelectorAll('[data-panel="src-age"] .hb .v')].map((x) => x.textContent.trim()));
  check('every age carries its unit', ages.length > 0 && ages.every((x) => /h|day|just now/.test(x)), JSON.stringify(ages));
  await ctx.close();
}

console.log('\n#settings');
{
  const keys = (q, d) => {
    const h = d.find((s) => s.expiry);
    const at = (expired, days) => ({ ...h.expiry, expired, days_left: days });
    return [...d.map((s) => (s.expiry ? { ...s, expiry: at(false, 200) } : s)),
      { ...h, key: 'BOLT_REFRESH_TOKEN', label: 'Fleet-portal refresh token', group: 'Bolt', optional: 'each fleet has one of its own', expiry: at(true, -119) },
      { ...h, key: 'TESLA_ACCESS_TOKEN', label: 'Access token', group: 'Tesla', renews: 'a GitHub job saves a new one every 4 hours', expiry: at(false, 0) }];
  };
  const { ctx, page } = await open('arkiv', 'settings', { fixtures: { '/api/settings': keys } });
  const s = await shape(page), act = await text(page, '[data-panel="set-act"]'), left = await text(page, '[data-panel="set-left"]');
  check('a lapsed key that may stay empty is not an expired credential, and is said to be not needed', s.values['Expired credentials'] === '0' && /1 has lapsed and is not needed/.test(s.subs['Expired credentials']), JSON.stringify([s.values, s.subs]));
  check('a token a job renews is not the one that expires soonest', /^200 days left/.test(s.values['Expires soonest']), JSON.stringify(s.values));
  check('nothing is asked of a person', !/Fleet-portal|Access token/.test(act), act);
  check('…and the chart names both, with their reason', /Lapsed and not needed: Bolt: Fleet-portal refresh token\./.test(left) && /Renewed by a job, not by hand: Tesla: Access token\./.test(left), left);
  check('no days left has its unit', /Tesla: Access token 0 hours left/.test(left), left);
  await ctx.close();
}

console.log('\n#identity and #same-person');
{
  const a = await openFailed('identity', '/api/drivers/identity-links');
  const t = await text(a.page);
  check('a failed read of the merges says so, and never "nothing to show"', /could not be read just now/.test(t) && !/nothing to show/i.test(t), t);
  await a.ctx.close();
  const none = (q, d) => ({ ...d, links: [], rejected: [], reconcile: { ...d.reconcile, merged: 0, in_totals: 0, driver_pages_only: 0, automatic: 0, on_names: 0, by_basis: [] } });
  const b = await open('arkiv', 'identity', { fixtures: { '/api/drivers/identity-links': none } });
  const tb = await text(b.page);
  check('no two records joined: how many were read, not a guess between two reasons', /\d+ accounts were read, and none matches another/.test(tb) && !/or the driver lists have not/.test(tb) && !/nothing to show/i.test(tb), tb.slice(0, 700));
  await b.ctx.close();
  const c = await openFailed('same-person', '/api/same-person');
  const h = await heads(c.page);
  check('the pairs did not load: no heading stands over nothing, and the charging accounts stay', !h.some((x) => /At a glance|Pairs to review|Decisions so far/.test(x)) && h.some((x) => /Charging accounts/.test(x)), JSON.stringify(h));
  await c.ctx.close();
}
{
  /* One pair ruled the same, by somebody named; one ruled different, by nobody. */
  const two = (q, d) => {
    const [x] = d.decided;
    return { ...d, hr_contradictions: null, hr_roster: null, hr_note: null, decided: [
      { ...x, verdict: 'same', decided_by: 'Test Reviewer', canonical: { ...x.canonical, platform: 'uber' }, alias: { ...x.alias, platform: 'hotel' } },
      { ...x, verdict: 'different', decided_by: null, canonical: { ...x.canonical, platform: 'bolt' }, alias: { ...x.alias, platform: 'bolt' } }] };
  };
  const { ctx, page } = await open('arkiv', 'same-person', { fixtures: { '/api/same-person': two } });
  const s = await shape(page), t = await text(page);
  check('each count’s line is about that count', s.subs['Confirmed same driver'] === 'each with its reviewer', JSON.stringify(s.subs));
  check('no HR list: no word that it agrees', !/agrees with every merge/.test(t), JSON.stringify(s.subs));
  check('two Bolt accounts ruled two drivers are not called one driver', /Two Bolt accounts/.test(t) && !/Two Bolt accounts, one driver/.test(t), (t.match(/Two Bolt.{20}/) || [''])[0]);
  check('…and are, on the page of the merged pairs', pairAcross('bolt', 'bolt') === 'Two Bolt accounts, one driver' && pairAcross('bolt', 'bolt', false) === 'Two Bolt accounts');
  await ctx.close();
}

console.log('\nthe line at the top');
{
  const cred = (o) => ({ key: 'X', label: 'Key', group: 'Bolt', set: true, ...o });
  const spare = line('settings', { defs: [cred({ optional: 'not needed', expiry: { expired: true, days_left: -9 } }), cred({ renews: 'by a job', expiry: { expired: false, days_left: 0.1 } })] });
  check('#settings: neither the spare key nor the one a job renews is work', /^No credential in use has expired/.test(spare.text || '') && !/within a week/.test(spare.text) && !/Renew/.test(JSON.stringify(spare.acts)), JSON.stringify(spare));
}

for (const r of ['sources', 'settings', 'coverage', 'providers', 'identity', 'same-person']) {
  const { ctx, page } = await open('arkiv', r);
  const long = await page.evaluate(() => {
    const words = (x) => x.trim().split(/\s+/).length;
    return [...document.querySelectorAll('#view .absband .absb-cell')].filter((c) => c.querySelectorAll('.absb-why').length === 1)
      .map((c) => c.querySelector('.absb-why').textContent).filter((x) => words(x) > 15);
  });
  check(`#${r}: every reason fits in 15 words`, long.length === 0, long.join(' || '));
  await ctx.close();
}
await done();
