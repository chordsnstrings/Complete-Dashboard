/* "Thinned by retention before <date>" — one line at the top of a page, and
   the record of the nightly pass on #settings.
   ─────────────────────────────────────────────────────────────────────────
   The data-retention pass (src/data_retention.js) thins old positions and,
   only if the operator opts in, removes old safety alerts. Once it has done
   either for real, a page whose window reaches back past that point computes
   from fewer rows than were collected — fewer fixes, coarser tracks, shorter
   distances, alerts that read as "not covered". Shown without a word that is
   a smaller number presented as complete, which this product exists not to
   do. The server names it in x-fm-retention on exactly those answers
   (api/data_retention_notes.js); data.js api() hands every header here, the
   same way x-fm-withheld reaches access.js, and the page prints the line.

   No imports: data.js imports this, and this importing data.js or ui.js
   (which imports data.js) would make a cycle. The Settings panel takes its
   helpers as arguments for the same reason. */

/* tz.js, a leaf module the page already loads: the one Dubai calendar. */
import { dubaiDay } from './tz.js';
/* The capture half lives in data.js since 2026-11-12: api() notes every
   answer's x-fm-retention header there, so this module — the sentences, the
   banner and the Settings panel — loads only when a page has something to
   draw (app.js; test/lazy_pages.test.mjs holds the first screen under 20
   modules and 1.3 MB). Re-exported so every importer reads one state. */
