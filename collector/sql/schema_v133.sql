-- Driver category (docs/DRIVER-CATEGORY-PLAN.md §1, phase 1; FIX-STATUS DCT).
-- ─────────────────────────────────────────────────────────────────────────
-- WHAT A DRIVER IS TO THE COMPANY, AS HR SAYS SO. The operator, 2026-12-17:
-- "we categorize using HR inputs by a human in a new page Driver Category".
-- Company (New Driver · Commissioned Driver · Fixed Salary Driver — the hotel
-- drivers are Company · Fixed Salary), Investor, or Cancelled. Nothing infers
-- a category: no wage sheet pre-fills it, no name rule guesses it, and a
-- person with no row is NOT YET SET — a real state the page shows as such,
-- never a default that reads like an answer.
--
-- APPEND-ONLY, BECAUSE A CATEGORY IS A FACT ON A DATE. Salary and EMI will be
-- computed per month from the category that applied IN that month (the plan,
-- §1), so overwriting a row would rewrite last month's pay basis the moment HR
-- corrects this month's. Every change is a new row; the category on any date
-- is the latest row whose effective_from is on or before it (ties broken by
-- set_at, then id). Nothing UPDATEs or DELETEs this table — the API has no
-- route that could, and the history the page shows is the table itself.
--
-- KEYED ON THE PERSON (driver.id), the unit the Drivers page, driver_ledger
-- and Salary already use. A person_key or a platform account would split one
-- human across rows whenever the spine folds two records (src/persons.js).
--
-- THE RULES LIVE HERE, NOT ONLY IN THE PAGE. A POST that skips the form — a
-- script, a stale tab, a future import — meets the same CHECKs:
--   · a subcategory only with company, and company always carries one;
--   · cancelled needs the last working day, the cancellation date and a
--     reason, and only cancelled may carry them;
--   · the last working day is not after the cancellation date.
-- source 'auto_90_day' is the daily job's move of a New Driver to Commissioned
-- on day 91 (src/driver_category.js); every other row is 'manual'.
--
-- NEW SINCE IS STATED, NOT INFERRED. A New Driver row carries new_since, the
-- day his 90 days count from (day 91 = new_since + 90), and only a New Driver
-- row carries it. The first build worked the start out from the dates of the
-- rows (the first of an unbroken run of New rows) and the independent review
-- of 2026-12-17 showed what that cost: a start entered too early could never
-- be moved later, a re-hired driver inherited an old automatic move and was
-- "kept New by hand" for ever, and "put him back to New" had no way to say
-- for how long. Stated, each of those is one field HR fills in. A re-save that
-- does not give one keeps the current start (api/driver_category_routes.js).

CREATE TABLE IF NOT EXISTS driver_category_change (
  id               BIGSERIAL PRIMARY KEY,
  person_id        BIGINT NOT NULL REFERENCES driver(id),
  category         TEXT NOT NULL CHECK (category IN ('company', 'investor', 'cancelled')),
  subcategory      TEXT CHECK (subcategory IN ('new', 'commissioned', 'fixed_salary')),
  effective_from   DATE NOT NULL,
  last_working_day DATE,
  cancelled_on     DATE,
  cancel_reason    TEXT CHECK (cancel_reason IN
                     ('resigned', 'terminated', 'visa_cancelled', 'absconded', 'end_of_contract', 'other')),
  new_since        DATE,
  note             TEXT,
  source           TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'auto_90_day')),
  set_by           TEXT,
  set_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dcc_subcategory_only_company
    CHECK ((category = 'company') = (subcategory IS NOT NULL)),
  CONSTRAINT dcc_new_since_only_new
    CHECK ((coalesce(subcategory, '') = 'new') = (new_since IS NOT NULL)),
  CONSTRAINT dcc_cancel_fields
    CHECK (CASE WHEN category = 'cancelled'
                THEN last_working_day IS NOT NULL AND cancelled_on IS NOT NULL AND cancel_reason IS NOT NULL
                ELSE last_working_day IS NULL AND cancelled_on IS NULL AND cancel_reason IS NULL END),
  CONSTRAINT dcc_last_day_order
    CHECK (last_working_day IS NULL OR cancelled_on IS NULL OR last_working_day <= cancelled_on),
  CONSTRAINT dcc_other_needs_note
    CHECK (cancel_reason IS DISTINCT FROM 'other' OR coalesce(btrim(note), '') <> '')
);

CREATE INDEX IF NOT EXISTS dcc_person_effective_idx
  ON driver_category_change (person_id, effective_from DESC, set_at DESC, id DESC);
