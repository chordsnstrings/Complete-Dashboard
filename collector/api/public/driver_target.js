/* THE TARGET OF ONE DRIVER, on the driver's own page (api/own_target_routes.js).
   ══════════════════════════════════════════════════════════════════════════════
   Below target said that a driver was behind, and nothing on the driver's page
   said behind what. This says the target of the month so far and what was
   earned against it, the Month target page's own two figures, whether the app
   worked it out or a person set it, and why. Operations sets one here for a new
   driver, one who works part time or one back from leave (RUN, finding P16).

   Drawn on its own after the page: it reads the whole month's target, and the
   rest of the driver's page does not wait for it. A reader who is not shown
   what drivers earn gets one line that says so. */
import { el, esc, panel, note, tableFrom, dayStr } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { T } from './terms.js';
import { input, digits, whoField } from './garage_ui.js';
import { acts, onAct } from './company_ui.js';
import { read, aed, monthName, checkLine, reasonForm, sendCost, whoName, plainDays, mustRead } from './cost_ui.js';

const next = (m) => (m.slice(5, 7) === '12' ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5, 7)) + 1).padStart(2, '0')}`);

/** `ask` is how the page reads it, where the page has asked for it already. */
export async function driverTarget(root, personId, ask = read) {
  const p = panel('Target', `What this driver is asked for in ${T.GROSS_REVENUE} this month`, 'driver-target'); p.panel.id = 'target'; root.append(p.panel);
  let said = null;
  const draw = async () => {
    let d; try { d = await ask(`/api/target/driver?person=${personId}`); } catch (e) {
      p.body.innerHTML = ''; p.body.append(e?.name === 'WithheldError' ? el('p', 'cap', 'What a driver earns is not shown to your role, so neither is the target.') : note(`The target could not be read: ${e.message}`, 'err')); return; }
    if (!p.body.isConnected) return; p.body.innerHTML = ''; if (said) { p.body.append(note(plainDays(said), 'ok')); said = null; }
    const s = d.so_far; const own = d.now; const hidden = !s && !d.why_not;
    /* Kept on the page: on the 1st the reason there is no figure yet was folded
       behind "1 note" for its length, and the panel said nothing. */
    p.body.append(mustRead(hidden ? 'What a driver earns is not shown to your role, so neither is the target.'
      : s ? `<b>${esc(aed(s.gross))}</b> of ${esc(aed(s.target))} from the start of ${esc(d.month_name)} to ${esc(dayStr(s.through))}: ${esc(s.pct == null ? '' : `${s.pct}% of target`)}.` : esc(d.why_not), 'c-lead'));
    if (own) p.body.append(mustRead(`Set for this driver: ${esc(aed(own.amount))} a month from ${esc(monthName(own.from_month))}, by ${esc(whoName(own.by))}. ${esc(own.why)}`));
    else if (!hidden) p.body.append(mustRead(`Worked out by the app: an equal part of each day’s target, on the days this driver was active. <a class="lnk" href="${esc(href('month-target'))}">Month target</a> says how.`));
    const may = canDo('watchlist.edit');
    if (d.list.length) {
      const t = tableFrom(d.list, [
        { label: 'From', key: 'from_month', render: (x) => esc(monthName(x.from_month)) },
        { label: 'Target a month (AED)', key: 'amount', num: true, render: (x) => (x.amount == null ? 'worked out by the app' : esc(aed(x.amount))) },
        { label: 'Why', key: 'why', render: (x) => `${esc(x.why)}${x.undone_by ? `<br><small class="dim">${esc(whoName(x.undone_by))} took it back: ${esc(x.undone_why)}</small>` : ''}` },
        { label: 'Set by', key: 'by', render: (x) => `${esc(whoName(x.by))}, ${esc(dayStr(x.on))}` },
        { label: 'State', key: 'now', render: (x) => (x.undone_by ? 'taken back' : x.now ? 'asked now' : x.from_month > d.month ? 'starts later' : 'ended') },
        { label: 'Action', render: (x) => acts(x.id, [may && !x.undone_by ? ['back', 'Take it back'] : null], x.undone_by ? 'nothing to do' : 'needs another permission') }], { cards: true, cardLead: 'from_month' });
      p.body.append(onAct(t, d.list, (x) => x.id, (what, x, h, cancel) => { whoField(reasonForm(h, { title: `Take back the target from ${monthName(x.from_month)}`, hint: 'The target before it stands again, or the one the app works out.', save: 'Take it back', done: (o) => { said = o.sentence; draw(); }, cancel, send: (b) => sendCost('/api/target/driver/undo', { ...b, id: x.id }) }).who); }));
    }
    if (!may) return;
    const bar = el('div', 'g-acts'); const box = el('div'); p.body.append(bar, box);
    const open = (none) => {
      box.innerHTML = ''; const f = el('div', 'depform g-form'); box.append(f);
      f.append(el('p', 'g-formhead', none ? 'Ask what the app works out again' : 'Set a target for this driver'));
      const g = el('div', 'g-grid'); f.append(g);
      const from = input(g, 'From which month', { type: 'month', value: none ? next(d.month) : d.month.slice(0, 7), key: 'tg-from' });
      const amount = none ? null : input(g, `${T.GROSS_REVENUE} a month (AED)`, { mode: 'decimal', key: 'tg-aed', hint: 'For a whole month. Each day asks its part.' });
      const why = input(g, 'Why', { key: 'tg-why', hint: 'For example: new, part time, back from leave.' }); whoField(f);
      checkLine(f, { check: 'See what it does', save: none ? 'Use the app’s target' : 'Set the target', cancel: () => { box.innerHTML = ''; },
        missing: () => [from.value ? null : 'Choose the month.', none || Number(digits(amount.value)) > 0 ? null : 'Type the amount.', why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean),
        ask: (m) => sendCost('/api/target/driver', { ...m, person_id: d.person_id, from_month: from.value, amount: none ? null : Number(digits(amount.value)), why: why.value.trim() }),
        show: (b, o) => b.append(note(plainDays(o.sentence))), done: (o) => { said = o.sentence; draw(); } });
    };
    const btn = (label, none) => { const b = el('button', 'btn g-act', esc(label)); b.type = 'button'; b.onclick = () => open(none); bar.append(b); };
    btn(own ? 'Change the target' : 'Set a target', false); if (own) btn('Ask what the app works out', true);
  };
  await draw();
}
