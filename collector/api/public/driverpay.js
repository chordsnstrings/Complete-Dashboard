/* FINANCE › DRIVER PAY — what the month has earned every driver so far, where it
   is likely to end, and one driver's sum line by line.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.2 to 5.8; mockups new-driver-pay and
   new-driver-pay-one. The figures are the collector's stored estimate
   (pay_estimate_day), worked out by the same function a pay run uses
   (src/pay/engine.js), so the two can never disagree. Each figure says whether
   it is final, an estimate, or not in yet, in words.

   IT IS NOT A PAYSLIP. Nothing here is owed or promised until a pay run is
   approved; the page says so where the figure stands.

   ONE DRIVER is `#driver-pay/<person>`, and the Pay tab of his own page
   (`#driver/p<person>/pay`): one address of the server, one function, two ways
   in, so the two cannot name two sums. */
import { el, esc, panel, note, tableFrom, statement, glance, pageFoot, countOf, dayStr, fmt } from './ui.js';
import { href } from './data.js';
import { T, OPS } from './terms.js';
import { aed, whoName, cap1, mustRead, spanWords } from './cost_ui.js';
import { askedMonth, begin, byHow, closedPage, dayOf, hisPage, lead, linesOf, monthPick, near, none, payLink, pct, rangeBar, span, stepsTable } from './pay_ui.js';

const STATE = { final: 'Final', estimate: 'Estimate', missing: 'Not in yet', sum: '' };
const lastWord = (m) => String(m).split(' ')[0];
const SHOWS = ['What every driver has earned so far this month, and where the month is likely to end', 'His share, and how far he is from a higher one, in trips', 'One driver\u2019s sum, line by line, each line final, estimated or not in yet', 'What changed since yesterday, and why', 'What is missing, for how many drivers, and whose job that is'];
export const asOf = (d) => `As of ${dayOf(d.worked_at)}, ${d.worked_at.slice(11)}`;

