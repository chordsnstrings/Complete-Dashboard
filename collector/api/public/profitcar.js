/* PROFIT PER CAR — what each car made, and why it adds up to the company's.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; mockup new-profit-car, 2026-12-25;
   api/car_statement.js. A car's profit is its Net Revenue less what it cost, and
   the page only says one where every line of that car is there. A car with a
   cost missing shows "not yet" and says which, because a profit with the
   insurance left out is a wrong profit, not a high one.

   EVERY COLUMN ENDS AT THE COMPANY'S OWN FIGURE. What the books cannot place on
   a car has a line of its own at the bottom, "Not placed on any car", with the
   reasons, so the cars and that line always come to the total. A reader never
   has to wonder where the rest went. */
import { bound } from './finlines.js';
import { el, esc, panel, note, loading, tableFrom, foldRows, countOf, verdict, glance, glanceBand, pageFoot, entity, absenceBand, statement, fmt } from './ui.js';
import { href, q, windowLabel } from './data.js';
import { aed, cap1, plainDays, mustRead, monthName } from './cost_ui.js';
import { lineOf } from './car_ui.js';
import { T } from './terms.js';

const OWN = ['lease', 'depreciation', 'insurance', 'registration', 'garage', 'other', 'card_fees'];
const short = (v) => (v == null ? null : aed(Math.round(v)).replace(/\.00$/, ''));
const cell = (l) => (!l || l.value == null ? `<span class="ent-off" title="${esc(plainDays(l?.absent_reason || 'not known'))}">\u2014</span>` : `${esc(short(l.value))}${l.state === 'incomplete' ? '<span class="dim" title="not whole yet"> *</span>' : ''}`);
/* The costs after Car Gross Profit, as one column: the sum of what is known,
   and what is not. */
function ownCosts(c) {
  const ls = OWN.map((k) => lineOf(c, k)).filter(Boolean); const have = ls.filter((l) => l.value != null); const gone = ls.filter((l) => l.value == null || l.state === 'incomplete');
  /* Nought beside a gap is not a sum: a leased car loses no value for us, and
     "AED 0" would say it costs nothing while its insurance is unknown. */
  if (gone.length && have.every((l) => !l.value)) return { value: null, gone };
  return { value: have.length ? have.reduce((a, l) => a + Math.round(l.value * 100), 0) / 100 : null, gone };
}

