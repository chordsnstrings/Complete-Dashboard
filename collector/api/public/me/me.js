/* THE DRIVERS' OWN PAGE (docs/MASTER-PLAN.md Stage 6).
   ─────────────────────────────────────────────────────────────────────────
   One man, on his own phone: what he has earned, how it is worked out, what is
   still possible, and "This is wrong" beside every line. It asks /api/me/* only,
   and never says who it is: the server takes that from the session.

   It works nothing out. Every figure here is one the server sent, and that is
   the figure of the staff page for the same man (test/driver_page.test.mjs). So
   there is no adding up in this file, and a figure that is not known is said in
   words, never as a zero.

   Every word comes from /driver_words.js. Figures and dates are the same in
   every language and stand left to right (`ltr()`). */
import { LANGS, WORDS, sentence } from '/driver_words.js';

const $ = (s, el = document) => el.querySelector(s);
const page = $('#page');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ltr = (s) => `<bdi dir="ltr">${esc(s)}</bdi>`;
/* A text somebody typed goes in the direction it was typed in. */
const typed = (s) => `<bdi>${esc(s)}</bdi>`;

/* ── words, figures and dates ─────────────────────────────────────────── */
const st = { start: null, lang: 'en', english: new Set(), number: '', month: null, line: null, told: null };
const T = (key, vars) => sentence(st.lang, key, vars, st.english);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const plain = (n, d = 2) => Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const aed = (n) => ltr(`${n < 0 ? '\u2212' : ''}AED ${plain(n)}`);
/* A kind of ledger line added after this file: said as "Other", not a blank page. */
const kindOf = (k) => T(WORDS.en[`k_${k}`] ? `k_${k}` : 'k_other');
const signed = (n) => ltr(`${n < 0 ? '\u2212' : ''}${plain(n)}`);
const pct = (n) => ltr(`${Number(n)}%`);
const num = (n) => ltr(Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }));
const day = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return ltr(`${d} ${MONTHS[m - 1]} ${y}`); };
const monthText = (iso) => { const [y, m] = iso.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const monthName = (iso) => ltr(monthText(iso));

/* What the browser may keep: which language he reads. Nothing about him. */
const keep = { get: () => { try { return localStorage.getItem('fm_driver_lang'); } catch { return null; } }, set: (v) => { try { localStorage.setItem('fm_driver_lang', v); } catch { /* a private window */ } } };
function setLang(code) {
  const offered = st.start?.languages || []; const on = offered.find((l) => l.code === code) || offered[0] || { code: 'en', dir: 'ltr', in_english: [] };
  st.lang = LANGS.some((l) => l.code === on.code) ? on.code : 'en'; st.english = new Set(on.in_english);
  document.documentElement.lang = st.lang; document.documentElement.dir = on.dir; document.title = T('title');
}

/* ── the server ───────────────────────────────────────────────────────── */
class Said extends Error { constructor(code) { super(code); this.code = code; } }
async function ask(path, opts) {
  let r; try { r = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...opts }); } catch { throw new Said('net'); }
  const b = await r.json().catch(() => null);
  if (!r.ok) throw new Said(b?.error || 'net');
  return b;
}
const get = (path) => ask(path);
const send = (path, body, key) => ask(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fm-driver': '1', ...(key ? { 'x-request-key': key } : {}) }, body: JSON.stringify(body) });
const WENT_WRONG = { leave_kind: 'e_leave_kind', leave_days: 'e_leave_days', leave_past: 'e_leave_past', leave_order: 'e_leave_order', leave_far: 'e_leave_far', leave_note: 'e_leave_note', leave_say: 'e_leave_say', leave_have: 'e_leave_have', leave_twice: 'e_leave_twice', leave_many: 'e_leave_many', leave_answered: 'e_leave_answered',
  number: 'e_number', code: 'e_code', wrong: 'e_wrong', later: 'e_later', closed: 'e_closed', signed_out: 'e_signed_out', no_line: 'e_no_line', already: 'e_already', too_many: 'e_too_many', reason: 'e_reason', note: 'e_note' };
const why = (e) => T(WENT_WRONG[e?.code] || 'e_net');
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));

/* ── pieces ───────────────────────────────────────────────────────────── */
const askBtn = (about, l, name, month) => (!l ? '' : l.asked ? `<span class="ask"><span class="tag wait">${T('checking')}</span></span>`
  : `<button type="button" class="link ask" data-wrong="${esc(JSON.stringify({ about, ref: l.ref, month: month || null }))}" data-name="${esc(name)}" aria-label="${esc(`${T('wrong')}: ${name}`)}">${T('wrong')}</button>`);
