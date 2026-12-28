/* PAPERS DUE — who and what can legally work today, and what runs out next.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; mockup new-papers-due, 2026-12-25; the page was
   "Compliance" in app.js until then. Two readings, neither made here: every
   car's papers (/api/cars/papers, api/papers.js) and every driver's licence
   (/api/compliance/drivers).

   WHAT THE AUDIT OF 2026-12-20 FOUND, AND WHAT EACH BECAME.
     · "70 expired" was 13 cars and 57 people in one figure. Cars and drivers
       have a headline each, and are never added.
     · Of the 57, five had driven that week. Those lead; the rest are said to
       be not driving.
     · The registrations Uber marks EXPIRED with no date sorted last. They are
       the first list on the page.
     · "0d ago · drove this week" stood beside people nobody had seen in a year
       (api/server.js, sinceLast). No days is no days.
     · A date in a cell is words: "Expired 943 days ago (May 25, 2024)".
     · Every record a person holds was a small table inside one cell, for 120
       people. A row is one line now, and opens.
     · A driver's whole mobile number was printed for a reader who is not signed
       in. The last three digits are, until they sign in. The number itself is
       still in the answer the page is sent: who may read it is decided on the
       server and is not this page's to change.

   A PAPER NOBODY HAS RECORDED IS NOT AN EXPIRED PAPER. It is counted apart and
   stops no car. A date a source writes into an empty box (2026-01-01) is not a
   date either.

   RENEWED (RUN P9, 2026-12-28). HR's list comes about once a month, and a
   licence renewed the day after it stood here as expired until the next one.
   Who keeps HR's records types the new last day on the row, of a driver HR
   alone lists too, and the later of the two dates counts (people_ui.js,
   api/papers_of_people.js).

   SET ASIDE. A named person may say why a car or a driver works all the same,
   until a day. It leaves the count and stays on the page, with the reason. */
import { el, esc, fmt, countOf, panel, note, tableFrom, foldRows, entity, custodyAsOf, dateStr, sentence, pill,
  verdict, glance, glanceBand, absenceBand, pageFoot, sourceLabel, swatch } from './ui.js';
import { api, href } from './data.js';
import { monthYear, dubaiDay } from './tz.js';
import { answer } from './answers.js';
import { excelButton } from './listexcel.js';
import { hbars, gapBars } from './charts.js';
import { gated, levelOf, hides, NOT_SHOWN, withheldNow } from './access.js';
import { withheldSentence } from './access_model.js';
import { hrSays, mayKeepPapers, paperFrom, renewButton, renewedForm } from './people_ui.js';
import { dueHtml, dueWords, low, dayY, PAPER, paperForm, exceptionForm, undoForm, openUnder, mustRead, mayPaper, mayExcept, plainDays, whoName, today } from './car_ui.js';

const DAY = 864e5;
const ago = (n) => (n === 0 ? 'today' : `${countOf(n, 'day')} ago`);
const WEEK = 7;
/* The channels in the order every page lists them. */
const ORDER = ['uber', 'bolt', 'yango', 'hotel'];

/* A driver's days since the last booking, or null when nobody can say. */
const since = (p) => (p.days_since_last_trip != null ? Number(p.days_since_last_trip) : p.last_ever ? Math.floor((Date.now() - Date.parse(p.last_ever)) / DAY) : null);
const droveThisWeek = (p) => { const d = since(p); return d != null && d <= WEEK; };
/* The licence as the same words a car's paper is printed in. */
/* …for whoever is shown it. Everybody else has the state the server decided
   before it hid the date (api/driver_papers.js, 2026-12-28): Safety, Operations,
   the Dispatcher and Management read "Expired" and in how many days a paper
   runs out, with no date and no source; the other roles are told it is not
   shown to them. The page counted a hidden date as a good one until then. */
const datesShown = () => !gated() || (levelOf('DOC') === 'F' && levelOf('HR') === 'F');
const stand = (p, k = 'licence') => (k === 'licence' && datesShown() ? lic(p).state : p.papers?.[k]?.state ?? null);
const standWords = (x) => (!x ? NOT_SHOWN : x.state === 'expired' ? 'Expired' : x.state === 'soon' ? (x.days === 0 ? 'Runs out today' : `Runs out in ${countOf(x.days, 'day')}`) : x.state === 'ok' ? 'In date' : 'Not recorded');
const standHtml = (x) => { const w = esc(standWords(x)); return x?.state === 'expired' ? `<b style="color:var(--sem-neg)">${w}</b>` : x?.state === 'soon' ? `<b>${w}</b>` : `<span class="${x && x.state === 'ok' ? 'dim' : 'ent-off'}">${w}</span>`; };
const licHtml = (p) => (datesShown() ? dueHtml(lic(p)) : standHtml(p.papers?.licence));
const lic = (p) => ({ state: p.licence_status === 'expired' ? 'expired' : p.licence_status === 'expiring' ? 'soon' : p.licence_status === 'valid' ? 'ok' : 'none', to: p.licence_expires || null, days_left: p.days_left == null ? null : Number(p.days_left), by: whose(p) });
const whose = (p) => (p.licence_source === 'typed' ? 'typed here' : p.licence_source === 'hr' ? 'HR' : sourceLabel(p.soonest_account?.platform || p.platform));
/* The row of a driver, for the form: his record, or HR's number when no platform knows him. */
const renews = (p, prime, k = 'licence') => (!mayKeepPapers() || (p.person_id == null && !p.hr?.employee_id) ? '' : renewButton(`${p.person_id != null ? `data-person="${esc(p.person_id)}"` : `data-fleet="${esc(p.hr.fleet_id)}" data-emp="${esc(p.hr.employee_id)}"`} data-kind="${k === 'id_card' ? 'emirates_id' : k}" data-name="${esc(p.name)}"`, { prime }));
const lastDrove = (p) => { const d = since(p); return d == null && hides('BK') ? NOT_SHOWN : d == null ? (p.lifetime_trips === 0 ? 'has never taken a booking' : 'no booking we can match') : `${dayY(String(p.last_ever).slice(0, 10))}, ${ago(d)}`; };
const phoneHtml = (n) => (!n && hides('CT') ? `<span class="ent-off">${NOT_SHOWN}</span>` : !n ? '<span class="ent-off" title="no record of this driver carries a phone number">\u2014</span>' : gated() ? `<span class="plate">${esc(n)}</span>` : `<span class="dim" title="Sign in to see the whole number">\u2022\u2022\u2022 ${esc(String(n).slice(-3))}</span>`);

