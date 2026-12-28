/* #messages — every text the product sent a driver, and every one it held back.
   ═══════════════════════════════════════════════════════════════════════════
   Texts go to drivers on their own (src/driver_sms.js, src/target_sms.js): at
   05:00 Dubai, the cash each one took yesterday; when a journey with no
   booking is found, a request to register it with their supervisor; at 13:00
   and 18:00, a nudge to whoever is behind the day's trip target; and a receipt
   when cash is handed in. The wording of each is the operator's.

   A message that could not be sent correctly is not sent — it is HELD, with
   the reason, and this page is where the reason is read. "Why did this driver
   get nothing?" is the question it answers most often, so the held rows are
   as much the page as the sent ones: a driver whose number is also on a
   colleague's record, a day whose Bolt collector failed, a journey the
   evidence cannot pin on one person.

   THE SIDE STAGE (MASTER-PLAN, 2026-12-25). Three things read wrong:
     · the tiles counted a rolling 168 hours and the list was the newest 300
       rows of all time, so a count and the rows under it were different sets.
       One range of Dubai days now governs the tiles, the reasons, the runs and
       the list, all counted by the server, and the list says "300 of N";
     · staff sign-in codes sat among driver texts. They have their own tab, and
       their charge is counted there;
     · the daily run was a sentence per day with its reasons spelt from code
       keys. It is a table, in words.

   "What the next run would do" is the dry run: what the next run would decide
   now, without writing or sending anything. It opens with the cash reminder
   already worked out; three buttons over an empty space were no answer.

   Drivers' mobile numbers and what was texted to them are on this page, so
   the API refuses anyone who is not signed in whatever the sign-in mode
   (api/sms_routes.js), and the manifest makes it a contact-details page: a
   role without contact details never opens it. */
import { el, esc, panel, loading, tableFrom, tabBar, note, pill, entity, dtStr, dayStr, dateStr, countOf, andList,
  sourceLabel, money, glance, glanceBand, bandTiles, absenceBand, pageFoot, foldRows, dayField } from './ui.js';
import { fmt } from './charts.js';
import { api, href } from './data.js';
import { who, closedBlock, toSignIn } from './access.js';
/* The page's answer line and Act-on strip (answers.js). */
import { answer } from './answers.js';

const TABS = [
  { id: 'log', label: 'Driver texts' },
  { id: 'next', label: 'What the next run would do' },
  { id: 'person', label: 'Written by a person' },
  { id: 'staff', label: 'Staff codes' },
];
const KIND = {
  cash_deposit: 'Cash hand-in reminder', cash_receipt: 'Cash hand-in receipt',
  trip_register: 'Unbooked trip: register request', target_nudge: 'Trip-target nudge', driver_code: 'Driver sign-in code',
  reset_code: 'Staff password code', phone_code: 'Staff mobile check', person_text: 'Written by a person',
};
const DRIVER_KINDS = ['cash_deposit', 'cash_receipt', 'trip_register', 'target_nudge', 'driver_code'];
const STAFF_KINDS = ['reset_code', 'phone_code'];

const LOG_LIMIT = 300;
const noon = (d) => `${d}T12:00:00`;
const day = (d) => dayStr(noon(d));

/* ── which days ────────────────────────────────────────────────────────────
   Kept while the page is open, so picking a type of message does not throw the
   dates away. */
let RANGE = { days: 7 };
const rangeQuery = () => Object.entries(RANGE).filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
const rangeWords = () => (RANGE.days ? `last ${RANGE.days} days`
  : RANGE.from && RANGE.to ? `${day(RANGE.from)} – ${day(RANGE.to)}`
    : RANGE.from ? `since ${day(RANGE.from)}` : RANGE.to ? `up to ${day(RANGE.to)}` : 'since the first text');
export const rangeDates = (r) => (r?.from && r?.to ? (r.from === r.to ? dateStr(noon(r.from)) : `${day(r.from)} – ${dateStr(noon(r.to))}`)
  : r?.from ? `from ${dateStr(noon(r.from))}` : r?.to ? `up to ${dateStr(noon(r.to))}` : 'every text on record');

