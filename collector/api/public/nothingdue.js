/* NOTHING IS DUE THIS MONTH — a panel of Month close.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), finding M20; the rules are api/pay_month_routes.js.

   WHAT WAS WRONG. "Driver pay is all in" counts everybody who completed one
   booking. On a practice copy 50 of the 122 drivers of November had no pay
   recorded, 14 of them marked Cancelled and most with a trip or two. The page
   gave a count and no names, the check could not be left, and a salary of 0 is
   refused, so the month stayed open.

   WHAT THIS IS. The same drivers by name, with their trips and their category.
   Finance ticks the ones who are owed nothing, says why once, reads what it will
   do and saves. Each line can be taken back with a reason. Somebody who IS owed
   something is not for here: Pay run or Monthly payroll records it. */
import { el, esc, panel, note, tableFrom, foldRows, countOf, dayStr, fmt } from './ui.js';
import { href } from './data.js';
import { whoField, input } from './garage_ui.js';
import { read, sendCost, checkLine, reasonForm, mayRecordCost, mustRead, whoName, plainDays } from './cost_ui.js';
import { onAct, acts } from './company_ui.js';

const nameOf = (x) => (x.ext_id ? `<a class="lnk" href="${esc(href('driver', x.ext_id))}">${esc(x.name)}</a>` : esc(x.name));

export async function nothingDue(host, month, redraw) {
  let d; try { d = await read(`/api/pay/nothing-due?month=${encodeURIComponent(month)}`); } catch (e) { if (e?.name === 'WithheldError') return; host.append(note(`The drivers without pay could not be read: ${e.message}`, 'err')); return; }
  if (!host.isConnected || (!d.people.length && !d.said.length)) return;
  const may = mayRecordCost() && !d.closed && d.over; const loose = d.people.filter((x) => !x.person_id); const P = d.people.filter((x) => x.person_id);
  const p = panel(`Drivers with no pay recorded for ${d.month_name}`, d.people.length ? `${countOf(d.people.length, 'driver')} who completed a booking. Record what they are paid, or say that nothing is due.` : 'Everybody who drove has pay recorded, or nothing is due to them.', 'close-unpaid'); host.append(p.panel);
  p.panel.id = 'unpaid';
  if (P.length) {
    const picked = new Set(); const bar = el('div', 'depactions'); const box = el('div'); const form = el('div', 'depform g-form'); form.hidden = true;
    const gone = P.filter((x) => x.category === 'cancelled');
    const draw = () => {
      box.innerHTML = ''; const t = tableFrom(P, [
        { label: 'Driver', key: 'name', render: (x) => `${may ? `<label class="gr-tick"><input type="checkbox" data-pick="${x.person_id}"${picked.has(x.person_id) ? ' checked' : ''}><span class="sr">Choose ${esc(x.name)}</span></label> ` : ''}${nameOf(x)}` },
        { label: 'Category', key: 'category_label', render: (x) => esc(x.category_label || 'not set') },
        { label: 'Trips Completed in the month', key: 'trips', num: true, render: (x) => fmt(x.trips) }, { label: 'Last trip', key: 'last_trip', render: (x) => esc(dayStr(x.last_trip)) }], { cards: true, cardLead: 'name' });
      foldRows(box, t, { shown: matchMedia('(max-width:560px)').matches ? 8 : 15, total: P.length, noun: 'driver', key: 'close-unpaid' });
      form.hidden = !picked.size; head.textContent = picked.size ? `Nothing is due to ${countOf(picked.size, 'driver')} for ${d.month_name}` : '';
    };
    const head = el('p', 'g-formhead'); form.append(head); const g = el('div', 'g-grid'); form.append(g);
    if (may) {
      const pick = (label, list) => { if (!list.length) return; const b = el('button', 'btn g-act', esc(`${label} (${list.length})`)); b.type = 'button'; b.onclick = () => { const all = list.every((x) => picked.has(x.person_id)); for (const x of list) if (all) picked.delete(x.person_id); else picked.add(x.person_id); draw(); }; bar.append(b); };
      pick('Choose all marked Cancelled', gone); pick('Choose everybody', P);
      const why = input(g, 'Why nothing is due', { key: 'nil-why', hint: 'One reason for everybody you chose. It is kept with your name.' }); whoField(form);
      checkLine(form, { check: 'See what it does', save: 'Nothing is due', missing: () => [picked.size ? null : 'Choose at least one driver.', why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean),
        ask: (m) => sendCost('/api/pay/nothing-due', { ...m, month: d.month, people: [...picked], why: why.value.trim() }), show: (b, o) => b.append(note(plainDays(o.sentence))), done: redraw });
      box.addEventListener('change', (e) => { const c = e.target.closest('[data-pick]'); if (!c) return; const id = Number(c.dataset.pick); if (c.checked) picked.add(id); else picked.delete(id); form.hidden = !picked.size; head.textContent = picked.size ? `Nothing is due to ${countOf(picked.size, 'driver')} for ${d.month_name}` : ''; });
      p.body.append(bar);
    }
    p.body.append(box, form); draw();
    p.body.append(mustRead(`Is one of them owed something? <a class="lnk" href="${esc(href('pay-run', null, null, { month: d.month }))}">Pay run</a> works it out, or type it on <a class="lnk" href="${esc(href('salary'))}">Monthly payroll</a>.`));
  }
  if (loose.length) p.body.append(mustRead(esc(`${countOf(loose.length, 'account')} with trips ${loose.length === 1 ? 'is' : 'are'} matched to no driver. HR matches ${loose.length === 1 ? 'it' : 'them'} on Same person, and then the pay can be recorded.`)));
  if (d.said.length) {
    p.body.append(el('h4', 'c-h', 'Nothing is due to'));
    const t = tableFrom(d.said, [{ label: 'Driver', key: 'name', render: (x) => nameOf(x) }, { label: 'Why', key: 'why', render: (x) => esc(x.why) }, { label: 'Said by', key: 'by', render: (x) => `${esc(whoName(x.by))}, ${esc(dayStr(x.on))}` },
      { label: 'Action', render: (x) => acts(x.id, [mayRecordCost() && !d.closed ? ['back', 'Take it back'] : null], d.closed ? 'the month is closed' : 'needs another permission') }], { cards: true, cardLead: 'name' });
    p.body.append(onAct(t, d.said, (x) => x.id, (what, x, h, cancel) => { whoField(reasonForm(h, { title: `Something is due to ${x.name} for ${d.month_name}`, hint: 'Their pay is asked for again.', save: 'Take it back', done: redraw, cancel, send: (y) => sendCost('/api/pay/nothing-due/undo', { ...y, ids: [x.id] }) }).who); }));
  }
}
