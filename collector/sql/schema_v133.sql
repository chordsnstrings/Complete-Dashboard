/* PUBLIC DRIVER API — the per-driver "hide" switch (api/public_api_routes.js).
   ─────────────────────────────────────────────────────────────────────────
   GET /api/public/v1/drivers publishes, to anyone, a driver's name, photograph
   and what he earned, and ranks him (operator, 2026-12-16: "the api will be
   public"; consent was given on joining the company). One row here takes that
   person out of every public answer — the list, the single-driver read and the
   photograph — without touching anything the dashboard itself shows.

   Keyed on person_key, the same fold the money in driver_day is filed under,
   so hiding a person hides all of his platform accounts at once. Written only
   by POST /api/public-api/hidden, behind the admin gate. */
CREATE TABLE IF NOT EXISTS public_driver_hidden (
  person_key  text        PRIMARY KEY,
  hidden_at   timestamptz NOT NULL DEFAULT now(),
  note        text
);