function rangeBar(redraw) {
  const bar = el('div', 'filters');
  bar.dataset.msg = 'range';
  const put = (r) => { RANGE = r; redraw(); };
  for (const [label, r] of [['Last 7 days', { days: 7 }], ['Last 30 days', { days: 30 }], ['Everything', {}]]) {
    const on = (RANGE.days || null) === (r.days || null) && !RANGE.from && !RANGE.to;
    const b = el('button', on ? 'on' : '', `${on ? '✓ ' : ''}${label}`);
    b.type = 'button'; b.setAttribute('aria-pressed', String(on));
    b.onclick = () => put(r);
    bar.append(b);
  }
  for (const [k, label] of [['from', 'From'], ['to', 'To']]) {
    const w = el('label', null, `${label} `);
    const i = el('input'); i.type = 'date'; i.className = 'inp'; i.value = RANGE[k] || ''; i.setAttribute('aria-label', `${label} this day`);
    i.onchange = () => put({ from: RANGE.from, to: RANGE.to, [k]: i.value || undefined });
    w.append(dayField(i)); bar.append(w);
  }
  return bar;
}

/* ── one message ─────────────────────────────────────────────────────────── */
/* The state, in words, and never color alone. A held row was grey, the style
   of a thing to skip; its reason is what this page is for. */
function statusCell(r) {
  if (r.status === 'sent') {
    const report = !r.provider_status ? 'no delivery report yet'
      : r.provider_status === 'Delivered' ? 'delivered to the phone' : `the SMS provider says: ${r.provider_status}`;
    return `${pill('Sent', 'ok')}<div>${esc(report)}</div><div class="dim">${esc(dtStr(r.sent_at))}</div>`;
  }
  if (r.status === 'queued') {
    return `${pill('Queued', 'warn')}<div>${r.not_before ? `goes at ${esc(dtStr(r.not_before))}: nothing is texted at night` : 'goes on the next pass'}</div>`;
  }
  if (r.status === 'failed') {
    /* The outbox keeps "code: sentence"; the reader gets the sentence. */
    const why = r.error === 'sending' ? 'the send was interrupted'
      : String(r.error || '').replace(/^[a-z_0-9]+:\s*/, '') || 'the SMS provider rejected it';
    return `${pill('Failed', 'bad')}<div>${esc(why)}</div>`;
  }
  return heldCell(r);
}
const heldCell = (r) => `${pill('Held back', 'warn')}<div>${esc(r.why || r.hold_reason || r.hold || '')}</div>`;

/* `link` is handed in by the column, so the column that names a driver
   visibly links to one (test/interlinking.test.mjs reads the column). */
/* A held trip message used to carry no person at all, so every one read
   "nobody the evidence names" — though the evidence named one driver on 51 of
   58 (2026-10-01). src/driver_sms.js now records the person whenever the
   evidence names one, and the candidates by name when it names several or
   names someone not on the register. */
function whoCell(r, link) {
  if (r.person_id != null) return link(`p${r.person_id}`, r.person_name || 'name not on file');
  if (r.user_id != null) return `<span>${esc(r.user_email || 'a staff account')}</span><div class="dim">staff</div>`;
  const c = Array.isArray(r.detail?.candidates) ? r.detail.candidates : [];
  if (c.length === 1) return `<span>${esc(c[0])}</span><div class="dim">not on the driver register</div>`;
  if (c.length > 1) return `<span>${esc(c.join(' or '))}</span><div class="dim">${c.length} people: the evidence does not settle which</div>`;
  return '<span class="ent-off">nobody the evidence names</span>';
}

const whose = (s) => (s === 'hr' ? 'HR’s number' : 'Uber’s number');
function toCell(r) {
  if (!r.destination) return '<span class="ent-off">no number chosen</span>';
  const s = r.detail?.phone_source || r.detail?.source;
  return `${esc(r.destination)}${s ? `<div class="dim">${whose(s)}</div>` : ''}`;
}

/* The channels, as the message names them (src/driver_sms.js channelWords). */
const CHANNEL = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
const channelName = (p) => CHANNEL[p] || p;
const LEFT_OUT_WHY = { not_collected: 'did not collect', not_priced: 'no amount yet', hotel_by_name: 'hotel account matched by name' };
/* What a cash message did NOT count, and why — so a driver told "AED 44.00
   of Uber cash" has the Bolt cash beside it on the page, not forgotten. */
function leftOutLine(detail) {
  const lo = Array.isArray(detail?.left_out) ? detail.left_out : [];
  if (!lo.length) return '';
  const words = lo.map((x) => (x.trips
    ? `${channelName(x.platform)}: ${countOf(x.trips, 'cash trip')}${x.known_aed ? ` (${money(x.known_aed)} seen)` : ''}, ${LEFT_OUT_WHY[x.why] || x.why}`
    : `${channelName(x.platform)} ${LEFT_OUT_WHY[x.why] || x.why}, so any ${channelName(x.platform)} cash is not in this`));
  return `<div class="dim">Not in this amount: ${esc(words.join('; '))}</div>`;
}
/* The amount is ONE day's cash, less what card payments paid of it. The money
   pages' "Cash held by Drivers" is everything a driver still holds, so the two
   are named apart and the link goes to the second. */
