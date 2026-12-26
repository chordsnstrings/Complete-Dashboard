-- What a finding was compared with (2026-12-25).
-- ---------------------------------------------------------------------------
-- The nightly check measured "average trip distance" and "average trip
-- duration" over every row of trip_ext, the GPS tracker's journeys included.
-- On production, 25 Nov to 25 Dec 2026, about 19,900 of the 39,606 rows
-- behind "the rest of the fleet" were tracker journeys of 11 km on average,
-- so "Uber trips are longer than the rest" (14.2 km against 12.3 km) was
-- confirmed eleven times: the other BOOKINGS average about 17 km, so they are
-- shorter. src/analyst.js measures bookings only from now on and says so
-- here. A row with NULL was measured the old way, and the page lists it as
-- not comparable for those two measures instead of printing it as confirmed.
-- (Nothing is rewritten: the old measurement stands as what it was.)
DO $$
BEGIN
  ALTER TABLE analyst_finding ADD COLUMN IF NOT EXISTS compared_with text;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'v153: analyst_finding.compared_with not added: %', SQLERRM;
END $$;