const strip = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent; };
/* One line: its name, its figure, one line of plain words, and "This is wrong". */
const row = (about, l, { name, amt, sub = '', cls = '', month }) => `<li class="row ${cls}"><span>${name}</span><span class="amt">${amt}</span>${sub ? `<span class="sub">${sub}</span>` : ''}${askBtn(about, l, strip(name), month)}</li>`;
const rows = (list) => `<ul class="rows">${list.join('')}</ul>`;
const missing = (about, d) => (d.list ? `<div>${d.list.asked ? `<span class="tag wait">${T('checking')}</span>` : `<button type="button" class="btn" data-wrong="${esc(JSON.stringify({ about, ref: d.list.ref, month: d.month || null }))}" data-name="${esc(T('wrong_list'))}">${T('wrong_list')}</button>`}</div>` : '');
const head = (key, back = '#/') => `<div class="top"><a class="link" href="${back}">${T('back')}</a></div><h1 tabindex="-1">${T(key)}</h1>`;
const months = (d) => (d.months?.length > 1 ? `<label for="month">${T('month')}</label><select id="month">${d.months.map((m) => `<option value="${m}" ${m === d.month ? 'selected' : ''}>${monthText(m)}</option>`).join('')}</select>` : '');
const langs = () => ((st.start?.languages || []).length > 1 ? `<div class="langs" role="group" aria-label="${T('language')}">${st.start.languages.map((l) => `<button type="button" class="btn ${l.code === st.lang ? 'main' : ''}" data-lang="${l.code}" lang="${l.code}" aria-pressed="${l.code === st.lang}">${esc(l.name)}</button>`).join('')}</div>` : '');
const practice = () => (st.start?.practice ? `<p class="practice">${T('practice')}</p>` : '');
const waits = (list) => (list.length ? `<h2>${T('waits')}</h2><ul class="waits">${list.map((w) => `<li>${T(`w_${w}`)}</li>`).join('')}</ul>` : '');
const [Q, SPAN] = [() => (st.month ? `?month=${st.month}` : ''), (d) => ({ from: day(d.month), to: day(d.upto) })];
const isNow = (d) => d.month === `${d.today.slice(0, 7)}-01`;
/* Nothing worked out is not an estimate, and does not say that it is one. */
const worked = (p) => p.pay != null || (p.lines || []).some((l) => l.amount != null);
const upTo = (p) => (worked(p) ? `<p class="soft">${T('up_to', { date: day(p.day) })} <span class="tag">${T('estimate')}</span></p>` : '');
const estimate = (p) => (p.worked_at && worked(p) ? `<p class="soft" data-estimate>${T('est_note', { date: day(p.worked_at), time: ltr(p.worked_at.slice(11, 16)) })}</p>` : '');

/* ── signing in ───────────────────────────────────────────────────────── */
function signIn(message = '') {
  page.innerHTML = `${practice()}<div class="top"><h1 tabindex="-1">${T('signin')}</h1></div>${langs()}
    ${message ? `<p class="err" role="alert">${message}</p>` : ''}<p>${T('signin_lead')}</p>
    <form id="f" novalidate><label for="number">${T('number')}</label><input id="number" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" value="${esc(st.number)}" placeholder="05">
    <p class="err" id="e" role="alert"></p><button class="btn main">${T('send_code')}</button></form><p class="soft">${T('no_code')}</p>`;
  const f = $('#f'); let busy = false;
  f.onsubmit = async (ev) => { ev.preventDefault(); if (busy) return; busy = true; const b = $('button', f); b.disabled = true; $('#e').textContent = '';
    st.number = $('#number').value.trim();
    try { await send('/api/me/code', { number: st.number }); code(); } catch (e) { $('#e').textContent = why(e); b.disabled = false; $('#number').focus(); }
    busy = false; };
  $('#number').focus({ preventScroll: true });
}
function code() {
  page.innerHTML = `${practice()}<div class="top"><button type="button" class="link" id="other">${T('other_number')}</button></div><h1 tabindex="-1">${T('signin')}</h1><p>${T('code_sent')}</p>
    <form id="f" novalidate><label for="code">${T('code')}</label><input id="code" class="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr">
    <p class="err" id="e" role="alert"></p><button class="btn main">${T('signin')}</button></form><p class="soft">${T('keep_code')}</p><p class="soft">${T('no_code')}</p>`;
  $('#other').onclick = () => signIn(); let busy = false;
  $('#f').onsubmit = async (ev) => { ev.preventDefault(); if (busy) return; busy = true; const b = $('#f button'); b.disabled = true; $('#e').textContent = '';
    try { await send('/api/me/sign-in', { number: st.number, code: $('#code').value.trim() }); st.number = ''; toStart(); await begin(); return; }
    catch (e) { $('#e').textContent = why(e); b.disabled = false; $('#code').select(); }
    busy = false; };
  $('#code').focus({ preventScroll: true });
}