const heldCash = (person, amount, when) => `Cash held by driver${when ? ` (${esc(when)})` : ''}, to hand in: <b>${esc(money(amount))}</b>${person != null
  ? ` · <a href="${href('driver', `p${person}`, 'money')}">all the cash they hold →</a>` : ''}`;
function messageCell(r) {
  if (STAFF_KINDS.includes(r.kind) || r.kind === 'driver_code') return '<span class="dim">a six-digit code, never kept</span>';
  const trip = r.kind === 'trip_register' && r.plate
    ? `<div class="dim">${entity('vehicle', r.plate, r.plate)} · ${esc(dtStr(r.trip_start))}</div>` : '';
  const cash = r.kind === 'cash_deposit'
    ? `<div class="dim">${r.detail?.amount ? heldCash(r.person_id, r.detail.amount, r.business_day ? day(r.business_day) : null) : r.business_day ? `for ${esc(day(r.business_day))}` : ''}</div>` : '';
  const none = r.kind === 'cash_deposit'
    ? '<span class="ent-off">no message: nothing certain to ask for</span>'
    : '<span class="ent-off">no wording: the places have no readable name</span>';
  return `${r.message_text ? `“${esc(r.message_text)}”` : none}${trip}${cash}${r.kind === 'cash_deposit' ? leftOutLine(r.detail) : ''}`;
}

/* ── the runs ────────────────────────────────────────────────────────────── */
/* Why a run sent nothing, in one sentence, or null when it ran. CARD-4 (24 Nov
   2026): the cash run also waits for the card payments sheet to have the day,
   from 05:00 to its last try at 20:00. */
function runStopped(r) {
  const d = r.detail || {};
  if (r.hold_reason === 'switched_off') return 'Switched off in Settings: nothing was sent.';
  if (r.hold_reason === 'waiting_for_card_sheet' || r.hold_reason === 'card_sheet_not_ready') {
    const sheet = d.card_sheet_to ? `the card payments sheet runs to ${day(d.card_sheet_to)}` : 'the card payments sheet has not been read';
    return r.hold_reason === 'waiting_for_card_sheet'
      ? `Waiting: ${sheet}, and the part paid by card must come off before anyone is asked. It tries again every 15 minutes until 20:00.`
      : `Not sent: at 20:00 ${sheet}. No driver was asked for cash their card payments may already have settled.`;
  }
  if (r.kind === 'cash_run' && (r.hold_reason === 'waiting' || r.hold_reason === 'not_complete')) {
    const parts = notComplete(d);
    return r.hold_reason === 'waiting'
      ? `Waiting: ${parts.join('; ') || 'the day is not complete yet'}. It tries again every 15 minutes until 20:00.`
      : `Not sent: at the last try the day was still not complete (${parts.join('; ') || 'incomplete'}). No driver was told a short amount.`;
  }
  if (r.hold_reason === 'waiting') return `Waiting: the last collection was ${fmt(d.lag_min)} minutes old, over the 45 allowed.`;
  return r.hold_reason ? `Not sent: ${r.why || r.hold_reason}` : null;
}
function notComplete(d) {
  const parts = [];
  if (d.missing_catchup?.length) parts.push(`Uber’s nightly catch-up has not run for ${andList(d.missing_catchup.map(sourceLabel))}`);
  if (d.uber_cash_trips_without_figure) parts.push(`${countOf(d.uber_cash_trips_without_figure, 'Uber cash trip')} still without Uber’s own cash figure`);
  return parts;
}
/* "2 number shared, 1 channel not collected" were code keys with the
   underscores taken out. The reason is the one the message itself carries. */
const holdsCell = (d, why) => {
  const rows = Object.entries(d.holds || {}).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return d.held ? fmt(d.held) : 'None';
  return `<b>${fmt(d.held ?? rows.reduce((a, [, n]) => a + n, 0))}</b>${rows.map(([k, n]) => `<div class="dim">${fmt(n)}: ${esc(why[k] || k.replace(/_/g, ' '))}</div>`).join('')}`;
};
const NOT_RUN = '<span class="ent-off">—</span>';
const ran = (r) => !runStopped(r);
const sumOf = (rows, k) => rows.reduce((a, r) => a + (Number(r.detail?.[k]) || 0), 0);

