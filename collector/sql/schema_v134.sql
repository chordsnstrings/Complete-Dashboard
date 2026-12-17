-- Driver tiers A / B / C (docs/DRIVER-CATEGORY-PLAN.md §1–2, phase 2; FIX-STATUS TIER).
-- ─────────────────────────────────────────────────────────────────────────
-- "Tier A, Tier B, Tier C, based on revenue earned last month as set by
-- admin" (the operator, 2026-12-17), with several threshold sets, final on the
-- 5th, no tier before a driver's first full month, and an override with a
-- reason. Revenue is the net money in the dashboard already shows a driver
-- (driver_day.money), summed over the month across every account the person
-- holds.
--
-- THREE TABLES, ALL KEPT.
--   tier_threshold_set   the admin's thresholds, append-only. A row applies to
--                        a group (fleet, category, subcategory — each optional)
--                        from its month onwards. `retired` is how a group
--                        stops having a set of its own: from that month its
--                        drivers fall back to the next broader set.
--   driver_tier_month    one row per person per month: the revenue, the tier
--                        or the reason there is none, the set it was judged
--                        by (and that set's two figures, copied, so the row
--                        reads the same after the set is superseded), and its
--                        status. Provisional rows are recomputed; a FINAL ROW
--                        NEVER CHANGES — money that arrives late cannot move
--                        it, and the trigger below refuses an update or a
--                        delete of one, whoever asks.
--   driver_tier_override an admin's override of one person's month, with the
--                        reason, append-only; the latest is in force, and one
--                        with no tier clears it. The computed tier is never
--                        rewritten: both are shown.
--
-- WHEN TWO PERSON RECORDS FOLD INTO ONE (src/persons.js, the merge route), the
-- folded record's rows follow it (src/driver_category.js followCategoryFold):
-- category changes and overrides are re-pointed; undecided tier months are
-- dropped and worked out again for the survivor; a FINAL month is re-pointed
-- when the survivor has no final row for that month, and otherwise stays,
-- under the folded record's old id, as the judgment that was made. So
-- driver_tier_month carries NO foreign key to driver: a person row must be
-- deletable once nothing live points at it, and the independent review of
-- 2026-12-17 proved the key blocked every fold. The trigger lets a final row
-- change its person_id and nothing else.

CREATE TABLE IF NOT EXISTS tier_threshold_set (
  id               BIGSERIAL PRIMARY KEY,
  effective_month  DATE NOT NULL CHECK (extract(day FROM effective_month) = 1),
  fleet_id         TEXT,
  category         TEXT CHECK (category IN ('company', 'investor')),
  subcategory      TEXT CHECK (subcategory IN ('new', 'commissioned', 'fixed_salary')),
  a_from           NUMERIC(12,2),
  b_from           NUMERIC(12,2),
  retired          BOOLEAN NOT NULL DEFAULT false,
  note             TEXT,
  set_by           TEXT,
  set_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tts_subcategory_company CHECK (subcategory IS NULL OR category = 'company'),
  CONSTRAINT tts_bounds CHECK (CASE WHEN retired THEN a_from IS NULL AND b_from IS NULL
                                    ELSE a_from IS NOT NULL AND b_from IS NOT NULL AND b_from >= 0 AND a_from > b_from END)
);
CREATE INDEX IF NOT EXISTS tts_month_idx ON tier_threshold_set (effective_month DESC, set_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS driver_tier_month (
  person_id         BIGINT NOT NULL,
  month             DATE NOT NULL CHECK (extract(day FROM month) = 1),
  category          TEXT,
  subcategory       TEXT,
  fleet_id          TEXT,
  revenue           NUMERIC(14,2),
  days_driven       INT,
  days_no_money     INT,
  tier              TEXT CHECK (tier IN ('A', 'B', 'C')),
  absent_reason     TEXT CHECK (absent_reason IN ('not_set', 'cancelled', 'not_whole_month', 'no_threshold', 'no_money', 'money_incomplete')),
  threshold_set_id  BIGINT REFERENCES tier_threshold_set(id),
  a_from            NUMERIC(12,2),
  b_from            NUMERIC(12,2),
  status            TEXT NOT NULL CHECK (status IN ('provisional', 'final')),
  computed_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  finalised_at      TIMESTAMPTZ,
  PRIMARY KEY (person_id, month),
  CONSTRAINT dtm_tier_or_reason CHECK ((tier IS NULL) <> (absent_reason IS NULL)),
  CONSTRAINT dtm_final_stamped CHECK ((status = 'final') = (finalised_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS dtm_month_idx ON driver_tier_month (month, tier);

CREATE OR REPLACE FUNCTION driver_tier_month_final_guard() RETURNS trigger
LANGUAGE plpgsql AS $f$
BEGIN
  IF OLD.status = 'final' THEN
    /* A fold re-points a final month to the surviving person: the person
       changes, the judgment does not. */
    IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'person_id') = (to_jsonb(OLD) - 'person_id') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'driver_tier_month: a final row never changes (person %, month %)', OLD.person_id, OLD.month;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$f$;
DROP TRIGGER IF EXISTS driver_tier_month_final ON driver_tier_month;
CREATE TRIGGER driver_tier_month_final BEFORE UPDATE OR DELETE ON driver_tier_month
  FOR EACH ROW EXECUTE FUNCTION driver_tier_month_final_guard();

CREATE TABLE IF NOT EXISTS driver_tier_override (
  id         BIGSERIAL PRIMARY KEY,
  person_id  BIGINT NOT NULL REFERENCES driver(id),
  month      DATE NOT NULL CHECK (extract(day FROM month) = 1),
  tier       TEXT CHECK (tier IN ('A', 'B', 'C')),
  reason     TEXT NOT NULL CHECK (btrim(reason) <> ''),
  set_by     TEXT,
  set_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dto_person_month_idx ON driver_tier_override (person_id, month, set_at DESC, id DESC);
