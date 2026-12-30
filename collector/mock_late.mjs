/* WHO IS LATE AGAINST THEIR OWN START, MADE UP: for the practice server
   (mockapi.mjs) and the browser suite (test/late_own_page.test.mjs).
   ─────────────────────────────────────────────────────────────────────────
   The real reading (api/late_own.js) over the eight practice drivers, in the
   database the call buttons already use (mock_reach.mjs): so a call written down
   on the practice server moves its row, as it does in the office. One driver for
   every state the page can show.

   ITS CLOCK never reads earlier than 10:00: opened at 03:00 the practice page
   would otherwise be empty, and so would a test run at night. */
import { ownStarts, lateOf, ownRows } from './api/late_own.js';
import { dubaiDay } from './api/public/tz.js';

export const practiceNow = () => new Date(Math.max(Date.now(), Date.parse(`${dubaiDay()}T10:00:00+04:00`)));
const at = (day, hhmm) => `${day}T${hhmm}:00+04:00`; const back = (day, n) => dubaiDay(new Date(Date.parse(`${day}T12:00:00+04:00`) - n * 864e5));

/** Eight drivers with an Uber account each, and fourteen days behind them. */
export async function seedLate(q, drivers) {
  const today = dubaiDay(); const now = practiceNow().toISOString();
  /* usual start (or two, day about), how many days, and today's word of them */
  const DAYS = [{ usual: ['05:40'], n: 13 }, { usual: ['07:30'], n: 12, plan: 'day' }, { usual: ['07:10'], n: 14, call: 'no_answer' }, { usual: ['04:00', '07:30', '13:00'], n: 12 },
    { usual: ['06:30'], n: 14, live: 'ontrip' }, { usual: ['23:30'], n: 14 }, { usual: ['08:00'], n: 3 }, { usual: ['06:50'], n: 13, call: 'day_off' }];
  for (const [i, d] of DAYS.entries()) {
    const p = drivers[i]; if (!p) continue;
    await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [p.person_id, p.name]);
    await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human') ON CONFLICT DO NOTHING`, [p.account, p.person_id]);
    await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ('uber', $1, 'ecosine', $2, $3) ON CONFLICT DO NOTHING`, [p.account, p.name, `+9715000${20000 + i}`]);
    await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id, full_name, can_earn, plate) VALUES ('uber', $1, 'ecosine', $2, true, $3) ON CONFLICT DO NOTHING`, [p.account, p.name, i % 3 === 2 ? null : p.plate]);
    for (let k = 1; k <= d.n; k += 1) { const day = back(today, k); const [h, m] = d.usual[k % d.usual.length].split(':').map(Number);
      for (let x = 0; x < 8 && h + x < 24; x += 1) await q(`INSERT INTO driver_online_hour (platform, driver_ext_id, fleet_id, hour_start, day, hour, online_min) VALUES ('uber', $1, 'ecosine', $2, $3::date, $4, $5) ON CONFLICT DO NOTHING`, [p.account, at(day, `${String(h + x).padStart(2, '0')}:00`), day, h + x, x ? 60 : 60 - m]); }
    await q(`INSERT INTO driver_status_now (platform, driver_ext_id, fleet_id, status, status_at, observed_at) VALUES ('uber', $1, 'ecosine', $2, $3, $4) ON CONFLICT DO NOTHING`, [p.account, d.live || 'offline', d.live ? at(today, '06:35') : at(back(today, 1), '21:05'), now]);
    if (d.plan) await q(`INSERT INTO shift_plan (day, shift, plate, fleet_id, person_id, how, entered_by) VALUES ($1::date, $2, $3, 'ecosine', $4, 'typed', 'ahsan')`, [today, d.plan, p.plate, p.person_id]);
    if (d.call) await q(`INSERT INTO driver_call (person_id, result, about, on_day, words, called_by, called_at) VALUES ($1, $2, 'late', $3::date, NULL, 'haseeb', $4)`, [p.person_id, d.call, today, at(today, '08:12')]);
  }
  await q(`INSERT INTO collection_run (source, fleet_id, mode, status, window_start, window_end, finished_at) VALUES ('uber_timeline', 'ecosine', 'roster', 'ok', $1::date - 1, $1::date, $2)`, [today, now]);
}

/** What /api/online-time says of own starts, for the practice rows beside it. */
export async function practiceLate(q, day) { const d = await ownStarts(q, { day, now: practiceNow() }); return { own: lateOf(d), of: ownRows(d) }; }