function runPanels(host, runs, why) {
  const cash = runs.filter((r) => r.kind === 'cash_run'), target = runs.filter((r) => r.kind === 'target_run');
  if (cash.length) {
    const p = panel('Daily cash hand-in run', 'From 05:00, for the cash taken the day before.', 'msg-runs');
    const tbl = tableFrom(cash, [
      { label: 'Cash taken on', key: 'business_day', render: (r) => (r.business_day ? esc(day(r.business_day)) : '—') },
      { label: 'Drivers who took cash', key: 'people', num: true, sortValue: (r) => r.detail?.people ?? null, render: (r) => (ran(r) && r.detail?.people != null ? fmt(r.detail.people) : NOT_RUN) },
      { label: 'Texted', key: 'sent', num: true, sortValue: (r) => r.detail?.sent ?? null, render: (r) => (ran(r) ? `${fmt(r.detail?.sent || 0)}${r.detail?.partial ? `<div class="dim">${fmt(r.detail.partial)} with a platform left out</div>` : ''}` : '0') },
      { label: 'Held back, by reason', key: 'held', sortValue: (r) => r.detail?.held ?? null, render: (r) => (ran(r) ? holdsCell(r.detail || {}, why) : `<span data-stopped>${esc(runStopped(r))}</span>`) },
      { label: 'Cash not linked to a driver (AED)', key: 'unplaced', num: true, sortValue: (r) => r.detail?.unplaced_aed ?? null,
        render: (r) => (!ran(r) ? NOT_RUN : r.detail?.unplaced_trips ? `${esc(money(r.detail.unplaced_aed))}<div class="dim">${countOf(r.detail.unplaced_trips, 'cash trip')}: nobody was texted</div>` : 'None') },
    ], { compact: true, cards: true, sortable: true, sortId: 'messages-runs', defaultSort: { key: 'business_day', dir: 'desc' },
      foot: { business_day: `Total, ${countOf(cash.length, 'day')}`, sent: fmt(sumOf(cash.filter(ran), 'sent')), held: `<b>${fmt(sumOf(cash.filter(ran), 'held'))}</b>`,
        unplaced: esc(money(sumOf(cash.filter(ran), 'unplaced_aed'))) } });
    foldRows(p.body, tbl, { shown: 7, total: cash.length, noun: 'day', key: 'msg-runs' });
    p.body.append(el('p', 'cap', 'The run waits until the day is complete and the card payments sheet has it, so nobody is told a wrong amount.'));
    host.append(p.panel);
  }
  if (target.length) {
    const p = panel('Trip-target runs', 'At 13:00 and 18:00, for active drivers behind the day’s trip target.', 'msg-target-runs');
    const n = (r, k) => (ran(r) && r.detail?.[k] != null ? fmt(r.detail[k]) : NOT_RUN);
    const tbl = tableFrom(target, [
      { label: 'Run', key: 'created_at', render: (r) => `${r.business_day ? esc(day(r.business_day)) : ''}${r.detail?.slot ? `, ${esc(String(r.detail.slot).replace(/:00$/, ''))}:00` : ''}` },
      { label: 'Active Drivers (8-day)', key: 'active', num: true, sortValue: (r) => r.detail?.active ?? null, render: (r) => n(r, 'active') },
      { label: 'Behind', key: 'behind', num: true, sortValue: (r) => r.detail?.behind ?? null, render: (r) => n(r, 'behind') },
      { label: 'Texted', key: 'sent', num: true, sortValue: (r) => r.detail?.sent ?? null, render: (r) => (ran(r) ? fmt(r.detail?.sent || 0) : '0') },
      { label: 'Held back, by reason', key: 'held', sortValue: (r) => r.detail?.held ?? null, render: (r) => (ran(r) ? holdsCell(r.detail || {}, why) : esc(runStopped(r))) },
    ], { compact: true, cards: true, sortable: true, sortId: 'messages-target-runs', defaultSort: { key: 'created_at', dir: 'desc' } });
    foldRows(p.body, tbl, { shown: 4, total: target.length, noun: 'run', key: 'msg-target-runs' });
    host.append(p.panel);
  }
}

/* ── the figures ─────────────────────────────────────────────────────────── */
/* The SMS provider reports a charge for each text and never says in what
   currency, so it cannot be booked and is not printed as money: the number is
   in the band below, with that reason. */
