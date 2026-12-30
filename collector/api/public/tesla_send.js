/* A COMMAND TO A TESLA AFTER IT WAS SENT: how each end is said, and the wait for
   it. One file for Tesla control (./teslacontrol.js) and the buttons of the live
   list (./tesla_quick.js), so the two can never word the same end two ways.
   Moved out of teslacontrol.js on 2026-12-30 (FIX-STATUS OPSDAY). */
import { esc, countOf } from './ui.js';
import { read } from './garage_ui.js';

const POLL_MS = 1500;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const GOING = { waiting: 'Waiting its turn', waking: 'Waking the car, up to 45 seconds', reading: 'Reading the car', sending: 'Sending it' };
export function endHtml(r) {
  if (!r.ended_at) return `<span class="tc-going">${esc(GOING[r.state] || 'Working')}</span>`;
  const more = r.tesla_said && r.state !== 'done' ? `<div class="dim">${esc(`Tesla’s own words: ${r.tesla_said}`)}</div>` : '';
  if (r.state === 'done') return `<span class="th-good">${esc(r.said || 'Done')}</span>`;
  if (r.state === 'unknown') return `<span class="th-bad">Nobody knows.</span> ${esc(r.said || '')}${more}`;
  return `<span class="th-bad">Not done.</span> ${esc(r.said || '')}${more}`;
}

/* The connection dropped, the same button was pressed again minutes later, and the
   server answered with what the FIRST press did (api/once_only.js). "Locked" would
   then be about ten minutes ago, so that is what is said. */
const OLD_S = 45;
export const oldAnswer = (r) => (r.answered_before_s > OLD_S ? `<p class="tc-line tc-old" data-fx="keep"><b>Nothing new was sent.</b> ${esc(`Your press ${countOf(Math.max(1, Math.round(r.answered_before_s / 60)), 'minute')} ago did reach us, and this is how it ended. Press it again to send it now.`)}</p>` : '');

/** Ask for a send's rows until each has its end. `still` says whether anybody is
    looking. null when they are not or the wait ran out; the log on Tesla control
    still has the end. */
export async function follow(batch, still, each) {
  for (let i = 0; i < 400; i++) {
    const d = await read(`/api/tesla/commands?batch=${encodeURIComponent(batch)}`).catch(() => null);
    if (!still()) return null;
    if (d) { each(d.commands); if (d.commands.length && d.commands.every((r) => r.ended_at)) return d.commands; }
    await wait(POLL_MS);
  }
  return null;
}