/* ── my pay ───────────────────────────────────────────────────────────── */
const line = (p, key) => p.lines.find((l) => l.key === key) || p.also?.find((l) => l.key === key);
const MENU = [['trips', 'trips'], ['charging', 'charging'], ['tolls', 'tolls'], ['account', 'account'], ['fines', 'fines'], ['payslips', 'payslips'], ['papers', 'papers'], ['leave', 'leave'], ['questions', 'questions']];
const menu = () => `<ul class="menu">${MENU.map(([to, key]) => `<li><a href="#/${to}">${T(key)}${to === 'questions' && st.start.answers_new ? `<span class="tag wait">${T('q_new', { n: num(st.start.answers_new) })}</span>` : ''}</a></li>`).join('')}</ul>
  <button type="button" class="btn" id="out">${T('sign_out')}</button>`;
/* Until the Salik statement is in, his tolls are not in the figure, and a figure
   he may plan by has to say what is still missing from it. */
const tollsOut = (p) => p.tolls?.known === false && p.lines.some((l) => l.key === 'tolls');
const TOLLS_OUT = ['no_tolls', 'no_refunds'];
const tollsWhy = (p) => T(p.tolls?.waits_for === 'refunds' ? 'w_no_refunds' : 'w_no_tolls');
const afterNote = (p) => `${T(p.plan === 'hotel' ? 'after_note_hotel' : 'after_note')}${tollsOut(p) && !p.waits.some((w) => TOLLS_OUT.includes(w)) ? ` ${tollsWhy(p)}` : ''}`;
/* Company, on steps: his share now, the next step, the range, a late charge. */
function ahead(p) {
  const out = []; const m = { month: p.month };
  const share = line(p, 'share');
  if (p.pct != null && share) out.push(row('pay', share, { ...m, name: T('share_now'), amt: pct(p.pct), sub: T('share_of_base', { base: aed(p.base) }) }));
  if (p.salary != null) out.push(row('pay', line(p, 'salary'), { ...m, name: T('l_salary'), amt: aed(p.salary) }));
  if (isNow(p) && !p.over && p.plan === 'company' && p.pct != null) {
    const n = p.next;
    out.push(n ? row('pay', line(p, 'next_step'), { ...m, name: T('next_step'), amt: pct(n.pct), cls: 'long', sub: `${n.trips ? T(n.trips === 1 ? 'next_reach_one' : 'next_reach', { n: num(n.trips), pct: pct(n.pct) }) : T('next_reach_base', { more: aed(n.more), pct: pct(n.pct) })}. ${T('next_worth', { more: aed(n.more), worth: aed(n.worth) })}` })
      : row('pay', null, { name: T('next_step'), amt: '', sub: T('next_top') }));
    const r = p.range;
    out.push(r ? row('pay', line(p, 'month_end'), { ...m, name: T('month_end'), amt: T('range', { low: aed(r.low.pay), high: aed(r.high.pay) }), cls: 'long range', sub: `${T('month_end_note', { n: num(r.work_days) })}${r.shared ? ` ${T('month_end_shared')}` : ''}` })
      : row('pay', null, { name: T('month_end'), amt: '', sub: T('month_end_none') }));
    const s = p.safety;
    out.push(s?.usual_charge ? row('pay', line(p, 'late'), { ...m, name: T('late'), amt: '', cls: 'long', sub: `${T('late_why', { charge: aed(s.usual_charge) })} ${s.safe ? T('late_safe', { pct: pct(s.pct_after) }) : T('late_drop', { pct: pct(s.pct_after), drop: aed(s.drop) })}` })
      : row('pay', null, { name: T('late'), amt: '', sub: T('late_none') }));
  }
  if (p.transfer != null && line(p, 'transfer')) out.push(row('pay', line(p, 'transfer'), { ...m, name: T('after'), amt: aed(p.transfer), sub: afterNote(p) }));
  return out.length ? rows(out) : '';
}
async function home() {
  const p = await get(`/api/me/pay${Q()}`); st.month = p.month;
  /* A month with an approved payslip has one figure, the payslip's: the estimate
     goes on moving with late charges and tolls, and two amounts for one month is
     a question he can only answer by asking. */
  const slip = p.over ? (await get('/api/me/payslips')).lines.find((l) => l.month === p.month && !l.typed) : null;
  if (slip) {
    page.innerHTML = `${practice()}<div class="top"><h1 tabindex="-1">${T('title')}</h1><span class="who">${typed(st.start.name)}</span></div>${langs()}${months(p)}
    <p class="soft">${T('pay_month')}</p><p class="big" data-pay>${aed(slip.pay)}</p><p class="soft">${T('slip_final', { date: day(slip.approved_on) })}</p>
    ${rows([row('payslip', null, { name: T('l_transfer'), amt: aed(slip.transfer), cls: 'sum', sub: slip.paid_on ? T('slip_paid', { date: day(slip.paid_on) }) : T('slip_not_paid') })])}<a class="btn main" href="#/payslips/${slip.ref}" role="button">${T('payslips')}</a>${menu()}`;
    return;
  }
  let top;
  if (p.absent) top = `<p>${T(p.absent)}</p>`;
  else if (p.plan === 'investor') top = `<p>${T('investor')}</p>`;
  else if (p.pay == null) top = `<p class="soft">${T(p.over ? 'pay_month' : 'pay_so_far')}</p><p class="big">${T('unknown')}</p>`;
  else top = `<p class="soft">${T(p.over ? 'pay_month' : 'pay_so_far')} <span class="tag">${T('estimate')}</span></p><p class="big" data-pay>${aed(p.pay)}</p>
      <p class="soft">${T(p.salary != null ? 'made_of_hotel' : 'made_of', { share: aed(p.salary ?? p.share), tips: aed(p.tips) })}<br>${T('up_to', { date: day(p.day) })}</p>${askBtn('pay', line(p, 'pay'), T('l_pay'), p.month)}`;
  page.innerHTML = `${practice()}<div class="top"><h1 tabindex="-1">${T('title')}</h1><span class="who">${typed(st.start.name)}</span></div>${langs()}${months(p)}${top}
    ${p.absent ? '' : ahead(p) + waits(p.waits) + (p.pay == null ? '' : estimate(p)) + `<a class="btn main" href="#/how" role="button">${T('how')}</a>`}${menu()}`;
}