function logTiles(c, staff) {
  const costNa = c.cost > 0 ? 'currency not recorded in FleetMirror'
    : c.sent ? 'the SMS provider reported no charge' : 'no text was sent';
  return [
    { key: 'sms-sent', label: `Sent (${rangeWords()})`, value: fmt(c.sent), hero: true, sub: `delivered ${fmt(c.delivered)} (report received)` },
    ...(staff === 'staff' ? [] : [
      { key: 'sms-held', label: 'Held back, not sent', value: fmt(c.held), sub: 'each with its reason' },
      { key: 'sms-queued', label: 'Queued until 07:00', value: fmt(c.queued), sub: 'nothing is texted at night' }]),
    { key: 'sms-failed', label: 'Failed (rejected by SMS provider)', value: fmt(c.failed), sub: c.interrupted ? `and ${fmt(c.interrupted)} interrupted while sending` : null },
    { key: 'sms-cost', label: 'SMS cost (operating expense)', na: costNa },
  ];
}

async function renderLog(root, kind, staff) {
  /* 'stack' for the space between panels: in a bare div each heading's rule
     stood on the last line of the panel above it. */
  const hold = el('div', 'stack'); root.append(hold);
  const draw = async () => {
    hold.replaceChildren();
    loading(hold);
    let d;
    try { d = await api(`/api/sms/log?group=${staff || 'driver'}&limit=${LOG_LIMIT}${rangeQuery()}${kind ? `&kind=${encodeURIComponent(kind)}` : ''}`); } catch (e) {
      hold.replaceChildren(e?.name === 'WithheldError'
        ? closedBlock({ view: 'messages', cls: 'CT', title: 'The messages are not shown to your role', detail: e.message })
        : note(`The messages could not be read: ${e.message}`, 'err'));
      return;
    }
    hold.replaceChildren();
    const c = d.counts || {}, rows = d.rows || [], runs = d.runs || [], sw = d.switches || {};
    if (!staff) answer(root, 'messages', { ...d, stopped: runs.filter((r) => r.kind === 'cash_run' && !ran(r) && r.hold_reason !== 'switched_off').map((r) => ({ day: r.business_day, waiting: /^waiting/.test(r.hold_reason) })) });

    hold.append(rangeBar(draw));
    const band = glanceBand(hold, `${rangeDates(d.range)}, Dubai time`);
    glance(band.tilesHost, bandTiles(logTiles(c, staff)).tiles);
    if (!staff) {
      const off = [sw.sms_cash === 'off' && 'the cash hand-in reminder', sw.sms_trip === 'off' && 'the unbooked-trip request',
        sw.sms_target === 'off' && 'the trip-target nudge'].filter(Boolean);
      if (off.length) hold.append(note(`Switched off in Access → Settings: ${andList(off)}.`, 'warn'));
      if (sw.sms_target === 'dry') hold.append(note('Trip-target nudges are a dry run: each is decided and listed, none is sent.', 'info'));
      if (d.left_out) hold.append(note(d.left_out, 'info'));
      runPanels(hold, runs, d.hold_why || {});
      if ((d.held_by || []).length) {
        const p = panel('Why texts were held back', 'A held text was never sent.', 'msg-held');
        foldRows(p.body, tableFrom(d.held_by, [
          { label: 'Reason', key: 'why' },
          { label: 'Type', key: 'kind', render: (r) => esc(KIND[r.kind] || r.kind) },
          { label: 'Texts', key: 'n', num: true, render: (r) => fmt(r.n) },
        ], { compact: true, sortable: true, sortId: 'messages-held', defaultSort: { key: 'n', dir: 'desc' }, foot: { why: 'All held back', n: fmt(c.held) } }),
        { shown: 6, total: d.held_by.length, noun: 'reason', key: 'msg-held' });
        hold.append(p.panel);
      }
    }

    const p = panel('Messages, newest first', null, 'msg-log');
    /* Whose number, on the face: the rest of the rules are under the fold. */
    if (!staff) p.body.append(el('p', 'cap', 'Number used: Uber’s, else HR’s; never a number shared by two people.'));
    if (!staff) {
      const bar = el('div', 'chips');
      const of = Object.fromEntries((d.by_kind || []).map((k) => [k.kind, k.n]));
      bar.innerHTML = [['', 'Every type'], ...DRIVER_KINDS.map((k) => [k, KIND[k]])]
        .map(([id, label]) => `<a class="chip${(kind || '') === id ? ' on' : ''}" href="${href('messages', id ? 'log' : null, id || null)}">${esc(label)}${id ? ` ${fmt(of[id] || 0)}` : ''}</a>`).join('');
      p.body.append(bar);
    }
    const n = el('p', 'cap', rows.length < d.total
      ? `Showing the newest <b>${fmt(rows.length)} of ${fmt(d.total)}</b>. Choose fewer days to see older ones.` : d.total === 1 ? 'One message.' : `Showing all ${countOf(d.total ?? rows.length, 'message')}.`);
    n.dataset.msg = 'shown';
    if (!rows.length) p.body.append(note(kind ? 'No message of this type in these days.' : staff === 'person' ? 'Nobody wrote a text in these days.' : staff ? d.left_out || 'No staff code was sent in these days.' : 'No text was decided in these days.', ''));
    else {
      p.body.append(n, tableFrom(rows, [
        { label: 'When', key: 'created_at', render: (r) => esc(dtStr(r.created_at)) },
        { label: 'Type', key: 'kind', render: (r) => `<b>${esc(KIND[r.kind] || r.kind)}</b>` },
        { label: staff === 'staff' ? 'Staff account' : 'Driver', key: 'person_name', sortValue: (r) => String(r.person_name || r.user_email || '').toLowerCase() || null, render: (r) => whoCell(r, (id, name) => entity('driver', id, name)) },
        { label: 'Mobile used', key: 'destination', render: toCell },
        { label: 'What it says', key: 'message_text', render: messageCell },
        { label: 'Status', key: 'status', render: statusCell },
      ], { sortable: true, sortId: 'messages', cards: true, cardLead: 'kind' }));
    }
    hold.append(p.panel);
    absence(hold, d, staff);
  };
  await draw();
}

