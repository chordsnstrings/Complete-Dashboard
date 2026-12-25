/* WHAT A TRACKER FIX MEANS, said once for the live page, the map and Driving
   safety. In app.js until 2026-12-25, when the map became a page of its own
   (fleetmap.js). */
import { api } from './data.js';

/* A tracker reporting 0,0 has no satellite lock; it is not in the Gulf of
   Guinea. map.js already excludes those from the framing — the same test
   belongs to anything that COUNTS a fix. */
export const hasFix = (r) => r.lat != null && r.lng != null
  && Number.isFinite(+r.lat) && Number.isFinite(+r.lng)
  && !(Math.abs(+r.lat) < 0.5 && Math.abs(+r.lng) < 0.5);

/* /api/live flags a fix stale at FIX_FRESH — thirty minutes. Kept here so the
   tiles that count that flag can name the rule that produced it. */
export const FIX_FRESH_MIN = 30;

/* THE PLATES THE TRACKER HAS STOPPED LISTING, said where they stopped
   counting (FIXLIST C18, wired 2026-11-12).
   /api/live leaves out the CABMAN fixes of every plate the collector's roster
   has set aside — 132 of 177 CABMAN plates on production that morning, frozen
   at a last fix days old, 29 of them counted as Moving. The route is a bare
   array (the access manifest shapes it by path), so the sentence comes from
   GET /api/fleet/roster beside it, in the server's own words. Nothing is
   printed when the roster was read and set nothing aside; the server's
   sentence when it set plates aside or cannot yet say; and the failure,
   named, when it could not be asked — never silence that reads as "none". */
export function rosterSentence(r) {
  if (!r) return null;
  if (r.failed) return `Whether any tracker plate was set aside could not be read: ${r.failed}`;
  if (r.known && !r.n) return null;
  return r.reason || null;
}
export const rosterRead = () => api('/api/fleet/roster').catch((e) => ({ failed: String(e?.message || e) }));