/* `saved`: drawn again after a save. The answers are then asked for with a
   method, so none comes from this browser's own copy: that one still had the old
   date, and the second drawing that corrected it took "what was saved" away. */
export async function renderPapersDue(root, _param = null, opts = null) {
  const saved = opts?.saved === true;   // the phone passes null for what it has not got, and a default takes only undefined
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root);
  tilesHost.append(note('Reading the papers of every car and every driver.'));
  const [due, drv] = await Promise.all([
    api('/api/cars/papers', ...(saved ? [{ method: 'GET' }] : [])).catch((e) => ({ _err: e, cars: [], counts: {}, licence_exceptions: [] })),
    api('/api/compliance/drivers', ...(saved ? [{ method: 'GET' }] : [])).catch((e) => ({ _err: e, people: [], people_totals: {}, totals: {} })),
  ]);
  if (!root.isConnected) return;
  const redraw = async (out) => { await renderPapersDue(root, null, { saved: true }); if (out?.sentence) { const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); n.scrollIntoView({ block: 'nearest' }); } };

  const warn = due.warn_days ?? 45;
  const excused = new Map((due.licence_exceptions || []).map((x) => [String(x.person_id), x]));
  /* Set aside is matched by the driver's own accounts where the reader is not
     shown which accounts are one person. */
  const byAcct = new Map((due.licence_exceptions || []).flatMap((x) => (x.accounts || []).map((a) => [a, x])));
  const excuse = (p) => (p.person_id != null && excused.get(String(p.person_id))) || (p.accounts || []).map((a) => byAcct.get(a.driver_ext_id)).find(Boolean) || null;
  const people = (drv.people || []).map((p) => ({ ...p, excused: excuse(p) }));
  const hid = people.length > 0 && people.every((p) => stand(p) == null);
  const byPerson = ['spine', 'spine-partial'].includes(drv.person_basis);
  const what = byPerson ? 'driver' : 'licence record';
  const expired = people.filter((p) => stand(p) === 'expired' && !p.excused);
  const drove = expired.filter(droveThisWeek); const idle = expired.filter((p) => !droveThisWeek(p));
  const soonD = people.filter((p) => stand(p) === 'soon' && !p.excused);
  const unknown = people.filter((p) => stand(p) === 'none');
  /* Who still drives is bookings: HR is not shown them. */
  const driveHid = !!hides('BK') && !people.some((p) => since(p) != null);
  const conflict = people.filter((p) => (p.conflicts || []).length);
  const stopped = due.cars.filter((c) => !c.may_work); const workedC = stopped.filter((c) => c.days_since != null && c.days_since <= WEEK);
  const soonC = due.cars.filter((c) => c.may_work && Object.values(c.papers).some((p) => p.state === 'soon' && !p.exception));
  const aside = [...due.cars.flatMap((c) => Object.values(c.papers).filter((p) => p.exception).map((p) => ({ id: p.exception.id, plate: c.plate, paper: p.label, until: p.exception.until, why: p.exception.why, by: p.exception.by }))),
    ...people.filter((p) => p.excused).map((p) => ({ id: p.excused.id, person: p, paper: 'Licence', until: p.excused.until, why: p.excused.why, by: p.excused.by }))];

  answer(root, 'compliance', { carsStopped: stopped.length, carsWorked: workedC.length, carsSoon: soonC.length, drove: hid || driveHid ? null : drove.length, dExpired: expired.length, dSoon: soonD.length, warn, byPerson, dHidden: hid, driveHid,
    dNoDate: unknown.length, pConflict: conflict.length, vErr: due._err || null, dErr: drv._err || null });

  /* ── the answer, and a headline for each of the two ─────────────────── */
  const bits = [due._err ? null : `${countOf(stopped.length, 'car')} cannot legally work today`,
    drv._err ? null : hid ? 'whether a driver\u2019s papers are in date is not shown to your role' : driveHid ? (expired.length ? `${countOf(expired.length, what)} ${expired.length === 1 ? 'has' : 'have'} an expired licence` : 'no driver licence has expired') : drove.length ? `${countOf(drove.length, what)} drove this week with an expired licence` : `no ${what} drove this week with an expired licence`].filter(Boolean);
  /* On a computer the answer above the page has said the count, so this line
     says what to do about it. The phone draws no answer line: it says both. */
  const who = [stopped.length ? 'cars' : null, drove.length ? 'drivers' : null].filter(Boolean).join(' and ');
  const act = who ? `These ${who} must not work until the paper is renewed. The lists below name them, the ones still working first.` : '';
  const claim = root.id === 'view' ? act : [bits.length ? `${bits.join(', and ')}.` : 'The papers could not be read.', act].filter(Boolean).join(' ');
  if (claim) verdict(vHost, { claim, tone: act ? 'bad' : null }); else vHost.remove();
  tilesHost.innerHTML = ''; tilesHost.className = '';
  const group = (name, err, tiles) => {
    tilesHost.append(el('h3', 'sub', esc(name)));
    if (err) { tilesHost.append(note(`These could not be read: ${err.message || 'no answer'}. Nothing is counted for them.`, 'err')); return; }
    const h = el('div'); tilesHost.append(h); glance(h, tiles);
  };
  const byHr = expired.filter((p) => p.licence_source === 'hr').length; const byHand = expired.filter((p) => p.licence_source === 'typed').length;
  const byWhom = `${fmt(byHr)} by HR, ${fmt(expired.length - byHr - byHand)} by a platform${byHand ? `, ${fmt(byHand)} typed here` : ''}`;
  const whoSays = datesShown() ? `: ${byWhom}` : '';
  group(byPerson ? 'Drivers' : 'Licence records', drv._err, hid ? [{ key: 'papers-drove', label: 'Drivers\u2019 papers', na: NOT_SHOWN, sub: withheldSentence('DOC').replace(/^Not shown to your role: [^.]*\. ?/, ''), hero: true }] : [
    driveHid ? { key: 'papers-expired', label: 'Expired licences', value: fmt(expired.length), sub: expired.length ? `${byWhom}. Who still drives is not shown to your role` : 'nobody', hero: true }
      : { key: 'papers-drove', label: 'Drove this week with an expired licence', value: fmt(drove.length), sub: drove.length ? 'they must not work now' : 'nobody', hero: true },
    driveHid ? null : { key: 'papers-idle', label: 'Expired, not driving', value: fmt(idle.length), sub: expired.length ? `of all ${fmt(expired.length)}${whoSays}` : 'nobody' },
    { key: 'papers-soon-d', label: 'Runs out in 45 days', value: fmt(soonD.length), sub: soonD.length ? 'renew before the day' : 'none' },
    { key: 'papers-nodate-d', label: 'No date we can check', value: fmt(unknown.length), sub: 'not counted as expired' },
    datesShown() ? { key: 'papers-conflict', label: 'Records that disagree', value: fmt(conflict.length), sub: conflict.length ? 'two records of one driver differ' : 'none' } : null].filter(Boolean));
  const none = (k) => due.counts?.by_kind?.find((x) => x.kind === k)?.none ?? 0;
  group('Cars', due._err, [
    { key: 'papers-cars', label: 'Cannot legally work today', value: fmt(stopped.length), sub: stopped.length ? 'a paper is past its date' : 'every date we hold is good', hero: true },
    { key: 'papers-cars-worked', label: 'Of these, worked this week', value: fmt(workedC.length), sub: workedC.length ? 'take them off the road first' : 'none' },
    { key: 'papers-soon-c', label: `Runs out in ${warn} days`, value: fmt(soonC.length), sub: soonC.length ? 'start the renewal' : 'none' },
    { key: 'papers-aside', label: 'Set aside with a reason', value: fmt(aside.filter((x) => x.plate).length), sub: 'not counted until that day' },
    { key: 'papers-noins', label: 'No insurance date held', value: fmt(none('insurance')), sub: `of ${countOf(due.cars.length, 'car')}` }]);
  const row = el('div', 'btnrow'); const copy = el('button', 'btn', 'Copy the list'); copy.type = 'button'; const says = el('span', 'dim'); says.setAttribute('role', 'status'); says.dataset.fx = 'keep';
  copy.onclick = async () => { try { await navigator.clipboard.writeText(listText({ stopped, drove: hid || driveHid ? null : drove, soonC, soonD, warn })); says.textContent = 'Copied. Nothing was sent to anybody.'; } catch { says.textContent = 'This browser did not allow copying.'; } };
  row.append(copy, says); band.append(row);
  excelButton(band, { list: 'papers-due', root, panels: ['papers-past', 'papers-drivers', 'papers-next', 'papers-aside'], said: `Warned ${countOf(warn, 'day')} before a car\u2019s paper runs out` });
  if (!due._err) band.append(mustRead(`The warning starts ${countOf(warn, 'day')} before a car\u2019s paper runs out${due.warn_by === 'starting value' ? ', a starting value nobody has confirmed yet' : due.warn_by ? `, set by ${esc(whoName(due.warn_by))} on ${esc(dayY(due.warn_since))}` : ''}. <a class="lnk" href="${href('record-car', 'settings')}">Change it</a>. We hold the registration from Uber; insurance and the RTA permit are known only once somebody records them.`, 'cap'));

  /* ── what to stop today ─────────────────────────────────────────────── */
  const carActs = (c, p) => [mayPaper() && c.id != null ? `<button type="button" class="btn g-act primary" data-do="renew" data-plate="${esc(c.plate)}" data-kind="${esc(p.kind)}">Record a renewal</button>` : '',
    mayExcept() && c.id != null ? `<button type="button" class="btn g-act" data-do="aside" data-plate="${esc(c.plate)}" data-kind="${esc(p.kind)}">Set aside</button>` : ''].join('');
  const carName = (c) => `${entity('vehicle', c.plate, c.plate)}${c.name ? `<div class="dim" data-fx="keep">${esc(c.name)}</div>` : ''}`;
  const lastDriver = (c) => (c.last_driver ? `${custodyAsOf({ name: c.last_driver, id: c.last_driver_ext_id, day: c.last_booking })}${c.days_since > 14 ? ` <span class="dim">no trips since ${esc(dayY(c.last_booking))}</span>` : ''}` : '<span class="ent-off">nobody on record</span>');
  if (!due._err) {
    const A = panel('Cars past their date', 'The cars that worked this week first', 'papers-past'); root.append(A.panel);
    const list = stopped.flatMap((c) => Object.values(c.papers).filter((p) => p.state === 'expired' && !p.exception).map((p) => ({ c, p, key: `${c.plate}|${p.kind}`, plate: c.plate, ago: p.days_left == null ? null : -p.days_left, last: c.last_booking })));
    list.sort((a, b) => (a.c.days_since ?? 1e9) - (b.c.days_since ?? 1e9) || (a.plate < b.plate ? -1 : 1));
    if (!list.length) A.body.append(note('No car we have a date for is past it.', 'ok'));
    else {
      const t = tableFrom(list, [
        { label: 'Car', key: 'plate', render: (r) => carName(r.c) },
        { label: 'Paper', key: 'paper', render: (r) => esc(r.p.label) },
        { label: 'Ran out', key: 'ago', render: (r) => dueHtml(r.p) },
        { label: 'Worked since?', key: 'last', render: (r) => (r.last == null ? 'No booking on record' : r.p.to && r.last <= r.p.to ? `No, last on ${esc(dayY(r.last))}` : r.c.days_since <= WEEK ? `<b>Yes, last on ${esc(dayY(r.last))}</b>` : `Last on ${esc(dayY(r.last))}`) },
        { label: 'Last driver', key: 'driver', render: (r) => lastDriver(r.c) },
        { label: 'Action', render: (r) => `<div class="g-acts">${carActs(r.c, r.p) || '<span class="g-none">nothing to do</span>'}</div>` },
      ], { cards: true, cardLead: 'plate', sortable: true, sortId: 'papers-past' });
      wire(t, redraw); foldRows(A.body, t, { shown: 20, total: list.length, noun: 'car', key: 'papers-past' });
    }
  }
  if (!drv._err) {
    const B = panel(byPerson ? 'Drivers with an expired licence' : 'Expired licence records', 'The ones who drove this week first', 'papers-drivers'); root.append(B.panel);
    const list = [...expired].sort((a, b) => (since(a) ?? 1e9) - (since(b) ?? 1e9) || Number(a.days_left) - Number(b.days_left));
    if (hid) B.body.append(note(withheldSentence('DOC')));
    else if (!list.length) B.body.append(note('Nobody on this list holds an expired licence.', 'ok'));
    else {
      const t = tableFrom(list, [
        { label: 'Driver', key: 'name', render: (p) => entity('driver', p.driver_ext_id, p.name) },
        { label: 'Licence', key: 'days_left', sortValue: (p) => Number(p.days_left), render: licHtml },
        ...(datesShown() ? [{ label: 'Whose date', key: 'src', render: (p) => dateFrom(p) }] : []),
        { label: 'Last booking', key: 'last', sortValue: (p) => since(p), render: (p) => (droveThisWeek(p) ? `<b>${esc(lastDrove(p))}</b>` : esc(lastDrove(p))) + byName(p) },
        { label: 'Car', key: 'car', render: (p) => (p.vehicle?.plate ? entity('vehicle', p.vehicle.plate, p.vehicle.plate) : '<span class="ent-off">none on record</span>') },
        { label: 'Phone', key: 'phone', render: (p) => phoneHtml(p.phone) },
        { label: 'Action', render: (p) => `<div class="g-acts">${renews(p, true) + (mayExcept() && p.person_id != null ? `<button type="button" class="btn g-act" data-do="aside" data-person="${esc(p.person_id)}" data-name="${esc(p.name)}">Set aside</button>` : '') || '<span class="g-none">nothing to do here</span>'}</div>` },
      ], { cards: true, cardLead: 'name', sortable: true, sortId: 'papers-drivers' });
      wire(t, redraw); foldRows(B.body, t, { shown: 12, total: list.length, noun: what, key: 'papers-drivers' });
      const when = [[(d) => d != null && d <= 7, 'this week'], [(d) => d != null && d > 7 && d <= 30, 'in the 30 days before'], [(d) => d != null && d > 30 && d <= 90, 'in the 90 days before'], [(d) => d != null && d > 90, 'longer ago']]
        .map(([f, w]) => [list.filter((p) => f(since(p))).length, w]).filter(([n]) => n).map(([n, w]) => `${fmt(n)} ${w}`);
      const never = list.filter((p) => since(p) == null).length;
      if (!datesShown()) B.body.append(mustRead(`${driveHid ? '' : `Last booking: ${[...when, never ? `${fmt(never)} with none we can match` : null].filter(Boolean).join(', ')}. `}HR holds the dates and records a renewal.`, 'cap'));
      else B.body.append(mustRead(`${byPerson && drv.totals?.expired ? `${countOf(list.length, 'driver')}, ${countOf(drv.totals.expired, 'licence record')} past ${drv.totals.expired === 1 ? 'its' : 'their'} date. ` : ''}${driveHid ? '' : `Last booking: ${[...when, never ? `${fmt(never)} with none we can match` : null].filter(Boolean).join(', ')}. `}${drv.hr_roster ? `HR\u2019s list of ${esc(dateStr(drv.hr_roster.export_date))} decides wherever it has a date. ` : ''}${mayKeepPapers() ? 'Press Renewed to type the last day of a new one' : 'HR types the last day of a renewed one'}: the later date counts. <a class="lnk" href="${href('hr-roster')}">HR documents</a> counts only the drivers on HR\u2019s list, so its number is smaller.`, 'cap'));
    }
  }

  /* ── what runs out next, cars and drivers on one list ───────────────── */
  {
    const C = panel(`Runs out in the next ${warn} days`, 'The nearest day first. Drivers are always warned 45 days before', 'papers-next'); root.append(C.panel);
    const list = [...soonC.flatMap((c) => Object.values(c.papers).filter((p) => p.state === 'soon' && !p.exception).map((p) => ({ who: carName(c), name: c.plate, paper: p.label, p, left: p.days_left, act: carActs(c, p) }))),
      ...driverSoon(people).map(({ p, k, days }) => ({ who: entity('driver', p.driver_ext_id, p.name), name: p.name, paper: DPAPER[k], p: k === 'licence' && datesShown() ? lic(p) : { state: 'soon', to: datesShown() ? p.hr?.documents?.[k === 'id_card' ? 'emirates_id' : k]?.expires || null : null, by: datesShown() ? 'HR' : null }, left: days, act: renews(p, false, k) }))].sort((a, b) => a.left - b.left);
    if (hid) C.body.append(note(`The cars only. ${withheldSentence('DOC')}`));
    if (!list.length) C.body.append(note(hid ? 'No car paper we hold a date for runs out in that time.' : 'Nothing we hold a date for runs out in that time.', 'ok'));
    else {
      const t = tableFrom(list, [
        { label: 'Car or driver', key: 'name', render: (r) => r.who }, { label: 'Paper', key: 'paper' },
        { label: 'Runs out', key: 'to', sortValue: (r) => r.p.to, render: (r) => (r.p.to ? esc(dayY(r.p.to)) : `<span class="ent-off">day not shown to your role</span>`) },
        { label: 'Days left', key: 'left', num: true, render: (r) => (r.left <= 7 ? `<b>${r.left === 0 ? 'today' : fmt(r.left)}</b>` : fmt(r.left)) },
        { label: 'Date from', key: 'by', render: (r) => esc(r.p.by || '') },
        { label: 'Action', render: (r) => `<div class="g-acts">${r.act || '<span class="g-none">nothing to do here</span>'}</div>` },
      ], { cards: true, cardLead: 'name', sortable: true, sortId: 'papers-next' });
      wire(t, redraw); foldRows(C.body, t, { shown: 12, total: list.length, noun: 'paper', key: 'papers-next' });
    }
  }
  if (aside.length) {
    const D = panel('Set aside with a reason', 'Not counted above until the day shown', 'papers-aside'); root.append(D.panel);
    const t = tableFrom(aside, [{ label: 'Car or driver', key: 'plate', render: (r) => (r.plate ? entity('vehicle', r.plate, r.plate) : entity('driver', r.person.driver_ext_id, r.person.name)) }, { label: 'Paper', key: 'paper' }, { label: 'Until', key: 'until', render: (r) => esc(dayY(r.until)) }, { label: 'Why', key: 'why' }, { label: 'By', key: 'by', render: (r) => esc(whoName(r.by)) },
      { label: 'Action', render: (r) => (mayExcept() ? `<button type="button" class="btn g-act" data-do="undo" data-id="${r.id}">Take it back</button>` : '') }], { cards: true, cardLead: 'plate' });
    wire(t, redraw); D.body.append(t);
  }

  /* ── everything we hold ─────────────────────────────────────────────── */
  if (!due._err) allCars(root, due, carName, lastDriver);
  if (!drv._err && !hid) paperCounts(root, drv, byPerson);
  if (!drv._err && datesShown()) { allPeople(root, people, drv, byPerson); licenceDates(root, people); byPlatform(root, people, drv); }
  else if (!drv._err && !hid) everyDriver(root, people);
  if (!due._err) byMonth(root, due);
  known(root, { due, drv, byPerson, unknown, people, hid });
  pageFoot({ basis: 'A car\u2019s paper: the date somebody recorded, the platform\u2019s own date, or the days a premium covers, whichever is latest. A driver\u2019s licence: the later of HR\u2019s date and one typed here, otherwise the soonest date on any platform.' }, root);
}