/* ── how it is worked out ─────────────────────────────────────────────── */
const SUMS = new Set(['base', 'pay', 'transfer']);
function payRow(p, l) {
  const vars = { pct: pct(p.pct ?? 0), kind: l.kind ? kindOf(l.kind) : '' };
  const sub = l.key === 'charging' && l.amount != null && p.kwh != null && p.per_kwh ? T('n_charging', { kwh: num(p.kwh), rate: ltr(p.per_kwh.toFixed(2)) })
    : l.key === 'tolls' && p.tolls?.known ? T('n_tolls', { cost: aed(p.tolls.cost), refund: aed(p.tolls.refund) })
      : l.key === 'recovered' && l.state === 'missing' ? T('n_recovered_none')
        : l.key === 'transfer' && tollsOut(p) && !p.waits.some((w) => TOLLS_OUT.includes(w)) ? tollsWhy(p) : '';
  return row('pay', l, { month: p.month, name: T(`l_${l.key}`, vars), amt: l.amount == null ? `<span class="soft">${T('unknown')}</span>` : signed(l.amount), sub, cls: SUMS.has(l.key) ? 'sum' : '' });
}
async function how() {
  const p = await get(`/api/me/pay${Q()}`); st.month = p.month;
  page.innerHTML = `${head('how')}${months(p)}${p.absent ? `<p>${T(p.absent)}</p>` : `${upTo(p)}${p.plan === 'investor' ? `<p>${T('investor')}</p>` : ''}
    ${rows(p.lines.map((l) => payRow(p, l)))}${waits(p.waits)}${estimate(p)}${missing('pay', p)}`}`;
}

/* ── the lists ────────────────────────────────────────────────────────── */
const byDay = (lines, each) => { const days = new Map(); for (const l of lines) { if (!days.has(l.day)) days.set(l.day, []); days.get(l.day).push(l); }
  return [...days].map(([d, ls]) => `<p class="day"><span>${day(d)}</span>${each.count ? `<span class="soft">${T('trips_day', { n: num(ls.length) })}</span>` : ''}</p>${rows(ls.map(each.row))}`).join(''); };