/* ── what the next run would do ──────────────────────────────────────────── */
const PREVIEWS = [['cash', 'Cash hand-in reminder'], ['trip', 'Unbooked trips'], ['target', 'Trip-target nudge']];
const wouldCell = (x) => (x.hold ? heldCell(x) : x.waits_until_7 ? `${pill('Queued', 'warn')}<div>until 07:00</div>` : pill('Would be sent', 'ok'));
const EVIDENCE = { ambiguous: 'more than one driver fits', handover: 'the car was handed to one driver', bracketed: 'the bookings either side name a driver, not certain',
  last_trip: 'only the last driver of the car is known, not certain', sole_custodian: 'one driver held the car, not certain' };

async function renderNext(root) {
  const p = panel('What the next run would do', 'Decided now. Nothing is written and nothing is sent.', 'msg-next');
  root.append(p.panel);
  const btns = el('div', 'chips');
  btns.innerHTML = PREVIEWS.map(([k, l]) => `<button type="button" class="chip" data-k="${k}">${l}</button>`).join(' ');
  const out = el('div', 'stack');
  out.dataset.msgOut = '';
  p.body.append(btns, out);
  const driver = { label: 'Driver', key: 'person', render: (x) => entity('driver', `p${x.person}`, x.name || 'name not on file') };
  let asked = 0;
  const run = async (k) => {
    /* The cash preview starts on its own, so a button can be pressed while it
       is still being worked out: only the last one asked for is drawn. */
    const mine = ++asked;
    btns.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-pressed', String(b.dataset.k === k)); });
    out.replaceChildren(); loading(out);
    let r;
    try { r = await api(`/api/sms/preview?kind=${k}`); } catch (e) {
      if (mine !== asked) return;
      out.replaceChildren(e?.name === 'WithheldError'
        ? closedBlock({ view: 'messages', cls: 'CT', title: 'The preview is not shown to your role', detail: e.message })
        : note(`The preview could not be run: ${e.message}`, 'err'));
      return;
    }
    if (mine !== asked) return;
    out.replaceChildren();
    if (r.off) { out.append(note('Switched off in Access → Settings: nothing would be sent.', 'warn')); return; }
    const rows = r.decisions || [];
    const list = (cols, id, noun) => foldRows(out, tableFrom(rows, cols, { sortable: true, sortId: id, cards: true }), { shown: 25, total: rows.length, noun, key: id });
    if (k === 'cash') {
      if (r.already) { out.append(note(`The run for ${day(r.day)} has already finished. Driver texts shows what it did.`, '')); return; }
      if (r.waiting || r.gaveUp) {
        out.append(note('card_sheet_to' in r
          ? `Nobody would be texted now: the card payments sheet ${r.card_sheet_to ? `runs to ${day(r.card_sheet_to)}` : 'has not been read'}, so the part paid by card cannot come off yet.`
          : `Nobody would be texted now: ${notComplete(r).join('; ') || 'yesterday is not complete yet'}.`, 'warn'));
        return;
      }
      out.append(el('p', 'cap', esc(`For ${day(r.day)}: ${countOf(r.people || 0, 'driver')} took cash. ${fmt((r.people || 0) - (r.held || 0))} would be texted, ${fmt(r.held || 0)} held back.`)));
      list([
        { label: 'Driver', key: 'person', render: (x) => entity('driver', `p${x.person}`, x.name || 'name not on file') },
        { label: 'Cash held by driver (yesterday), to hand in', key: 'amount', num: true, render: (x) => `${x.amount == null ? '<span class="ent-off">not shown to your role</span>'
          : `<a href="${href('driver', `p${x.person}`, 'money')}">${esc(money(x.amount))}</a>`}${x.channels?.length
          ? `<div class="dim">${esc(x.channels.map(channelName).join(' + '))}</div>` : ''}` },
        { label: 'Mobile used', key: 'to', render: (x) => (x.to ? `${esc(x.to)}<div class="dim">${whose(x.source)}</div>` : '<span class="ent-off">no number chosen</span>') },
        /* What the amount leaves out is a sentence, and a figure's column never
           wraps: at 390 px it pushed the page 200 px sideways. */
        { label: 'What would happen', key: 'hold', render: (x) => `${wouldCell(x)}${leftOutLine(x)}` },
      ], 'messages-next-cash', 'driver');
    } else if (k === 'target') {
      if (r.already) { out.append(note(`Today’s ${r.slot}:00 run has already finished. Driver texts shows what it did.`, '')); return; }
      if (r.held === 'no_target_curve') { out.append(note(r.why || 'No trips target for today.', 'warn')); return; }
      if (r.waiting || r.gaveUp) { out.append(note(`Nobody would be texted now: the last collection is ${r.lag_min} minutes old, over the 45 allowed.`, 'warn')); return; }
      const sk = r.skipped || {};
      out.append(el('p', 'cap', esc(`Target ${r.goal} trips. By ${r.clock} a usual day has ${Math.round((r.frac || 0) * 100)}% of its trips. `
        + `${countOf(r.active || 0, 'active driver')}: ${fmt(sk.on_pace || 0)} on pace, ${fmt(sk.goal_met || 0)} at the target, `
        + `${fmt(sk.not_started || 0)} not started, ${fmt(r.behind || 0)} behind; ${fmt((r.behind || 0) - (r.held || 0))} would be texted. `
        + `Busy areas: ${r.areas?.length ? r.areas.join(', ') : 'none named'}.`)));
      list([driver,
        { label: 'Trips so far', key: 'done', num: true, render: (x) => `${fmt(x.done)}<div class="dim">${esc(`about ${x.need_now} due by now`)}</div>` },
        { label: 'What it would say', key: 'text', render: (x) => esc(x.text || '') },
        { label: 'What would happen', key: 'hold', render: wouldCell },
      ], 'messages-next-target', 'driver');
    } else {
      if (r.error) { out.append(note(r.error, 'err')); return; }
      if (!rows.length) { out.append(note('No journey with no booking is waiting. Each is judged two hours after it ends.', '')); return; }
      out.append(el('p', 'cap', esc(`${countOf(r.candidates || 0, 'journey')} with no booking; ${fmt(r.skipped || 0)} already decided; ${fmt(r.held || 0)} would be held back.`)));
      list([
        { label: 'Car', key: 'plate', render: (x) => `${entity('vehicle', x.plate, x.plate)}<div class="dim">${esc(dtStr(x.started_at))}</div>` },
        { label: 'Journey', key: 'km', render: (x) => esc(x.from && x.to_place ? `${x.from} to ${x.to_place}, ${x.km} km` : `${x.km} km, a place with no readable name`) },
        { label: 'Driver', key: 'person', render: (x) => (x.person ? entity('driver', `p${x.person}`, x.name || 'name not on file') : `<span class="ent-off">${esc(EVIDENCE[x.tier] || 'nobody named')}</span>`) },
        { label: 'What would happen', key: 'hold', render: wouldCell },
      ], 'messages-next-trip', 'journey');
    }
  };
  btns.addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b) run(b.dataset.k); });
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Whether the real run will do this', fig: null, none: 'Not knowable now',
      why: 'The real run decides later, from the data that has arrived by then.' },
  ]);
  await run('cash');
}