export async function renderProfitCar(root) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  let d; try { d = await q('/api/cars/profit'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The statements could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return;
  const when = d.whole_months && d.months?.length === 1 ? monthName(d.months[0].month) : windowLabel();
  const col = (k) => d.columns.find((x) => x.key === k) || null; const profit = (c) => lineOf(c, 'profit');
  const cars = d.cars; const whole = cars.filter((c) => profit(c)?.value != null); const lost = whole.filter((c) => profit(c).value < 0); const P = col('profit'); const N = col('net');
  const made = Math.round(whole.reduce((a, c) => a + Math.round(profit(c).value * 100), 0)) / 100;
  /* The day Uber has not filed is in the cars' Net Revenue too. Kept on the page:
     the layout folds a plain sub away behind "1 note", and nobody read it there. */
  const guess = d.income?.gross_profit?.estimate_reason;
  const said = verdict(vHost, { sub: cars.length && guess ? `The cars\u2019 Net Revenue is ${guess}.` : null, claim: !cars.length ? `${when}: no car of ours worked or cost anything.` : whole.length === cars.length ? `${when}: the cars made ${aed(made)} before office costs. ${lost.length ? `${countOf(lost.length, 'car')} of ${fmt(cars.length)} cost more than ${lost.length === 1 ? 'it' : 'they'} brought in.` : 'Every car brought in more than it cost.'}`
    : whole.length ? `${when}: ${countOf(whole.length, 'car')} of ${fmt(cars.length)} ${whole.length === 1 ? 'has' : 'have'} every cost recorded, and together they made ${aed(made)}. The others have a cost missing, so they show no profit.` : `${when}: no car shows a profit yet, because each one still has a cost missing.` });
  if (guess) said.querySelector('.vdct-sub')?.setAttribute('data-fx', 'keep');
  tilesHost.innerHTML = '';
  const G = cars.map((c) => lineOf(c, 'gross_profit')).filter((l) => l?.value != null);
  glance(tilesHost, [
    { key: 'pc-net', label: 'Net Revenue of the cars', ...(N?.cars == null ? { na: 'no platform reported money' } : { value: aed(N.cars) }), sub: N?.not_placed ? `and ${aed(N.not_placed)} on no car` : 'all of the company\u2019s', hero: true },
    { key: 'pc-whole', label: 'Cars with every cost', value: fmt(whole.length), sub: `of ${countOf(cars.length, 'car')}` },
    { key: 'pc-lost', label: 'Cost more than they made', ...(whole.length ? { value: fmt(lost.length), sub: `of the ${fmt(whole.length)} that can be judged` } : { na: 'no car has every cost recorded' }) },
    { key: 'pc-gp', label: `Cars with a ${T.CAR_GROSS_PROFIT}`, value: fmt(G.length), sub: 'Net Revenue less charging, Salik and driver pay' }]);
  if (!cars.length) return;

  const A = panel('Every car', 'What it brought in, what it cost, and what was left', 'pc-cars'); root.append(A.panel);
  const rows = cars.map((c) => ({ c, plate: c.plate, own: ownCosts(c), ...Object.fromEntries(['net', 'charging', 'salik_paid', 'driver_pay', 'gross_profit', 'profit'].map((k) => [k, lineOf(c, k)?.value ?? null])) }))
    .sort((a, b) => (a.profit == null) - (b.profit == null) || (a.profit ?? 0) - (b.profit ?? 0) || (b.net ?? -1e9) - (a.net ?? -1e9));
  const gapOf = (r) => { const l = profit(r.c); return l?.value != null ? '' : cap1(plainDays(l?.absent_reason || '')); };
  const LABEL = { ...Object.fromEntries(d.columns.map((x) => [x.key, x.label])), gross_profit: T.CAR_GROSS_PROFIT, profit: T.CAR_PROFIT };
  const num = (k) => ({ label: LABEL[k] || k, key: k, num: true, render: (r) => cell(lineOf(r.c, k)) });
  const t = tableFrom(rows, [
    { label: 'Car', key: 'plate', render: (r) => `${entity('vehicle', r.plate, r.plate)}<div class="dim" data-fx="keep">${esc([r.c.name, r.c.held_name].filter(Boolean).join(', '))}</div>` },
    num('net'), num('charging'), num('salik_paid'), num('driver_pay'), num('gross_profit'),
    { label: 'Own costs', key: 'own', num: true, sortValue: (r) => r.own.value, render: (r) => (r.own.value == null ? '<span class="ent-off">\u2014</span>' : `${esc(short(r.own.value))}${r.own.gone.length ? '<span class="dim" title="not whole yet"> *</span>' : ''}`) },
    { label: LABEL.profit, key: 'profit', num: true, render: (r) => (r.profit == null ? `<span class="ent-off">not yet</span>` : `<b${r.profit < 0 ? ' style="color:var(--sem-neg)"' : ''}>${esc(short(r.profit))}</b>`) },
    { label: 'What is missing', key: 'gap', sortValue: (r) => gapOf(r), render: (r) => (gapOf(r) ? `<span class="dim" data-fx="keep">${esc(gapOf(r))}</span>` : 'nothing') },
  ], { cards: true, cardLead: 'plate', sortable: true, sortId: 'profit-car' });
  foldRows(A.body, t, { shown: 15, total: rows.length, noun: 'car', key: 'profit-car' });
  A.body.append(mustRead('* a part of this is not recorded yet. A dash is a figure nobody can work out yet: the last column names it, and the car\u2019s own page says why. A cost is below zero.', 'cap'));

  /* ── the cars and the rest come to the company ──────────────────────── */
  const B = panel('The cars add up to the company', 'Each line: the cars, what is on no car, and the company\u2019s own figure', 'pc-adds'); root.append(B.panel);
  B.body.append(tableFrom(d.columns.filter((x) => !['gross_profit', 'profit'].includes(x.key)), [
    { label: 'Line', key: 'label' }, { label: 'On the cars', key: 'cars', num: true, render: (x) => (x.cars == null ? '\u2014' : esc(aed(x.cars))) },
    ...(d.columns.some((x) => x.other_plates) ? [{ label: 'On plates that are not ours', key: 'other_plates', num: true, render: (x) => (x.other_plates ? esc(aed(x.other_plates)) : '\u2014') }] : []),
    { label: 'Not placed on any car', key: 'not_placed', num: true, render: (x) => (x.not_placed == null ? '\u2014' : esc(aed(x.not_placed))) },
    { label: 'The company', key: 'company', num: true, render: (x) => (x.company == null ? '\u2014' : `<b>${esc(aed(x.company))}</b>`) },
    { label: 'Why some is on no car', key: 'why', render: (x) => esc(plainDays(x.absent_reason ? cap1(x.absent_reason) : (x.why || []).map((w) => `${aed(w.aed)}: ${w.why}`).join('; ') || 'All of it is on a car')) },
  ], { cards: true, cardLead: 'label' }));
  B.body.append(mustRead(`The company\u2019s column is the <a class="lnk" href="${href('income')}">Income Statement</a>\u2019s own line for the same dates, every platform.${d.fleet ? ' It is for the chosen fleet.' : ''}`, 'cap'));

  /* ── how it joins the Income Statement ──────────────────────────────── */
  const I = d.income || {}; const C = panel('How the cars become the company\u2019s profit', null, 'pc-join'); root.append(C.panel);
  const NAME = { charging: T.CHARGING_COST, driver_pay: T.DRIVER_PAY, salik_paid: T.SALIK_PAID, vehicle: T.CAR_COSTS, employment: T.EMPLOYMENT_COSTS, fees: T.FEE_COSTS, office: T.OFFICE_COSTS, car_sales: T.CAR_SALES };
  const line = (label, v, why, kind = 'line') => ({ label, kind, ...(v == null ? { na: cap1(plainDays(why || 'not known yet')) } : { value: aed(v), note: '' }) });
  const some = (l) => ({ ...line(NAME[l.key] || l.key, l.value, l.absent_reason || l.state_text), ...(l.value != null && l.state === 'incomplete' ? { note: cap1(plainDays(l.state_text || 'not whole yet')) } : {}) });
  const ended = (label, p, kind) => ({ ...line(label, p?.value, p?.absent_reason, kind), ...(p?.value != null ? { value: `${bound(p)}${aed(p.value)}` } : {}), ...(p?.estimate ? { note: cap1(plainDays(p.estimate_reason)) } : {}) });
  C.body.append(statement([
    line(T.NET_REVENUE, I.net_revenue, 'not measured for these dates'),
    ...(I.investor_fees?.value ? [line(T.INVESTOR_FEES, I.investor_fees.value)] : []), ...(I.recovered?.value ? [line(T.RECOVERED_TRIPS, I.recovered.value)] : []),
    ...(I.lines || []).filter((l) => !l.after).map(some), ended(T.GROSS_PROFIT, I.gross_profit, 'sub'),
    ...(I.lines || []).filter((l) => l.after).map(some), ended(T.OPERATING_PROFIT, I.operating_profit, 'total')]));
  C.body.append(mustRead(`These are the <a class="lnk" href="${href('income')}">Income Statement</a>\u2019s own figures. The cars carry the first part of them; the drivers\u2019 papers and the office belong to no car.`, 'cap'));

  /* ── what stands out ────────────────────────────────────────────────── */
  const out = standsOut(rows, d); if (out.length) { const S = panel('What stands out', null, 'pc-out'); root.append(S.panel); const ul = el('ul', 'c-checks'); ul.innerHTML = out.map((x) => `<li class="look" data-fx="keep">${x}</li>`).join(''); S.body.append(ul); }
  const gaps = new Map(); for (const c of cars) for (const l of c.lines) if (!['gross_profit', 'profit', 'net'].includes(l.key) && (l.value == null || l.state === 'incomplete')) { const g = gaps.get(l.label) || { n: 0, why: new Map() }; const w = l.absent_reason || l.state_text || 'a part of it is not recorded'; g.n += 1; g.why.set(w, (g.why.get(w) || 0) + 1); gaps.set(l.label, g); }
  /* The reason that holds for most of them, with its own count when another
     reason holds for the rest: one car's reason was printed under all five. */
  const mostly = (g) => { const [w, n] = [...g.why].sort((a, b) => b[1] - a[1])[0]; return n === g.n ? cap1(plainDays(w)) : `${countOf(n, 'car')}: ${plainDays(w)}`; };
  absenceBand(root, [...gaps].sort((a, b) => b[1].n - a[1].n).slice(0, 6).map(([label, g], i) => ({ label, fig: countOf(g.n, 'car'), why: mostly(g), hl: i === 0 })), { name: '\u2020 What is still missing', note: 'By the line it belongs to' });
  pageFoot({ basis: 'Every platform, whatever is chosen above. A month\u2019s bill is spread over the days it covers. A car that joined or left part-way carries only its own days.' }, root);
}
function standsOut(rows, d) {
  const l = []; const link = (r) => entity('vehicle', r.plate, r.plate); const by = (f, n = 1) => rows.filter((r) => f(r) != null).sort((a, b) => f(a) - f(b)).slice(0, n);
  const [low] = by((r) => (r.profit != null && r.profit < 0 ? r.profit : null)); if (low) l.push(`${link(low)} lost the most: ${esc(aed(low.profit))}.`);
  const idle = rows.filter((r) => !r.c.trips && !r.c.bookings); if (idle.length) l.push(`${countOf(idle.length, 'car')} took no booking in these dates and still ${idle.length === 1 ? 'costs' : 'cost'} what ${idle.length === 1 ? 'it' : 'they'} cost every day: ${idle.slice(0, 5).map(link).join(', ')}${idle.length > 5 ? ` and ${fmt(idle.length - 5)} more` : ''}.`);
  const [g] = by((r) => lineOf(r.c, 'garage')?.value ?? null); if (g && lineOf(g.c, 'garage').value < 0) l.push(`${link(g)} had the highest garage cost: ${esc(aed(lineOf(g.c, 'garage').value))}.`);
  const inv = rows.filter((r) => r.c.kept_by_investors); if (inv.length) l.push(`${countOf(inv.length, 'car')} drove for an investor, who keeps what the platforms paid out. Only what we keep counts here.`);
  return l;
}