/* Whose date it is, and the other one when the two differ. */
function dateFrom(p) {
  const d = p.licence_disagreement;
  if (p.licence_source === 'typed') { const t = { expires: p.licence_expires, source: 'typed', typed: p.licence_typed, hr_expires: p.licence_typed.hr_expires, hr_disagrees: p.licence_typed.hr_disagrees }; return `${esc(cap(paperFrom(t)))}${hrSays(t) ? `<div class="dim" data-fx="keep">${esc(hrSays(t))}</div>` : ''}`; }
  return `${esc(p.licence_source === 'hr' ? 'HR\u2019s date' : `${whose(p)}\u2019s date`)}${d ? `<div class="dim" data-fx="keep">${esc(sourceLabel(d.platform))} says ${esc(dateStr(d.platform_expires))}</div>` : ''}`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const byName = (p) => (p.activity_by_name && p.last_ever ? '<div class="dim" data-fx="keep">matched by name, not by platform id</div>' : '');

function wire(t, redraw) {
  t.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-do]'); if (!b) return; const D = b.dataset;
    if (!['renew', 'renewed', 'aside', 'undo'].includes(D.do)) return;
    if (D.do === 'renewed') { openUnder(t, b, (host, cancel) => renewedForm(host, { title: `Renewed paper of ${D.name}`, who: D.person ? { person_id: Number(D.person) } : { fleet_id: D.fleet, employee_id: D.emp }, kind: D.kind, done: redraw, cancel })); return; }
    openUnder(t, b, (host, cancel) => (D.do === 'renew' ? paperForm(host, { title: `${PAPER[D.kind]} of ${D.plate}`, plate: D.plate, kind: D.kind, done: redraw, cancel })
      : D.do === 'aside' ? exceptionForm(host, { title: D.person ? `${D.name}: licence set aside` : `${PAPER[D.kind]} of ${D.plate}: set aside`, plate: D.plate, kind: D.kind, person_id: D.person || null, done: redraw, cancel })
        : undoForm(host, { title: 'Take the exception back', what: 'exception', id: Number(D.id), done: redraw, cancel })));
  });
}
/* Plain lines a person can paste into a message. No phone numbers. */
function listText({ stopped, drove, soonC, soonD, warn }) {
  const l = [`Papers due, ${dayY(today())}`, '', `Cars that cannot legally work today: ${stopped.length}`];
  for (const c of stopped) for (const p of Object.values(c.papers)) if (p.state === 'expired' && !p.exception) l.push(`- ${c.plate}: ${low(p.label)}, ${low(dueWords(p))}`);
  l.push('', drove == null ? 'Drivers\u2019 papers: not shown to this role.' : `Drivers who drove this week with an expired licence: ${drove.length}`); for (const p of drove || []) l.push(`- ${p.name}: ${low(datesShown() ? dueWords(lic(p)) : standWords(p.papers?.licence))}`);
  l.push('', `Runs out in the next ${warn} days:`); for (const c of soonC) for (const p of Object.values(c.papers)) if (p.state === 'soon' && !p.exception) l.push(`- ${c.plate}: ${low(p.label)}, ${dayY(p.to)}`); for (const p of soonD) l.push(`- ${p.name}: licence, ${datesShown() ? dayY(p.licence_expires) : low(standWords(p.papers?.licence))}`);
  return l.join('\n');
}