export async function renderMessages(root, param, sub) {
  root.innerHTML = '';
  /* Not signed in: the API says no whatever the mode, so the page says why
     and offers the way in, rather than an error. */
  if (!who.signedIn || who.kind !== 'user') {
    const box = el('section', 'access-closed');
    box.innerHTML = `<p class="ac-eyebrow">Sign in to see this page</p><h2>SMS log</h2>
      <p class="ac-why">This page lists drivers’ mobile numbers and what was texted to each of them, so it opens only for someone signed in.</p>
      <p><button type="button" class="chip on">Sign in</button></p>`;
    box.querySelector('button').addEventListener('click', () => toSignIn());
    root.append(box);
    return;
  }
  /* A kept link to a staff code's list (#messages/log/reset_code) opens the
     tab those codes moved to. */
  const t = STAFF_KINDS.includes(sub) ? 'staff' : TABS.some((x) => x.id === param) ? param : 'log';
  root.append(tabBar(TABS, t, (id) => href('messages', id === 'log' ? null : id)));
  if (t === 'next') await renderNext(root);
  else await renderLog(root, t === 'log' && DRIVER_KINDS.includes(sub) ? sub : '', t === 'staff' || t === 'person' ? t : null);
  /* The rules stay this page's source line (as on #feeds: the shell would
     otherwise stamp "Built from Uber …", a count of bookings this page is not
     built from). */
  root.append(el('div', 'cap srcline', (t === 'person' ? [
    `<div><b>Written by a person:</b> a text somebody wrote and sent from <a href="${href('send-text')}">Send a text</a>, to one driver or to many. These are not counted among the automatic texts.</div>`,
  ] : t === 'staff' ? [
    '<div><b>Staff codes:</b> a six-digit code is sent to a staff account’s own mobile to set a password or to check the mobile. The code is never kept.</div>',
  ] : [
    '<div><b>Cash hand-in reminder:</b> from 05:00 Dubai, to each driver who took cash the day before. The amount is Uber’s own cash figure, Bolt’s price less the rider’s cash discount where Bolt’s order is held (at most the price where not), and the fare on the other platforms, less what card payments paid of them that day. Only more than AED 99 is asked for. A platform that did not collect, has no amount yet, or is a hotel account matched by name is left out and the rest is still sent. It is sent once Uber’s figures and the card payments sheet have the day, and given up at 20:00.</div>',
    '<div><b>Unbooked trip request:</b> for a journey with no booking, 4 km or more, no booking within 30 minutes, exactly one driver named (the last driver of the car counts) and both places with a readable name. The text never uses the word “unauthorized”. Found between 23:00 and 07:00, it waits until 07:00 and is checked again before it goes.</div>',
    '<div><b>Whose number:</b> Uber’s first, HR’s second. Never a number on two people’s records, never one of two different numbers, never a record that may be the same person as another.</div>',
    '<div><b>Stopping them:</b> Access → Settings has a switch for each type.</div>',
  ]).join('')));
  pageFoot({ colophon: t === 'next' ? ['A dry run', 'nothing written, nothing sent'] : ['The SMS log', t === 'staff' ? 'staff codes' : t === 'person' ? 'written by a person' : 'driver texts', rangeWords()] }, root);
}