const APP = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango' };
const HOTEL = new Set(['hotel', 'limo']);
async function trips() {
  const d = await get(`/api/me/trips${Q()}`); st.month = d.month;
  const one = (t) => { const app = APP[t.app] ? ltr(APP[t.app]) : HOTEL.has(t.app) ? T('hotel') : ltr(t.app); const name = `${ltr(t.time)} ${app}`;
    return row('trip', t, { month: d.month, name, amt: t.waits ? `<span class="soft">${T('no_fare')}</span>` : t.amount == null ? `<span class="soft">${T('no_fare')}</span>` : t.amount === 0 ? `<span class="soft">${T('free_ride')}</span>` : aed(t.amount),
      sub: [t.km != null ? ltr(`${t.km} km`) : '', t.plate ? `${T('car')} ${ltr(t.plate)}` : '', t.cash ? T('in_cash') : ''].filter(Boolean).join(' · ') }); };
  page.innerHTML = `${head('trips')}${months(d)}${d.lines.length ? `<p class="soft">${T('trips_lead', { ...SPAN(d), n: num(d.lines.length) })}</p>${byDay(d.lines, { count: true, row: one })}` : `<p>${T('trips_none')}</p>`}${missing('trip', d)}`;
}
async function charging() {
  const [d, p] = await Promise.all([get(`/api/me/charging${Q()}`), get(`/api/me/pay${Q()}`)]); st.month = d.month;
  page.innerHTML = `${head('charging')}${months(d)}${!d.known ? `<p>${T('charging_unknown')}</p>` : d.lines.length ? `<p>${T(p.per_kwh && p.plan === 'company' ? 'charging_lead' : 'charging_lead_plain', { ...SPAN(d), kwh: num(d.kwh), rate: ltr((p.per_kwh || 0).toFixed(2)) })}</p>
    ${rows(d.lines.map((c) => row('charging', c, { month: d.month, name: `${day(c.day)} ${ltr(c.time)}`, amt: ltr(`${c.kwh} kWh`) })))}` : `<p>${T('charging_none')}</p>`}<p class="soft">${T('charging_late')}</p>${missing('charging', d)}`;
}
async function tolls() {
  const [d, p] = await Promise.all([get(`/api/me/tolls${Q()}`), get(`/api/me/pay${Q()}`)]); st.month = d.month; const t = p.tolls; const l = p.lines.find((x) => x.key === 'tolls'); const m = { month: d.month };
  /* With no pay sheet there is no toll sum either, and that is the reason: the
     statement may well be in, with his crossings listed below. */
  const sums = p.absent ? `<p>${T(p.absent)}</p>` : p.plan === 'hotel' ? `<p>${T('toll_hotel')}</p>` : !t ? `<p>${T('toll_no_pay')}</p>` : !t.known ? `<p>${T(t.waits_for === 'refunds' ? 'toll_not_back' : 'toll_not_in')}</p>${t.refund != null && t.waits_for !== 'refunds' ? rows([row('pay', null, { name: T('toll_refund'), amt: aed(t.refund) })]) : ''}`
    : rows([row('pay', null, { name: T('toll_cost'), amt: aed(t.cost) }), row('pay', null, { name: T('toll_refund'), amt: aed(t.refund) }), row('pay', l, { ...m, name: T('toll_diff'), amt: aed(t.charged), cls: 'sum' }), ...(t.kept ? [row('pay', null, { name: T('toll_kept'), amt: aed(t.kept) })] : [])]);
  page.innerHTML = `${head('tolls')}${months(d)}${t ? upTo(p) : ''}${sums}${t?.waiting ? `<p class="soft">${T('toll_waiting', { n: num(t.waiting) })}</p>` : ''}
    ${d.lines.length ? rows(d.lines.map((c) => row('toll', c, { ...m, name: `${day(c.day)} ${ltr(c.time)}`, amt: aed(c.amount), sub: c.plate ? `${T('car')} ${ltr(c.plate)}` : '' }))) : t?.known ? `<p>${T('toll_none')}</p>` : ''}${t ? estimate(p) : ''}${missing('toll', d)}`;
}
async function account() {
  const d = await get('/api/me/account');
  page.innerHTML = `${head('account')}${rows([row('account', null, { name: T('advance_left'), amt: aed(d.advance_left), cls: 'sum' }), row('account', null, { name: T('deductions_left'), amt: aed(d.deductions_left), cls: 'sum' })])}
    ${d.lines.length ? rows(d.lines.map((l) => row('account', l, { name: kindOf(l.kind), amt: signed(l.amount), cls: l.undone_on ? 'off' : '', sub: `${day(l.day)}${l.undone_on ? `. ${T('undone', { date: day(l.undone_on) })}` : ''}` }))) : `<p>${T('account_none')}</p>`}${missing('account', d)}`;
}
async function fines() {
  const d = await get('/api/me/fines');
  page.innerHTML = `${head('fines')}${d.lines.length ? `<p class="soft">${T('fines_lead')}</p>${rows(d.lines.map((f) => row('fine', f, { name: `${typed(f.authority)} ${ltr(f.number)}`, amt: aed(f.amount), sub: `${day(f.day)} ${ltr(f.time)}${f.plate ? ` · ${T('car')} ${ltr(f.plate)}` : ''}${f.reason ? `<br>${typed(f.reason)}` : ''}<br>${T('fine_decided', { date: day(f.decided_on) })}` })))}` : d.on_account ? '' : `<p>${T('fines_none')}</p>`}${d.on_account ? `<p>${T('fines_typed', { n: num(d.on_account) })}</p><a class="btn" role="button" href="#/account">${T('account')}</a>` : ''}${missing('fine', d)}`;
}
async function payslips(at) {
  const d = await get('/api/me/payslips'); const s = at ? d.lines.find((l) => l.ref === at) : null;
  if (!s) { page.innerHTML = `${head('payslips')}${d.lines.length ? `<ul class="menu">${d.lines.map((l) => `<li><a href="#/payslips/${l.ref}">${monthName(l.month)}<span class="tag">${aed(l.paid ?? l.amount)}</span></a></li>`).join('')}</ul>` : `<p>${T('payslips_none')}</p>`}${missing('payslip', d)}`; return; }
  const r = (key, v, o = {}) => (v == null ? '' : row('payslip', null, { name: T(key, o.vars), amt: signed(v), sub: o.sub, cls: o.cls })); const less = (v) => (v == null ? null : v === 0 ? null : -v);
  page.innerHTML = `<div class="top"><a class="link" href="#/payslips">${T('back')}</a></div><h1 tabindex="-1">${T('payslips')}: ${monthName(s.month)}</h1><p class="soft">${typed(st.start.name)}</p>
    ${s.typed ? `<p>${T('slip_typed')}</p>${rows([row('payslip', null, { name: day(s.day), amt: aed(s.amount), cls: 'sum' })])}` : `<p class="soft">${T('slip_final', { date: day(s.approved_on) })}</p>
    ${rows([r('l_base', s.base), r('l_share', s.share, { vars: { pct: pct(s.pct ?? 0) } }), r('l_salary', s.salary), r('l_tips', s.tips), r('l_pay', s.pay, { cls: 'sum' }), r('l_tolls', less(s.tolls), { sub: s.toll_cost != null ? T('n_tolls', { cost: aed(s.toll_cost), refund: aed(s.toll_refund) }) : '' }),
    ...s.took.map((t) => r('l_deduction', less(t.amount), { vars: { kind: kindOf(t.kind) } })), r('l_advance', less(s.advance)), r('l_transfer', s.transfer, { cls: 'sum' })])}
    <p>${s.paid_on ? `${T('slip_paid', { date: day(s.paid_on) })}: ${aed(s.paid)}` : T('slip_not_paid')}</p>`}
    <button type="button" class="btn" id="print">${T('slip_print')}</button>${s.asked ? `<span class="tag wait">${T('checking')}</span>` : `<button type="button" class="btn" data-wrong="${esc(JSON.stringify({ about: 'payslip', ref: s.ref, month: null }))}" data-name="${esc(`${T('payslips')}: ${monthText(s.month)}`)}">${T('wrong')}</button>`}`;
  $('#print').onclick = () => window.print();
}
async function papers() {
  const d = await get('/api/me/papers');
  page.innerHTML = `${head('papers')}${d.absent ? `<p>${T(d.absent === 'no_list' ? 'papers_no_list' : 'papers_not_on')}</p>` : `<p class="soft">${d.asof ? T('papers_lead', { date: day(d.asof) }) : T('papers_lead_typed')}</p>
    ${rows(d.lines.map((l) => row('paper', l, { name: T(`p_${l.key}`), amt: !l.expires ? '' : l.days_left < 0 ? `<span class="tag wait">${T('paper_ended', { date: day(l.expires) })}</span>` : l.days_left <= 45 ? `<span class="tag wait">${T('paper_days', { n: num(l.days_left) })}</span>` : '',
      sub: !l.expires ? T('paper_no_date') : [l.days_left < 0 ? '' : T('paper_ends', { date: day(l.expires) }), l.typed_on ? T('paper_typed', { date: day(l.typed_on) }) : ''].filter(Boolean).join('<br>') })))}`}${missing('paper', d)}`;
}