/* Every paper of a driver, by where it stands: the cars' own table, for people.
   One count, the server's, whoever reads it (2026-12-28). */
const DPAPER = { licence: 'Driving licence', id_card: 'Emirates ID', visa: 'Visa', passport: 'Passport', rta_permit: 'RTA driver permit' };
const driverSoon = (people) => people.filter((p) => !p.excused).flatMap((p) => Object.keys(DPAPER).filter((k) => stand(p, k) === 'soon')
  .map((k) => ({ p, k, days: k === 'licence' && datesShown() ? Number(p.days_left) : p.papers[k].days })));
function paperCounts(root, drv, byPerson) {
  if (!(drv.papers_by_kind || []).length) return;
  const P = panel('Drivers\u2019 papers, by kind', byPerson ? 'How many drivers stand where. A paper nobody recorded is not an expired one' : 'How many records stand where. A paper nobody recorded is not an expired one', 'papers-drivers-kinds'); root.append(P.panel);
  P.body.append(tableFrom(drv.papers_by_kind, [{ label: 'Paper', key: 'label' }, { label: 'Expired', key: 'expired', num: true }, { label: `Runs out in ${drv.papers_warn_days ?? 45} days`, key: 'soon', num: true }, { label: 'Later than that', key: 'ok', num: true }, { label: 'Not recorded', key: 'none', num: true }], { compact: true }));
}
/* The same list for the roles that act on it and are not shown the dates. */
function everyDriver(root, people) {
  const P = panel('Every driver and their papers', 'Where each paper stands. HR holds the dates and the numbers', 'compliance-people'); root.append(P.panel);
  const order = { expired: 0, soon: 1, ok: 2, none: 3 }; const worst = (p) => Math.min(...Object.keys(DPAPER).map((k) => order[stand(p, k)] ?? 4));
  const list = [...people].sort((a, b) => worst(a) - worst(b) || (order[stand(a)] - order[stand(b)]) || String(a.name).localeCompare(String(b.name)));
  const t = tableFrom(list, [{ label: 'Driver', key: 'name', render: (p) => entity('driver', p.driver_ext_id, p.name) },
    ...Object.entries(DPAPER).map(([k, label]) => ({ label, key: k, sortValue: (p) => (p.papers?.[k] ? order[p.papers[k].state] * 100 + (p.papers[k].days ?? 0) : null), render: (p) => `${standHtml(p.papers?.[k])}${k === 'licence' && p.excused ? `<div class="dim" data-fx="keep">set aside until ${esc(dayY(p.excused.until))}</div>` : ''}` })),
    { label: 'Last booking', key: 'last', sortValue: (p) => since(p), render: (p) => esc(lastDrove(p)) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'papers-people' });
  foldRows(P.body, t, { shown: 12, total: list.length, noun: 'driver', key: 'papers-people' });
}

function allCars(root, due, carName, lastDriver) {
  const P = panel('Every car and its papers', 'Registration, insurance and the RTA permit, as each is held', 'papers-cars-all'); root.append(P.panel);
  P.body.append(tableFrom(due.counts.by_kind, [{ label: 'Paper', key: 'label' }, { label: 'Past its date', key: 'expired', num: true }, { label: `Runs out in ${due.warn_days} days`, key: 'soon', num: true }, { label: 'Later than that', key: 'ok', num: true }, { label: 'Not recorded', key: 'none', num: true }], { compact: true }));
  if (!due.cars.length) return;
  const worst = (c) => Math.min(...Object.values(c.papers).map((p) => (p.state === 'expired' ? -1e6 + (p.days_left ?? -1e6) : p.days_left ?? 1e6)));
  const cell = (k) => (c) => { const p = c.papers[k]; return `${dueHtml(p)}${p.exception ? `<div class="dim" data-fx="keep">set aside until ${esc(dayY(p.exception.until))}</div>` : ''}${p.differs ? `<div class="dim" data-fx="keep">${esc(p.differs)}</div>` : p.by && p.to ? `<div class="dim" data-fx="keep">from ${esc(p.by)}</div>` : ''}`; };
  const t = tableFrom([...due.cars].sort((a, b) => worst(a) - worst(b)), [
    { label: 'Car', key: 'plate', render: carName },
    ...Object.entries(PAPER).map(([k, label]) => ({ label, key: k, sortValue: (c) => c.papers[k].days_left ?? (c.papers[k].state === 'expired' ? -1e6 : null), render: cell(k) })),
    { label: 'Last booking', key: 'last_booking', render: (c) => (c.last_booking ? esc(dayY(c.last_booking)) : '<span class="ent-off">none on record</span>') },
    { label: 'Last driver', key: 'last_driver', render: lastDriver },
  ], { cards: true, cardLead: 'plate', sortable: true, sortId: 'papers-cars-all' });
  foldRows(P.body, t, { shown: 12, total: due.cars.length, noun: 'car', key: 'papers-cars-all' });
}

/* One line a person; every record of theirs, with its own documents, opens. */
function allPeople(root, people, drv, byPerson) {
  const P = panel(byPerson ? 'Driver licences, by person' : 'Driver licences, by record', byPerson ? 'One row per person. Open a row for every record they hold' : 'One row per platform record. These could not be joined into drivers', 'compliance-people'); root.append(P.panel);
  if (!people.length) { P.body.append(note('No driver licence date has been collected yet. The hotel channel, Yango and HR give them; Uber does not.')); return; }
  const list = people.slice(0, 120); const hidden = new Set(drv.identity_withheld || []);
  const eid = (p) => (p.hr?.documents?.emirates_id?.number_on_file || (p.accounts || []).some((a) => a.emirates_id || (a.identity_held || []).includes('emirates_id')) ? 'Yes' : 'No');
  const docsOf = (p) => p.hr?.documents || p.typed_documents || null;
  const worst = (p) => { if (!docsOf(p)) return null; const l = Object.entries(docsOf(p)).filter(([, d]) => d.days_left != null).sort((a, b) => a[1].days_left - b[1].days_left)[0]; return l ? { name: HRDOC[l[0]], ...l[1] } : { name: null }; };
  const t = tableFrom(list, [
    { label: 'Driver', key: 'name', render: (p) => `${entity('driver', p.driver_ext_id, p.name)}<div class="dim" data-fx="keep">${esc(p.hr_only ? 'on HR\u2019s list only, no platform record matched' : !p.person_placed ? 'one record, not joined to a driver yet' : p.account_count > 1 ? `${countOf(p.account_count, 'record')}: ${p.platforms.map(sourceLabel).join(', ')}` : p.platforms.map(sourceLabel).join(', '))}</div>` },
    { label: 'Licence', key: 'days_left', sortValue: (p) => (p.licence_status === 'unknown' ? null : Number(p.days_left)), render: (p) => (p.licence_status === 'unknown' ? `<span class="ent-off" title="${esc(p.licence_unknown_reason || 'no record of theirs carries a date')}">cannot be checked</span>` : `${dueHtml(lic(p))}<div class="dim" data-fx="keep">${dateFrom(p)}</div>`) },
    { label: 'Emirates ID on file', key: 'eid', render: eid },
    { label: 'HR documents', key: 'hr', sortValue: (p) => worst(p)?.days_left ?? null, render: (p) => { const w = worst(p); return !w ? '<span class="ent-off">not on HR\u2019s list</span>' : !w.name ? '<span class="ent-off">no dates</span>' : `${esc(w.name)}: ${dueHtml({ state: w.days_left < 0 ? 'expired' : w.days_left <= 45 ? 'soon' : 'ok', to: w.expires, days_left: w.days_left, by: 'HR' }, { short: true })}`; } },
    { label: 'Last booking', key: 'last_ever', sortValue: (p) => since(p), render: (p) => esc(lastDrove(p)) + (p.lifetime_trips ? `<div class="dim" data-fx="keep">${countOf(p.lifetime_trips, 'trip')} in all</div>` : '') + byName(p) },
    { label: 'Platform account status', key: 'state', render: (p) => (p.state ? `${esc(sentence(p.state))}${p.suspension_reason ? `<div class="dim">${esc(String(p.suspension_reason).slice(0, 90))}</div>` : ''}` : '<span class="ent-off">none given</span>') },
    { label: 'Car', key: 'car', sortValue: (p) => p.vehicle?.plate || null, render: (p) => (p.vehicle?.plate ? `${entity('vehicle', p.vehicle.plate, p.vehicle.plate)}${p.vehicle.day ? `<div class="dim" data-fx="keep">on ${esc(dayY(String(p.vehicle.day).slice(0, 10)))}</div>` : ''}` : '<span class="ent-off">none on record</span>') },
    { label: 'Phone', key: 'phone', render: (p) => phoneHtml(p.phone) },
    { label: 'Records', key: 'open', render: (p) => `${(p.conflicts || []).length ? `<div>${(p.conflicts || []).map((c) => pill(`${WORD[c.field] || c.field} differs`, 'warn')).join(' ')}</div>` : ''}<button type="button" class="btn g-act" data-do="open" data-i="${people.indexOf(p)}">Open</button>` },
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'licences' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do="open"]'); if (!b) return; openUnder(t, b, (host) => host.append(recordsOf(people[Number(b.dataset.i)], drv, hidden))); });
  foldRows(P.body, t, { shown: 12, total: list.length, noun: byPerson ? 'person' : 'record', key: 'compl-drv' });
  P.body.append(el('p', 'cap', `Showing ${fmt(list.length)} of ${countOf(people.length, byPerson ? 'person' : 'record', byPerson ? 'people' : 'records')}${byPerson ? `, holding ${countOf(drv.people_totals?.accounts ?? 0, 'platform record')} between them` : ''}, the soonest date first.`));
}
const HRDOC = { passport: 'Passport', emirates_id: 'Emirates ID', licence: 'Licence', visa: 'Visa', rta_permit: 'RTA driver permit' };
const WORD = { licence_no: 'licence number', emirates_id: 'identity number', licence_expires: 'expiry date' };
function recordsOf(p, drv, hidden) {
  const box = el('div', 'papers-records'); const ph = drv.placeholder_date;
  const num = (a, k) => (a[k] ? esc(a[k]) : hidden.has(k) && (a.identity_held || []).includes(k) ? '<span class="dim">on file, sign in to see it</span>' : '<span class="ent-off">not given</span>');
  if ((p.accounts || []).length) box.append(tableFrom(p.accounts, [
    { label: 'Platform', key: 'platform', render: (a) => `<span class="pchip">${swatch(a.platform)}${esc(sourceLabel(a.platform))}</span>` }, { label: 'Record', key: 'full_name', render: (a) => entity('driver', a.driver_ext_id, a.full_name || a.driver_ext_id) },
    { label: 'Licence runs out', key: 'licence_expires', render: (a) => { const d = String(a.licence_expires || '').slice(0, 10); return !d ? '<span class="ent-off">no date given</span>' : ph && d === ph ? '<span class="ent-off">never filled in</span>' : dueHtml({ state: a.days_left < 0 ? 'expired' : a.days_left <= 45 ? 'soon' : 'ok', to: d, days_left: Number(a.days_left) }); } },
    { label: 'Licence number', key: 'licence_no', render: (a) => (a.licence_no_placeholder ? '<span class="ent-off">never filled in</span>' : num(a, 'licence_no')) }, { label: 'Emirates ID', key: 'emirates_id', render: (a) => num(a, 'emirates_id') }], { compact: true, cards: true, cardLead: 'platform' }));
  if (p.hr) box.append(el('p', 'sub', `HR\u2019s list, employee ${esc(p.hr.employee_id)}${p.hr.hr_compliance_status ? `, HR calls it ${esc(String(p.hr.hr_compliance_status).toLowerCase())}` : ''}`), tableFrom(Object.entries(HRDOC).map(([k, label]) => ({ label, ...(p.hr.documents[k] || {}) })), [{ label: 'Document', key: 'label' }, { label: 'Runs out', key: 'expires', render: (d) => (d.days_left == null ? `<span class="ent-off">${esc(d.absent_reason || 'no date')}</span>` : dueHtml({ state: d.days_left < 0 ? 'expired' : d.days_left <= 45 ? 'soon' : 'ok', to: d.expires, days_left: d.days_left })) }, { label: 'Number on file', key: 'number_on_file', render: (d) => (d.number_on_file == null ? '\u2014' : d.number_on_file ? 'Yes' : 'No') }], { compact: true }));
  if (!p.hr && p.typed_documents) box.append(el('p', 'sub', 'Typed here, not on HR\u2019s list'), tableFrom(Object.entries(HRDOC).filter(([k]) => p.typed_documents[k]?.expires).map(([k, label]) => ({ label, ...p.typed_documents[k] })), [{ label: 'Document', key: 'label' }, { label: 'Runs out', key: 'expires', render: (d) => dueHtml({ state: d.days_left < 0 ? 'expired' : d.days_left <= 45 ? 'soon' : 'ok', to: d.expires, days_left: d.days_left }) }, { label: 'Date from', key: 'source', render: (d) => esc(paperFrom(d)) }], { compact: true }));
  for (const c of p.conflicts || []) box.append(note(`The ${WORD[c.field] || c.field} differs between ${countOf(c.accounts.length, 'record')} of this driver: a filing error, or two people joined by mistake.`, 'warn'));
  return box;
}

function licenceDates(root, people) {
  const P = panel('Licence dates, past and to come', 'Drivers with a date that can be checked, by how far it is from today', 'compl-dates'); root.append(P.panel);
  const ok = people.filter((x) => x.licence_status !== 'unknown' && x.days_left != null).map((x) => Number(x.days_left));
  if (!ok.length) { P.body.append(note('Nobody on this list has a licence date that can be checked.')); return; }
  const draw = (name, B, color) => { P.body.append(el('h4', 'sub', name)); const box = el('div'); P.body.append(box); hbars(box, B.map(([label, lo, hi]) => ({ label, n: ok.filter((d) => d >= lo && d < hi).length })), { signed: false, color }); };
  draw('Already expired', [['over a year ago', -Infinity, -365], ['3 to 12 months ago', -365, -90], ['in the last 90 days', -90, 0]], '--mk-neg');
  draw('Still to come', [['within 45 days', 0, 46], ['46 days to 6 months', 46, 183], ['6 to 12 months', 183, 366], ['over a year away', 366, Infinity]], '--mk-fill');
  P.body.append(el('p', 'cap', `${countOf(ok.length, 'person', 'people')} with a date that can be checked.`));
}
function byPlatform(root, people, drv) {
  const P = panel('Licence records, by platform', 'Records, not people: a driver can hold several', 'compl-chan'); root.append(P.panel);
  const by = new Map(); const ph = drv.placeholder_date;
  for (const x of people) for (const a of x.accounts || []) {
    const k = String(a.platform || '').toLowerCase(); const r = by.get(k) || { platform: k, records: 0, dated: 0, def: 0, none: 0, lic: 0, eid: 0 }; const d = String(a.licence_expires || '').slice(0, 10); const held = a.identity_held || [];
    r.records += 1; if (!d) r.none += 1; else if (ph && d === ph) r.def += 1; else r.dated += 1; if (a.licence_no || held.includes('licence_no')) r.lic += 1; if (a.emirates_id || held.includes('emirates_id')) r.eid += 1; by.set(k, r);
  }
  const rows = [...by.values()].sort((a, b) => (ORDER.indexOf(a.platform) + 1 || 99) - (ORDER.indexOf(b.platform) + 1 || 99));
  if (!rows.length) { P.body.append(note('No platform sent a licence record.')); return; }
  P.body.append(tableFrom(rows, [{ label: 'Platform', key: 'platform', render: (r) => `<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>` }, { label: 'Records', key: 'records', num: true }, { label: 'Real expiry', key: 'dated', num: true }, { label: `Date filled in by the platform${ph ? ` (${dateStr(ph)})` : ''}, not real`, key: 'def', num: true }, { label: 'No date', key: 'none', num: true }, { label: 'Licence number held', key: 'lic', num: true }, { label: 'Emirates ID held', key: 'eid', num: true }], { compact: true }));
}
function byMonth(root, due) {
  const P = panel('Car papers, by the month they run out', 'Every dated paper of every car', 'compl-months'); root.append(P.panel);
  const ms = due.cars.flatMap((c) => Object.values(c.papers)).map((p) => (p.to || '').slice(0, 7)).filter(Boolean).sort();
  if (!ms.length) { P.body.append(note('No car paper carries a date.')); return; }
  const cur = dubaiDay(new Date()).slice(0, 7); const n = new Map(); for (const m of ms) n.set(m, (n.get(m) || 0) + 1);
  const series = []; let [y, k] = ms[0].split('-').map(Number);
  for (let i = 0; i < 120; i += 1) { const m = `${y}-${String(k).padStart(2, '0')}`; series.push({ m, label: monthYear(m, { short: true }), n: n.get(m) || 0, partial: m === cur }); if (m >= ms.at(-1)) break; k += 1; if (k > 12) { k = 1; y += 1; } }
  const box = el('div'); P.body.append(box); gapBars(box, series, { x: 'label', y: 'n', label: 'papers running out', inProgress: false, aria: 'Car papers by the month they run out' });
  P.body.append(el('p', 'cap', `Over ${countOf(ms.length, 'paper')} with a date.${series.some((s) => s.partial) ? ' This month is drawn as unfinished.' : ''}`));
}
function known(root, { due, drv, byPerson, unknown, hid }) {
  const n = (k) => due.counts?.by_kind?.find((x) => x.kind === k)?.none ?? 0; const cars = due.cars.length;
  absenceBand(root, [
    due._err ? null : { label: 'Insurance and RTA permits', fig: `${countOf(Math.max(n('insurance'), n('rta_permit')), 'car')}`, why: `No date is recorded for insurance on ${fmt(n('insurance'))} of ${countOf(cars, 'car')}, or for the RTA permit on ${fmt(n('rta_permit'))}. No platform sends either one. Record them one by one, or all at once from a spreadsheet, on <a class="lnk" href="${href('record-car', 'sheet')}">Record \u203a Car file</a>.`, html: true, hl: true },
    drv._err || hid ? null : { label: 'Drivers nobody can check', fig: countOf(unknown.length, byPerson ? 'driver' : 'record'), why: `${fmt(drv.placeholder_rows || 0)} records carry a date the source writes into an empty box and ${fmt(drv.totals?.no_date_at_all || 0)} carry none. An empty box is not an expiry, so nobody is counted as expired for it.` },
    drv._err ? null : { label: 'Who is one driver', none: byPerson ? 'Joined' : 'Not joined', why: { spine: 'Every record here is joined to a driver, so each driver is counted once.', 'spine-partial': 'Records not joined to a driver yet are counted one by one, so the number of drivers can be a little high.' }[drv.person_basis] || 'The list that joins records into drivers could not be used, so these are records and not drivers.' },
    drv._err || (drv.people || []).some((x) => (x.accounts || []).some((y) => String(y.platform || '').toLowerCase() === 'bolt')) ? null : { label: 'Bolt', none: 'Sends nothing', why: 'Bolt sends no licence record for any driver, so somebody who works on Bolt alone cannot be checked here.' },
    (drv.identity_withheld || []).length ? { label: 'Licence and Emirates ID numbers', none: 'Hidden', why: 'Licence and Emirates ID numbers are hidden unless you sign in.' } : null,
    drv.hr_roster || drv._err || (!drv.hr_absent_reason && withheldNow().some(([c]) => c === 'HR')) ? null : { label: 'HR\u2019s own dates', none: 'Not loaded', why: drv.hr_absent_reason || 'No HR list has been loaded.' },
  ]);
}
