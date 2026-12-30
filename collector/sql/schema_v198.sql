-- WHERE A NUMBER OF KILOMETERS CAME FROM (FIX-STATUS OPSDAY, 2026-12-30).
-- ─────────────────────────────────────────────────────────────────────────
-- 139 cars are read and typed each month, and about 85 of them carry a tracker
-- that counts kilometers of its own. A counter is not a dashboard: CABMAN's and
-- FMS's have differed by thousands on the same car, and what FMS counts is nowhere
-- written down. So a counter is compared with what people read first, and only a
-- source that has agreed ten times may be accepted (api/km_trackers.js).
--
-- car_km.source: whose counter an accepted reading was, and counted_at when it
-- counted it. Both empty for a number a person read on the dashboard, which is
-- every row before today. entered_by stays the person: for a tracker's reading
-- it is the one who accepted it.
--
-- car_handover.km_from: the kilometers of a handover were filled in from this
-- tracker and nobody changed them. Without it a tracker's number put into a form
-- by the app would later stand as a person's reading, and the comparison would
-- hold a counter against itself and find that it agrees.
ALTER TABLE car_km ADD COLUMN IF NOT EXISTS source text CHECK (source IS NULL OR source IN ('cabman', 'fms'));
ALTER TABLE car_km ADD COLUMN IF NOT EXISTS counted_at timestamptz CHECK ((counted_at IS NULL) = (source IS NULL));
ALTER TABLE car_handover ADD COLUMN IF NOT EXISTS km_from text CHECK (km_from IS NULL OR (km_from IN ('cabman', 'fms') AND km IS NOT NULL));