export async function renderDriverPay(root, param = null) {
  if (param) return renderOne(root, param);
  const m = askedMonth(); const at = await begin(root, `/api/pay/drivers${m ? `?month=${m}` : ''}`, 'Driver pay'); if (!at) return;
  const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Driver pay', shows: SHOWS, still: `Until then, ${T.DRIVER_PAY} on the Income Statement comes from <a class="lnk" href="${href('monthly-totals')}">Payroll and Salik totals</a>, one figure a fleet with no names.` }); return; }
  if (d.absent_reason) { lead(vHost, { claim: `Pay for ${d.month_name} is not worked out.`, sub: d.absent_reason }); tilesHost.remove(); monthPick(root, d, 'driver-pay'); root.append(mustRead(`<a class="lnk" href="${href('pay-rules')}">Pay rules</a> · <a class="lnk" href="${href('salary')}">What was typed on Monthly payroll</a>`)); return; }
  const c = d.company; const n = lastWord(d.month_name); const gap = d.people.filter((x) => x.pay == null && x.plan !== 'investor').length;
  /* A driver with too few days to go by is in the month end at what he has so
     far. With one such driver and nobody else the page said "by month end it is
     likely to be AED 12.20", which is no forecast: it says so now. */
  const on = d.people.filter((x) => x.plan === 'company' && x.pay != null); const flat = d.over ? 0 : on.filter((x) => !x.range).length; const ends = c.usual != null && !(flat && flat === on.length);
  lead(vHost, d.over ? { claim: `Driver pay for ${d.month_name} comes to ${near(c.pay)}.`, sub: `For ${countOf(c.known, 'driver')}. ${gap ? `${countOf(gap, 'driver')} ${gap === 1 ? 'is' : 'are'} left out because something is missing. ` : ''}${d.trial || 'It is paid through a pay run.'}` }
    : { claim: c.pay == null ? `Nobody\u2019s pay for ${d.month_name} can be worked out yet.` : `If ${n} ended today, driver pay would be ${near(c.pay)}.`, sub: c.pay == null ? null : `${ends ? `By month end it is likely to be ${span(c.low, c.high)}. ${flat ? `${countOf(flat, 'driver')} ${flat === 1 ? 'is' : 'are'} in it only with what ${flat === 1 ? 'he has' : 'they have'} so far: too few days to go by. ` : ''}` : 'Where the month will end is not known yet: too few days to go by. '}${gap ? `${countOf(gap, 'driver')} ${gap === 1 ? 'is' : 'are'} ${ends ? 'in neither figure' : 'not in it'} because something is missing.` : ''}` });
  glance(tilesHost, [
    { key: 'dp-now', label: d.over ? `${T.DRIVER_PAY}, ${d.month_name}` : `${T.DRIVER_PAY} so far, est.`, value: c.pay == null ? null : near(c.pay), na: c.pay == null ? 'nothing can be worked out yet' : null, sub: `${fmt(c.known)} of ${countOf(c.of, 'driver')}, tips included` },
    d.over ? { key: 'dp-rec', label: 'Recorded as paid', value: c.recorded == null ? null : near(c.recorded), na: c.recorded == null ? 'no pay run is approved and nothing is typed' : null, sub: 'pay runs and Monthly payroll', href: href('pay-run', null, null, { month: d.month }) }
      : { key: 'dp-end', label: 'Likely at month end, est.', value: ends ? near(c.usual) : null, na: ends ? null : 'too few days to go by', sub: ends ? span(c.low, c.high) : null },
    { key: 'dp-near', label: d.over ? 'Ended close to a higher share' : 'Close to a step', value: c.near_step, sub: 'drivers, where a small charge or trip can move the share' },
    { key: 'dp-wait', label: 'Something is missing', value: d.people.filter((x) => x.waits.length).length, sub: d.waits.length ? `drivers. ${gap ? `${fmt(gap)} of them ${gap === 1 ? 'is' : 'are'} not in the figure` : 'All are in the figure'}` : 'nothing is' },
  ]);
  monthPick(root, d, 'driver-pay');
  const p = panel('By pay plan', asOf(d), 'pay-plans'); root.append(p.panel);
  const plans = ['company', 'hotel', 'investor', 'none'].filter((k) => c.plans[k]).map((k) => ({ k, ...c.plans[k] }));
  p.body.append(tableFrom(plans, [
    { label: 'Plan', key: 'label', render: (x) => esc(x.label) }, { label: 'Drivers', key: 'people', num: true, render: (x) => fmt(x.people) },
    { label: d.over ? 'Pay' : 'So far, est.', key: 'pay', num: true, render: (x) => (x.k === 'investor' ? none('not paid by the company') : x.k === 'none' ? none('no plan, so no pay') : x.known ? `${near(x.pay)}${x.known < x.people ? `<div class="dim" data-fx="keep">${fmt(x.known)} of ${fmt(x.people)} drivers</div>` : ''}` : none('missing')) },
    ...(d.over ? [] : [{ label: 'Month end, est.', key: 'usual', num: true, render: (x) => (['investor', 'none'].includes(x.k) || !x.known ? none('\u2014') : x.k === 'company' && !ends ? none('nothing to go by') : esc(span(x.low, x.high))) }]),
  ], { cards: true, cardLead: 'label', foot: { people: fmt(plans.reduce((a, x) => a + x.people, 0)), pay: near(c.pay), usual: ends ? esc(span(c.low, c.high) || '') : '' } }));
  p.body.append(mustRead(`The company plan pays by <a class="lnk" href="${href('pay-rules')}">the steps in Pay rules</a>. Tips are the driver\u2019s and are in the figure. Tolls and advances come off afterwards and are not in it.`, 'depnote'));

  const co = d.people.filter((x) => x.plan === 'company');
  const q = panel('Drivers on the company plan', 'Each opens his own sum.', 'pay-company'); root.append(q.panel);
  if (!co.length) q.body.append(note('No driver is on the company plan.'));
  else q.body.append(mustRead('Base: Net Revenue of his trips, less tips, toll refunds and charging. Share: the part of the whole base he is paid.'), tableFrom(co, [
    /* What to look at stands under his name: as a column it was a dash in 18 rows of 20. */
    { label: 'Driver', key: 'name', render: (x) => `${payLink(x, d.month)}${lookWords(x)}` },
    { label: OPS.TRIPS_COMPLETED, key: 'trips', num: true, render: (x) => fmt(x.trips) },
    { label: d.over ? 'Base' : 'Base so far', key: 'base', num: true, render: (x) => (x.base == null ? none('missing') : near(x.base)) },
    { label: 'Share', key: 'pct', num: true, render: (x) => pct(x.pct) },
    { label: d.over ? 'Pay' : 'Pay so far, est.', key: 'pay', num: true, render: (x) => (x.pay == null ? none(x.waits[0] ? 'missing' : '\u2014') : near(x.pay)) },
    ...(d.over ? [] : [{ label: 'Next step', key: 'next', sortValue: (x) => x.next?.more ?? 9e9, render: (x) => (x.next ? `<div class="pay-why">${near(x.next.more)} more reaches ${pct(x.next.pct)}<div class="dim" data-fx="keep">${x.next.trips ? `${countOf(x.next.trips, 'trip')} like his usual ones. ` : ''}Worth ${near(x.next.worth)} more</div></div>` : x.base == null ? none('\u2014') : esc('At the highest share')) },
      { label: 'Likely at month end', key: 'end', num: true, sortValue: (x) => x.range?.usual.pay ?? -1, render: (x) => (x.range ? esc(span(x.range.low.pay, x.range.high.pay)) : none('nothing to go by')) }]),
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'driver-pay', defaultSort: { key: 'pay', dir: 'desc' }, foot: { trips: fmt(co.reduce((a, x) => a + x.trips, 0)), pay: near(c.plans.company?.pay), ...(d.over ? {} : { end: ends ? esc(span(c.plans.company?.low, c.plans.company?.high) || '') : '' }) } }));

  const ho = d.people.filter((x) => x.plan === 'hotel'); const inv = d.people.filter((x) => x.plan === 'investor');
  if (ho.length) { const h = panel('Drivers on the hotel plan', 'A basic salary, whatever he earned.', 'pay-hotel'); root.append(h.panel);
    h.body.append(tableFrom(ho, [{ label: 'Driver', key: 'name', render: (x) => payLink(x, d.month) }, { label: OPS.TRIPS_COMPLETED, key: 'trips', num: true, render: (x) => fmt(x.trips) }, { label: 'Net Revenue he brought in', key: 'net_revenue', num: true, render: (x) => near(x.net_revenue) },
      { label: 'Basic salary', key: 'salary', num: true, render: (x) => (x.salary == null ? none('not typed yet') : near(x.salary)) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'pay-hotel' }));
    h.body.append(mustRead(`A salary is typed on <a class="lnk" href="${href('pay-rules', 'people')}">Pay rules, Hotel salaries and advances</a>. Until then his pay is missing, never a guess.`, 'depnote')); }
  if (inv.length) { const i = panel('Investors', 'Not paid by the company. He keeps his fares and owes a fixed amount a month.', 'pay-investors'); root.append(i.panel);
    i.body.append(tableFrom(inv, [{ label: 'Driver', key: 'name', render: (x) => hisPage(x.ext_id, x.name) || esc(x.name) }, { label: OPS.TRIPS_COMPLETED, key: 'trips', num: true, render: (x) => fmt(x.trips) }, { label: 'What he owes a month', key: 'fee', num: true, render: (x) => (x.fee == null ? none('not typed yet') : near(x.fee)) }], { cards: true, cardLead: 'name' })); }

  const w = panel('What is missing', gap ? `${countOf(gap, 'driver')} ${gap === 1 ? 'has' : 'have'} no figure because of it. The others are in, with what is known.` : null, 'pay-waits'); root.append(w.panel);
  const cu = c.charging_unmatched; const rows = [...d.waits.map((x) => ({ what: x.text, n: countOf(x.people, 'driver'), whose: x.whose })),
    ...(cu?.sessions ? [{ what: `Charging of ${countOf(cu.wallets, 'wallet')} nobody is matched to: ${fmt(cu.kwh)} kWh${cu.cost == null ? '' : `, ${near(cu.cost)}`}. It comes off nobody\u2019s base`, n: countOf(cu.sessions, 'session'), whose: 'Finance, on Charging' }] : []),
    ...(c.unplaced ? [{ what: `${near(c.unplaced)} of Net Revenue is on trips with no driver on record, so it is in nobody\u2019s base`, n: '', whose: 'Drivers, on Same person' }] : []),
    ...(d.over || c.tolls_known ? [] : [{ what: 'Salik charged to drivers. The statement for this month is not in, so tolls are not taken off anybody yet', n: '', whose: 'Finance, on Salik statement' }])];
  if (rows.length) w.body.append(tableFrom(rows, [{ label: 'What is missing', key: 'what', render: (x) => esc(cap1(x.what)) }, { label: 'How many', key: 'n', render: (x) => esc(x.n || '\u2014') }, { label: 'Whose job', key: 'whose', render: (x) => esc(x.whose) }], { cards: true, cardLead: 'what' })); else w.body.append(note('Nothing is missing.', 'ok'));
  if (d.over) root.append(mustRead(`<a class="lnk" href="${href('pay-run', null, null, { month: d.month })}">Pay run for ${esc(d.month_name)}</a> ${d.trial ? 'works the same figures out, for a trial.' : 'pays these figures once a second person approves them.'}`));
  pageFoot({ basis: 'Not a payslip and not a promise of pay. Pay is final when a pay run is approved. Trips count on the day they were requested.', colophon: [asOf(d), 'worked out after each round of collecting', 'Dubai time'] }, root);
}
/* What needs an eye, in words; the first reason and how many more. */
function lookWords(x) {
  const all = [...x.waits.map((w) => w.text), ...(x.breaches || []).map((b) => b.text)];
  if (x.safety && !x.safety.safe && x.pct != null) all.push(`One more usual charge would bring his share down to ${pct(x.safety.pct_after)}`);
  return all.length ? `<div class="dim pay-why" data-fx="keep">${esc(all[0])}${all.length > 1 ? `. ${cap1(countOf(all.length - 1, 'more thing'))} on his own sum` : ''}</div>` : '';
}

/* ── one driver ─────────────────────────────────────────────────────────── */
/* The Pay tab of a driver's page. The dates above do not reach it: pay is
   worked out for a whole month, and the month is chosen in the tab. */
export async function renderDriverPayTab(root, id, prof) {
  if (prof?.person_id == null) { root.append(mustRead('No pay can be worked out: this account is not placed on a person yet. Pay belongs to a person, whatever accounts he drives on.', 'depnote')); return; }
  /* Its own box: a pay page starts by clearing its host, and this column
     already holds the line about dates with no work in them. */
  const box = el('div', 'stack'); root.append(box);
  await renderOne(box, String(prof.person_id), { tab: `p${prof.person_id}` });
}
async function renderOne(root, param, { tab = null } = {}) {
  const m = askedMonth(); const key = /^p?\d{1,9}$/.test(param) ? `person=${param.replace(/^p/, '')}` : `id=${encodeURIComponent(param)}`;
  const at = await begin(root, `/api/pay/driver?${key}${m ? `&month=${m}` : ''}`, 'His pay'); if (!at) return;
  const { vHost, tilesHost, d } = at;
  if (d.shown === false) {
    /* On the tab, one line with the reason and where the rules are: the whole
       "What is waiting" page once a driver would be 200 copies of it. */
    if (tab) { tilesHost.remove(); lead(vHost, { claim: 'Pay by driver is built and not shown yet.', sub: d.why }); root.append(mustRead(`${esc(d.opens_when || '')} <a class="lnk" href="${href('pay-rules')}">Pay rules, open to everybody</a>`, 'depnote')); return; }
    await closedPage(root, at, d, { title: 'Pay of one driver', shows: SHOWS.slice(1, 4) }); return;
  }
  const title = tab ? undefined : { title: d.name };
  const months = () => (tab ? monthPick(root, d, 'driver', tab, 'pay') : monthPick(root, d, 'driver-pay', String(d.person_id)));
  if (tab) vHost.after(mustRead(`Pay is worked out for a whole month: ${esc(d.month_name)} here, whatever dates are chosen above.`, 'cap'));
  const r = d.result; const n = lastWord(d.month_name);
  if (!r) { lead(vHost, { claim: `No pay is worked out for ${d.name} in ${d.month_name}.`, sub: d.absent_reason }); tilesHost.remove(); months(); return title; }
  const g = r.range; const nx = r.next;
  /* His pay only falls when his charging or his tolls arrive, so until they do
     the figure is a ceiling and says so (second screen check, 2026-12-26: "would
     get AED 3,059.36" stood over two lines that read "Not in yet"). */
  const owing = r.lines.filter((l) => l.state === 'missing' && ['charging', 'tolls'].includes(l.key)).map((l) => l.key);
  const owingWords = owing.length ? `${owing.length > 1 ? 'his charging and his tolls are' : owing[0] === 'tolls' ? 'his tolls are' : 'his charging is'} not in yet` : null;
  lead(vHost, r.not_paid ? { claim: `${d.name} is an investor, so the company pays him nothing.`, sub: 'He keeps his fares and owes a fixed amount a month.' } : r.pay == null ? { claim: `His pay for ${d.month_name} is missing.`, sub: r.waits.map((w) => `${w.text.replace(/[.]$/, '')}.`).join(' ') || null }
    : { claim: d.over ? `${d.name} earned ${owing.length ? 'at most ' : ''}${near(r.pay)} in ${d.month_name}.` : `If ${n} ended today, ${d.name} would get ${owing.length ? 'at most ' : ''}${near(r.pay)}.`,
      sub: [owingWords ? `${cap1(owingWords)}.` : null, d.over ? (d.recorded == null ? d.trial || 'Not paid yet: no pay run holds it.' : `Recorded as paid: ${aed(d.recorded)}.`) : [g ? `By month end it is likely to be ${span(g.low.pay, g.high.pay)}.` : null, nx?.trips ? `${countOf(nx.trips, 'more trip', 'more trips')} ${nx.trips === 1 ? 'reaches' : 'reach'} ${pct(nx.pct)}, worth ${near(nx.worth)} more.` : null].filter(Boolean).join(' ')].filter(Boolean).join(' ') || null });
  /* A driver with no category has no plan, so he has no salary and owes no
     monthly amount either: he used to be shown an investor's tile, "What he
     owes a month: not typed yet". */
  glance(tilesHost, d.plan !== 'company' ? [
    d.plan === 'none' ? { key: 'd1-pay', label: T.DRIVER_PAY, value: null, na: /marked Cancelled/.test(r.waits.map((w) => w.text).join()) ? 'he is marked Cancelled, so no pay plan applies' : 'no category is set, so no pay plan applies' } : { key: 'd1-pay', label: d.plan === 'hotel' ? 'Basic salary' : 'What he owes a month', value: (d.plan === 'hotel' ? r.salary : r.fee) == null ? null : near(d.plan === 'hotel' ? r.salary : r.fee), na: (d.plan === 'hotel' ? r.salary : r.fee) == null ? 'not typed yet' : null, sub: d.plan_label },
    { key: 'd1-net', label: `${T.NET_REVENUE} he brought in`, value: near(r.net_revenue), sub: countOf(r.trips, 'trip') },
  ] : [
    { key: 'd1-base', label: d.over ? 'His base' : 'His base so far', value: r.base == null ? null : near(r.base), na: r.base == null ? r.waits[0]?.text || 'missing' : null, sub: `${countOf(r.trips, 'trip')} on ${countOf(r.days_worked, 'day')}` },
    { key: 'd1-share', label: 'His share of it', value: r.pct == null ? null : pct(r.pct), na: r.pct == null ? 'missing' : null, sub: r.near_step != null ? `${near(Math.abs(r.near_step))} ${r.near_step < 0 ? 'below' : 'above'} a step` : 'of the whole base' },
    d.over ? { key: 'd1-out', label: 'To transfer', value: r.transfer == null ? null : near(r.transfer), na: r.transfer == null ? 'missing' : null, sub: `after tolls, advances and deductions${r.given_back ? `, with ${near(r.given_back)} given back` : ''}` }
      : { key: 'd1-end', label: 'Likely at month end, est.', value: g ? near(g.usual.pay) : null, na: g ? null : 'too few days to go by', sub: g ? span(g.low.pay, g.high.pay) : null },
    d.over ? null : { key: 'd1-next', label: 'To the next step', value: nx ? near(nx.more) : null, na: nx ? null : r.pct == null ? 'missing' : 'he is at the highest share', sub: nx ? `then ${pct(nx.pct)} of all of it` : null },
  ]);
  months();
  const s = panel(d.over ? `How ${d.month_name} adds up` : `How ${n} adds up so far`, asOf(d), 'pay-sum'); root.append(s.panel);
  s.body.append(statement(r.lines.map((l) => ({ label: l.label, value: l.state === 'missing' ? null : aed(l.amount), na: l.state === 'missing' ? `Not in yet. ${l.note || ''}`.trim() : null, kind: l.state === 'sum' ? 'total' : 'line', note: [STATE[l.state], l.note, l.key === 'transfer' && owingWords ? `At most: ${owingWords}` : null].filter(Boolean).join('. ') }))));
  /* Kept whole: a warning cut to "He worked 21 days and no charging is matched
     to him, so…" says that something is wrong and hides what. */
  const warn = (text) => { const w = note(text, 'warn'); w.dataset.fx = 'keep'; s.body.append(w); };
  for (const x of r.waits) warn(`${cap1(x.text)}. Who puts it right: ${x.whose}.`);
  for (const x of r.breaches || []) warn(cap1(x.text));
  if (d.recorded != null && r.pay != null) s.body.append(mustRead(`Recorded as paid: ${esc(aed(d.recorded))}${d.difference ? `, ${esc(aed(Math.abs(d.difference)))} ${d.difference > 0 ? 'more' : 'less'} than this sum` : ', the same as this sum'}. ${d.recorded_by_run ? `Written by a pay run${d.run ? `, approved by ${esc(whoName(d.run.approved_by))}` : ''}.` : 'Typed on Monthly payroll.'}`, 'depnote'));
  if (d.plan === 'company' && r.base != null && !d.over) {
    if (g && d.steps) { const p = panel('Where his base can end', `${countOf(g.work_days, 'working day')} likely in the ${countOf(g.days_left, 'day')} left`, 'pay-range'); root.append(p.panel);
      p.body.append(mustRead(`A usual day of ${g.shared ? 'the other drivers, because he has too few days of his own,' : 'his'} adds ${near(g.per_day)}.`));
      p.body.append(rangeBar({ low: g.low.base, usual: g.usual.base, high: g.high.base, base: r.base }, d.steps));
      p.body.append(tableFrom([{ l: 'Low', w: 'he ends higher 9 times in 10', ...g.low }, { l: 'Usual', w: 'higher as often as lower', ...g.usual }, { l: 'High', w: 'he ends higher 1 time in 10', ...g.high }], [{ label: 'Month end', key: 'l', render: (x) => `${esc(x.l)}<div class="dim" data-fx="keep">${esc(x.w)}</div>` }, { label: 'Base', key: 'base', num: true, render: (x) => near(x.base) }, { label: 'Share', key: 'pct', num: true, render: (x) => pct(x.pct) }, { label: 'Pay, est.', key: 'pay', num: true, render: (x) => near(x.pay) }], { cards: true, cardLead: 'l' }));
      p.body.append(mustRead(`Drawn from his last eight weeks, day of the week by day of the week. ${g.chance.length ? g.chance.map((c) => `He reaches ${pct(c.pct)} about ${c.of_ten === 10 ? 'every time' : `${c.of_ten} ${c.of_ten === 1 ? 'time' : 'times'} in 10`}`).join('; ') + '. ' : ''}<a class="lnk" href="${href('pay-rules')}">How often the range was right</a>`, 'depnote')); }
    const p = panel('The next step', null, 'pay-next'); root.append(p.panel);
    p.body.append(statement([nx ? { label: `To reach ${pct(nx.pct)}`, value: near(nx.more), note: [`His base must reach ${near(nx.at)}`, nx.trips ? `that is ${countOf(nx.trips, 'trip')} like his usual ones, at ${near(r.per_trip)} each after charging` : null].filter(Boolean).join(': ') } : { label: 'Higher step', value: 'none', note: 'He is at the highest share' },
      nx ? { label: 'What reaching it is worth', value: near(nx.worth), note: 'His pay there, less his pay now' } : null,
      r.safety ? { label: 'Above the step he is on', value: near(r.safety.above), note: r.safety.usual_charge ? `One more usual charge takes ${near(r.safety.usual_charge)} off his base${r.safety.safe ? ' and his share stays' : `, and his share would fall to ${pct(r.safety.pct_after)}: ${near(r.safety.drop)} less`}` : 'No charge of his is known' } : null]));
  }
  if (r.changed && (r.pay != null || r.changed.lines.length)) { const c = r.changed; const p = panel('What changed since yesterday', `Against the sum of ${dayStr(c.since)}.`, 'pay-changed'); root.append(p.panel);
    p.body.append(c.lines.length ? statement([...c.lines.map((l) => ({ label: cap1(l.label), value: byHow(l.by), note: `${aed(l.was)} then, ${aed(l.now)} now${l.note ? `. ${l.note}` : ''}` })), { label: 'His pay', value: byHow(c.by), kind: 'total', note: `${aed(c.pay_was)} then, ${aed(c.pay_now)} now${c.step_moved ? `. His share went from ${pct(c.pct_was)} to ${pct(c.pct_now)}` : ''}` }]) : note('Nothing changed.')); }
  if (d.history.length > 1 && !d.over && d.history.some((x) => x.pay != null)) { const p = panel('Day by day', null, 'pay-days'); root.append(p.panel);
    p.body.append(tableFrom([...d.history].reverse(), [{ label: 'Day', key: 'day', render: (x) => esc(dayStr(x.day)) }, { label: 'Base', key: 'base', num: true, render: (x) => (x.base == null ? none('\u2014') : near(x.base)) }, { label: 'Share', key: 'pct', num: true, render: (x) => pct(x.pct) }, { label: 'Pay, est.', key: 'pay', num: true, render: (x) => (x.pay == null ? none('missing') : near(x.pay)) }, { label: 'Month end, est.', key: 'usual', num: true, render: (x) => (x.low == null ? none('\u2014') : esc(span(x.low, x.high))) }], { cards: true, cardLead: 'day', compact: true })); }
  if (d.terms.length || r.absences.length || r.employed) { const p = panel('What is agreed with him, and his leave', null, 'pay-terms'); root.append(p.panel);
    p.body.append(statement([...d.terms.filter((t) => t.state === 'agreed').map((t) => ({ label: t.kind_label, value: aed(t.amount), note: `from ${dayStr(t.from_month)}. ${t.note}` })), ...r.absences.map((a) => ({ label: a.label || 'Away', value: spanWords(a.a, a.b), note: 'The estimate counts no work on these days' })), r.employed ? { label: 'With us', value: countOf(r.employed.days, 'day'), note: `of ${fmt(r.employed.of)} in the month, ${spanWords(r.employed.from, r.employed.to)}` } : null])); }
  if (d.rules && d.plan === 'company') { const p = panel('The rules this uses', null, 'pay-steps'); root.append(p.panel); p.body.append(stepsTable(d.steps), linesOf(d.rules, (l) => ['charging_per_kwh', 'extra_charging', 'tips', 'hotel_jobs', 'tolls_no_refund'].includes(l.key))); }
  root.append(mustRead([d.ext_id && !tab ? hisPage(d.ext_id, 'His own page') : null, `<a class="lnk" href="${href('salik', String(d.person_id), null, { month: d.month })}">His Salik crossings</a>`, `<a class="lnk" href="${href('driver-pay', null, null, { month: d.month })}">Every driver</a>`].filter(Boolean).join(' · ')));
  pageFoot({ basis: 'This is not a payslip and not a promise of pay. His pay is final when a pay run is approved.', colophon: [asOf(d), 'Dubai time'] }, root);
  return title;
}
