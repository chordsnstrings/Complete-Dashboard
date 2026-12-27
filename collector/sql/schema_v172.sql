-- COST TYPES A PERSON CAN SET (docs/MASTER-PLAN.md section 4, Records and
-- set-up). cost_category came filled from a file and could only be changed in
-- the database, so a kind of cost the file did not think of was typed as "Other
-- car cost" and nobody could say afterwards what it had been.
--
-- What was there keeps its place and its figures. Every change is a line here:
-- what it was, what it is, who, when and why. The Income Statement still counts
-- a type that is no longer in use for as long as it holds a cost
-- (api/cost_statement.js), so taking one out of use never moves a finished
-- month.
ALTER TABLE cost_category ADD COLUMN IF NOT EXISTS added_by text;
ALTER TABLE cost_category ADD COLUMN IF NOT EXISTS added_at timestamptz;

CREATE TABLE IF NOT EXISTS cost_type_change (
  id       bigserial PRIMARY KEY,
  category text NOT NULL REFERENCES cost_category(code),
  what     text NOT NULL CHECK (what IN ('added', 'label', 'note', 'owner', 'due_day', 'needs_proof', 'has_vat', 'second_person', 'cadence', 'active')),
  was      text,
  now_is   text,
  why      text NOT NULL,
  by_whom  text NOT NULL,
  at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cost_type_change_idx ON cost_type_change (category, id DESC);

CREATE OR REPLACE FUNCTION cost_type_change_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  RAISE EXCEPTION 'a change to a cost type is never edited or deleted: change the type again' USING ERRCODE = 'P0001';
END $f$;
DROP TRIGGER IF EXISTS cost_type_change_keep ON cost_type_change;
CREATE TRIGGER cost_type_change_keep BEFORE UPDATE OR DELETE ON cost_type_change FOR EACH ROW EXECUTE FUNCTION cost_type_change_keep();