/* ── leave ────────────────────────────────────────────────────────────── */
/* He asks, a person in the office answers, and it is a wish until then. */
const LEAVE = { annual_leave: 'lv_annual', unpaid_leave: 'lv_unpaid', other: 'lv_other' }; const LEAVE_SAID = { approved: 'lv_approved', refused: 'lv_refused' };
async function leave() {
  const d = await get('/api/me/leave'); const told = st.told; st.told = null;
  page.innerHTML = `${head('leave')}${told ? `<p class="box" role="status">${T(told)}</p>` : ''}<p class="soft">${T('lv_lead')}</p>
    ${d.left == null ? `<p>${T('lv_unknown')}</p>` : `<p><b>${T('lv_left', { n: num(d.left) })}</b>${d.booked ? `<br>${T('lv_booked', { n: num(d.booked) })}` : ''}</p>`}
    <h2>${T('lv_ask')}</h2><form id="f" novalidate><fieldset><legend>${T('lv_kind')}</legend>${d.kinds.map((k) => `<label class="pick"><input type="radio" name="kind" value="${k}">${T(LEAVE[k])}</label>`).join('')}</fieldset>
    <label for="from">${T('lv_from')}</label><input id="from" type="date" min="${d.today}"><label for="to">${T('lv_to')}</label><input id="to" type="date" min="${d.today}">
    <label for="note">${T('lv_note')}</label><textarea id="note" maxlength="300"></textarea><p class="err" id="e" role="alert"></p><button class="btn main">${T('send')}</button></form><p class="soft">${T('lv_sick')}</p>
    <h2>${T('lv_list')}</h2>${d.requests.length ? d.requests.map((r) => `<section class="box"><p><b>${T(LEAVE[r.kind] || 'lv_other')}</b>: ${r.from === r.to ? day(r.from) : `${day(r.from)} – ${day(r.to)}`}</p><p class="soft">${T('lv_days', { n: num(r.days) })}. ${T('lv_asked', { date: day(r.asked_on) })}</p>${r.note ? `<p class="quote">${typed(r.note)}</p>` : ''}
    ${r.state === 'waiting' ? `<p><span class="tag wait">${T('lv_waiting')}</span></p>` : r.state === 'taken_back' ? `<p>${T('lv_back', { date: day(r.back_on) })}</p>` : `<p><b>${T(LEAVE_SAID[r.state])}</b></p><p class="soft">${T('q_answer', { who: typed(r.answered_by), date: day(r.answered_on) })}</p>${r.why ? `<p class="quote">${typed(r.why)}</p>` : ''}`}
    ${r.can_take_back ? `<button type="button" class="btn" data-back="${esc(r.ref)}">${T('lv_take')}</button>` : ''}</section>`).join('') : `<p>${T('lv_none')}</p>`}`;
  const f = $('#f'); const from = $('#from'); const to = $('#to'); let busy = false; let sent = null; from.onchange = () => { to.min = from.value || d.today; if (!to.value || to.value < from.value) to.value = from.value; };
  f.onsubmit = async (ev) => { ev.preventDefault(); if (busy) return; const e = $('#e'); e.textContent = ''; const b = $('.btn', f);
    const body = { kind: f.kind.value, from: from.value, to: to.value, note: $('#note').value.trim() }; const words = JSON.stringify(body); if (sent?.words !== words) sent = { words, key: newKey() };
    busy = true; b.disabled = true; try { await send('/api/me/leave', body, sent.key); st.told = 'lv_sent'; await leave(); window.scrollTo(0, 0); $('h1').focus({ preventScroll: true }); return; }
    catch (x) { if (x.code === 'signed_out' || x.code === 'closed') { failed(x); return; } e.textContent = why(x); b.disabled = false; } busy = false; };
  for (const b of page.querySelectorAll('[data-back]')) b.onclick = async () => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = T('lv_sure'); return; } b.disabled = true;
    try { await send('/api/me/leave', { take_back: b.dataset.back }, newKey()); await leave(); } catch (x) { if (x.code === 'signed_out' || x.code === 'closed') { failed(x); return; } $('#e').textContent = why(x); $('#e').scrollIntoView({ block: 'center' }); } };
}