import { retentionNow } from './data.js';
export { parseRetentionHeader, noteRetention, resetRetention, retentionNow, retentionGen } from './data.js';
const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayWords = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${Number(m[3])} ${MONTH[Number(m[2]) - 1]} ${m[1]}` : String(iso || '');
};

/* The sentence, per table, in the words the page prints. */
export function retentionSentence(n) {
  const when = dayWords(n.before);
  if (n.table === 'telemetry_snapshot') {
    return `Vehicle positions before ${when} were thinned by retention to one fix per car per `
      + `${n.bucket_min || 15} minutes, plus every change of ignition, seat, status or moving and each day’s `
      + 'last fix. Counts, tracks, distances and stops before that date come from fewer fixes than were '
      + 'collected and are not complete.';
  }
  if (n.table === 'alert') {
    return `Safety alerts before ${when} were removed by retention (RETENTION_ALERT_DAYS). Alert counts and `
      + 'rates before that date are not complete; those days count as not covered for that reason.';
  }
  return `${n.table} before ${when} was ${n.action} by retention; figures before that date are not complete.`;
}

/* One line at the top of the page, or nothing. */
export function retentionBanner() {
  const rows = retentionNow();
  if (!rows.length || typeof document === 'undefined') return null;
  const el = document.createElement('div');
  el.className = 'access-withheld retention-note';
  el.setAttribute('role', 'note');
  el.innerHTML = rows.map((n) => `<b>${n.action === 'removed' ? 'Removed' : 'Thinned'} by retention before `
    + `${esc(dayWords(n.before))}.</b> ${esc(retentionSentence(n))}`).join('<br>');
  return el;
}

/* The Settings panel's words. It was titled "Data retention" and printed the
   server's own notes: "kept: reconcile’s channel guard reads run history
   across the whole backfill window (RETENTION_ALERT_DAYS 0 = keep for ever)" —
   a database table, a function and a setting in one cell (UI audit,
   2026-12-24). The reader's question is one line per kind of record: is it
   kept, thinned or removed, and why. The server's sentence is still here, in
   the administrator's fold, because it names the setting that changes it. */
const MODE_WORDS = {
  dry_run: 'Counts what it would remove. Removes nothing.',
  on: 'Removes what the table below allows',
  off: 'Off: the nightly pass is skipped',
};
const TABLE_WORDS = { trip: 'Trips and bookings', telemetry_snapshot: 'Vehicle positions', alert: 'Safety alerts',
  driver_timeline_event: 'Uber driver online events', collection_run: 'Collection runs' };
/* Why each is kept or thinned, said for the rule the server reports; under
   any other rule the server's own note is printed, never this sentence. */
const WHY_WORDS = {
  trip: { keep: () => 'It is the record itself' },
  telemetry_snapshot: { thin: (n) => `One position per car every ${n.bucket_min || 15} minutes is kept, and every change of state` },
  alert: { keep: () => 'The tracker keeps about 100 days, so this is the only long record' },
  driver_timeline_event: { keep: () => 'Uber serves 31 days, and online hours are worked out from these' },
  collection_run: { keep: () => 'The weekly re-check reads the whole run history' },
};
const DUBAI_MS = 4 * 3600e3;
/* The first Dubai day left whole, as api/data_retention_notes.js computes it
   — or, with `own`, the Dubai day the instant falls in (where a claim
   begins). */
/* The day is read through tz.js's dubaiDay, the browser's one Dubai calendar
   (test/timezone.test.mjs bans \`toISOString().slice(0, 10)\` under api/public:
   it is the UTC day). The next day is noon of this one, in Dubai, plus 24 h. */
export const wholeDayAfter = (t, own = false) => {
  const ms = new Date(t).getTime();
  if (!Number.isFinite(ms)) return null;
  const day = dubaiDay(new Date(ms));
  return own || (ms + DUBAI_MS) % 864e5 === 0 ? day
    : dubaiDay(new Date(Date.parse(`${day}T12:00:00+04:00`) + 864e5));
};
const POLICY_WORDS = { thin: 'Thinned', remove: 'Removed', keep: 'Kept for ever', failed: 'Could not be read' };
const num = (v) => (v == null ? null : Number(v).toLocaleString('en-US'));
const absentCell = (words, why) => `<span class="ent-off"${why ? ` title="${esc(why)}"` : ''}>${esc(words)}</span>`;

/* The Settings panel. `h` carries the page's own helpers (panel, tableFrom,
   loading, empty, pill, dtStr, api) so this module imports nothing but tz.js. */
export function retentionPanel(h) {
  const p = h.panel('Data clean-up', 'What the nightly pass keeps, thins and removes.', 'set-clean');
  const title = p.panel.querySelector('h3');
  const fill = async () => {
    h.loading(p.body);
    let d;
    try { d = await h.api('/api/settings/retention'); }
    catch (e) { p.body.innerHTML = ''; h.empty(p.body, `The record of the clean-up could not be read: ${e.message}`); return; }
    p.body.innerHTML = '';
    const n = d.next || {};
    if (title && n.mode === 'dry_run') title.textContent = 'Data clean-up (dry run)';
    const tele = n.telemetry_cutoff;
    const facts = [
      { k: 'Mode', v: MODE_WORDS[n.mode] || n.mode || 'Not read' },
      { k: 'Runs', v: `Every night at ${n.schedule?.dubai || '23:53'} Dubai` },
      { k: 'Vehicle positions', v: tele ? `Thinned before ${dayWords(tele.day)}` : 'Never thinned' },
      { k: 'Safety alerts', v: n.alert_cutoff ? `Removed before ${dayWords(n.alert_cutoff.day)}` : 'Kept for ever' },
    ];
    if (tele?.floored) facts.splice(3, 0, { k: 'Held back from', v: `${dayWords(tele.asked)}: the weekly re-check still reads the days in between` });
    const l = d.last;
    if (l) facts.push({ k: 'Last pass', v: `${h.dtStr(l.started_at)}, ${l.status === 'ok' ? 'finished' : l.status}${l.error ? `: ${l.error}` : ''}`, bad: l.status === 'failed' });
    p.body.append(h.tableFrom(facts, [{ label: 'The clean-up', key: 'k' },
      { label: 'Now', key: 'v', render: (r) => (r.bad ? `<span class="note err">${esc(r.v)}</span>` : esc(r.v)) }], { compact: true }));
    if (!l) h.empty(p.body, `No clean-up has run yet: the first is tonight at ${n.schedule?.dubai || '23:53'} Dubai`);
    else p.body.append(h.tableFrom(l.tables || [], [
      { label: 'Records', key: 'tbl', render: (r) => esc(TABLE_WORDS[r.tbl] || r.tbl) },
      { label: 'Rule', key: 'policy', render: (r) => esc(POLICY_WORDS[r.policy] || r.policy) },
      { label: 'Why', key: 'note', render: (r) => { const w = WHY_WORDS[r.tbl]?.[r.policy]; return `<span class="wrap">${esc(w ? w(n) : r.note || '')}</span>`; } },
      { label: 'Older than', key: 'cutoff', render: (r) => (r.cutoff ? esc(h.dtStr(r.cutoff)) : absentCell('no limit')) },
      { label: 'Rows looked at', key: 'considered', num: true, render: (r) => esc(num(r.considered) ?? '—') },
      /* A dry run never moves the cursor, so it re-examines the first 31
         days past the horizon every night: past that, its count is of the
         days it examined, not of everything an "on" pass would remove, and
         it says so rather than showing a part as the whole (review of
         2026-11-12). */
      { label: 'Would remove', key: 'would_delete', num: true,
        render: (r) => (r.would_delete == null ? '—' : `${esc(num(r.would_delete))}${Number(r.days_pending) > 0
          ? ` ${absentCell(`in the ${num(r.days_examined)} day${Number(r.days_examined) === 1 ? '' : 's'} looked at; `
            + `${num(r.days_pending)} more not looked at yet`)}` : ''}`) },
      { label: 'Removed', key: 'deleted', num: true, render: (r) => esc(num(r.deleted) ?? '—') },
      { label: 'Rows held (about)', key: 'total_estimate', num: true,
        render: (r) => (r.total_estimate == null ? absentCell('not estimated', 'the database has not counted this table yet') : esc(num(r.total_estimate))) },
    ]));
    /* What pages are told: the range rows were really removed from. A
       policy that has run and removed nothing claims nothing (its
       done_before is only where the next pass resumes). */
    for (const s of d.state || []) {
      const e = document.createElement('p');
      const what = TABLE_WORDS[s.tbl] || s.tbl;
      e.textContent = s.removed_from && s.removed_before
        ? `${s.action === 'removed' ? 'Removed' : 'Thinned'} for real: ${what}, ${dayWords(wholeDayAfter(s.removed_from, true))} to before ${dayWords(wholeDayAfter(s.removed_before))}`
        : `${what}: the clean-up has reached ${dayWords(wholeDayAfter(s.done_before))} and removed nothing yet`;
      p.body.append(e);
    }
    const admin = document.createElement('details');
    admin.className = 'set-admin';
    const head = document.createElement('summary'); head.textContent = 'For the administrator';
    admin.append(head, h.tableFrom([
      { k: 'RETENTION_TELEMETRY_DAYS', v: n.telemetry_days === 0 ? '0: positions are never thinned' : n.telemetry_days == null ? 'not read' : `${n.telemetry_days} days` },
      { k: 'RETENTION_ALERT_DAYS', v: n.alert_days === 0 ? '0: alerts are kept for ever' : n.alert_days == null ? 'not read' : `${n.alert_days} days` },
      { k: 'Schedule', v: `${n.schedule?.utc || '19:53'} UTC` },
      ...(d.absent ? [{ k: 'No pass yet', v: d.absent }] : []),
      ...(l?.tables || []).map((t) => ({ k: t.tbl, v: t.note || '' })),
    ], [{ label: 'Setting or table', key: 'k', render: (r) => `<code>${esc(r.k)}</code>` },
      { label: 'What it says', key: 'v', render: (r) => `<span class="wrap">${esc(r.v)}</span>` }], { compact: true }));
    p.body.append(admin);
  };
  fill();
  return p.panel;
}