/* ── what this page does not know ──────────────────────────────────────────
   Counted by the server over every text of the range, never over the rows that
   fitted the page. */
function absence(host, d, staff) {
  const c = d.counts || {}, left = Math.max(0, (d.total || 0) - (d.rows || []).length);
  const absHost = el('div');
  host.append(absHost);
  absenceBand(absHost, [
    { label: 'Messages not listed', fig: left ? countOf(left, 'message') : null, none: 'None left out',
      why: left ? `The page lists the newest ${fmt(LOG_LIMIT)}. The tiles count all of them.` : 'Every message of these days is in the list above.' },
    { label: 'Sent with no delivery report', hl: c.no_report > 0, fig: c.no_report ? `${fmt(c.no_report)} of ${fmt(c.sent)}` : null,
      none: c.sent ? 'Every one reported' : 'Nothing sent',
      why: c.sent ? 'Reports are asked for two days. Without one, a text is only known as accepted.' : 'No text was sent in these days.' },
    { label: 'SMS cost in AED', fig: null, none: c.cost > 0 ? `Provider’s total ${Number(c.cost).toFixed(3)}, no currency` : c.sent ? 'No charge reported' : 'Nothing sent',
      /* Three cases, three reasons: with nothing charged it still said "the
         provider reports a charge for each text". */
      why: c.cost > 0 ? 'The provider gives no currency with its charge, so it cannot be booked yet.'
        : c.sent ? 'The provider sent no charge for these texts.' : 'No text was sent in these days.' },
    ...(staff === 'staff' ? [{ label: 'What a staff code said', fig: null, none: 'Never kept',
      why: 'Only that a code went, and to which number, is recorded.' }] : []),
  ]);
}