/* ── "this is wrong" ──────────────────────────────────────────────────── */
const PART = { pay: 'title', trip: 'trips', charging: 'charging', toll: 'tolls', account: 'account', fine: 'fines', payslip: 'payslips', paper: 'papers' };
function wrong() {
  const l = st.line; if (!l) { location.hash = '#/'; return; }
  page.innerHTML = `<div class="top"><a class="link" href="${l.back}">${T('back')}</a></div><h1 tabindex="-1">${T(PART[l.about])}: ${typed(l.name)}</h1>
    <form id="f" novalidate><fieldset><legend>${T('wrong_title')}</legend>${['amount', 'not_mine', 'missing', 'twice', 'other'].map((r) => `<label class="pick"><input type="radio" name="reason" value="${r}">${T(`r_${r}`)}</label>`).join('')}</fieldset>
    <label for="note">${T('tell')}</label><textarea id="note" maxlength="600" aria-describedby="hint"></textarea><p class="soft" id="hint">${T('tell_hint')}</p><p class="err" id="e" role="alert"></p>
    <button class="btn main">${T('send')}</button><p class="soft">${T('wrong_note')}</p></form>`;
  const f = $('#f'); let busy = false; let sent = null;
  f.onsubmit = async (ev) => { ev.preventDefault(); if (busy) return;
    const body = { about: l.about, month: l.month, ref: l.ref, reason: f.reason.value, note: $('#note').value.trim(), lang: st.lang }; const e = $('#e'); e.textContent = '';
    if (!body.reason) { e.textContent = T('e_reason'); return; } if (body.note.length < 5) { e.textContent = T('e_note'); $('#note').focus(); return; }
    /* The same words sent again after a lost answer carry the same key, so the
       office has one question and not two (api/once_only.js). */
    const words = JSON.stringify(body); if (sent?.words !== words) sent = { words, key: newKey() };
    busy = true; const b = $('.btn', f); b.disabled = true;
    try { const r = await send('/api/me/questions', body, sent.key); st.line = null;
      page.innerHTML = `<div class="top"></div><h1 tabindex="-1">${T(PART[l.about])}: ${typed(l.name)}</h1><p class="box" role="status">${T('sent_ok', { who: typed(r.with), date: day(r.answer_by) })}</p><a class="btn main" role="button" href="${l.back}">${T('back')}</a><a class="btn" role="button" href="#/questions">${T('questions')}</a>`; $('h1').focus(); }
    catch (x) { if (x.code === 'signed_out' || x.code === 'closed') { failed(x); return; } e.textContent = why(x); b.disabled = false; }
    busy = false; };
}
/* The name of the line as it stands on My pay, without the figure of today. */
const ASKED = { next_step: 'next_step', month_end: 'month_end', late: 'late', share: 'share_now', deduction: 'account' };
const askedAbout = (x) => (x.whole ? T('wrong_list') : x.about === 'pay' ? T(ASKED[x.key] || `l_${x.key}`) : x.day ? day(x.day) : '');
async function questions() {
  const d = await get('/api/me/questions'); st.start.answers_new = 0;
  page.innerHTML = `${head('questions')}${d.questions.length ? d.questions.map((x) => `<section class="box"><p><b>${T(PART[x.about])}</b>${askedAbout(x) ? `: ${askedAbout(x)}` : ''}${x.month ? ` (${monthName(x.month)})` : ''}${x.amount != null ? ` ${signed(x.amount)}` : ''}</p>
    <p class="soft">${T('q_asked', { date: day(x.asked_on) })}: ${T(`r_${x.reason}`)}</p><p class="quote">${typed(x.note)}</p>
    ${x.outcome ? `<p><b>${T(`o_${x.outcome}`)}</b></p><p class="soft">${T('q_answer', { who: typed(x.answered_by), date: day(x.answered_on) })}</p><p class="quote">${typed(x.answer)}</p>`
    : `<p><span class="tag wait">${T('checking')}</span></p><p>${T(x.late ? 'q_late' : 'q_until', { who: typed(x.with), date: day(x.answer_by) })}</p>`}</section>`).join('') : `<p>${T('questions_none')}</p>`}`;
}

/* The first page, without the event a change of address fires: begin() draws. */
function toStart() { history.replaceState(null, '', '#/'); }
/* ── moving about ─────────────────────────────────────────────────────── */
const PAGES = { '': home, how, trips, charging, tolls, account, fines, payslips, papers, leave, wrong, questions };
let turn = 0;
function failed(e) {
  if (e?.code === 'closed') { page.innerHTML = `<h1 tabindex="-1">${T('title')}</h1><p>${T('e_closed')}</p>`; return; }
  if (e?.code === 'signed_out') { st.start.signed_in = false; signIn(T('e_signed_out')); return; }
  page.innerHTML = `<h1 tabindex="-1">${T('title')}</h1><p class="err" role="alert">${why(e)}</p><button type="button" class="btn main" id="again">${T('retry')}</button>`; $('#again').onclick = () => begin();
}
async function show() {
  if (!st.start?.signed_in) { signIn(); return; }
  const [, name = '', at] = location.hash.split('/'); const mine = turn += 1; const open = Object.hasOwn(PAGES, name) ? PAGES[name] : home;
  /* A slow phone keeps what it shows until the next answer is there. */
  const was = page.innerHTML; page.setAttribute('aria-busy', 'true'); if (!was) page.innerHTML = `<p class="soft">${T('loading')}</p>`;
  try { await open(at); if (mine !== turn) { show(); return; } window.scrollTo(0, 0); $('h1')?.focus({ preventScroll: true }); }
  catch (e) { if (mine === turn) failed(e); }
  finally { page.removeAttribute('aria-busy'); }
}
async function begin() {
  try { st.start = await get('/api/me/start'); } catch (e) { setLang('en'); failed(e); return; }
  setLang(keep.get() || 'en'); await show();
}
page.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-wrong], [data-lang], #out'); if (!b) return;
  if (b.dataset.wrong) { st.line = { ...JSON.parse(b.dataset.wrong), name: b.dataset.name, back: location.hash || '#/' }; location.hash = '#/wrong'; return; }
  if (b.dataset.lang) { keep.set(b.dataset.lang); setLang(b.dataset.lang); show(); return; }
  b.disabled = true; try { await send('/api/me/sign-out', {}); } catch { /* the start below says what is true */ } st.month = null; toStart(); begin();
});
page.addEventListener('change', (ev) => { if (ev.target.id === 'month') { st.month = ev.target.value; show(); } });
window.addEventListener('hashchange', show);
begin();
