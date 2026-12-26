-- WHEN A PAIR WAS RULED TWO DRIVERS, AND BY WHOM (2026-12-25).
--
-- Possible duplicates now lists every answer with its date and who gave it.
-- "One driver" has had both since the first version (confirmed_at,
-- confirmed_by). "Two drivers" had neither: the verdict set rejected = true,
-- cleared confirmed_at, and wrote the reviewer's name, if any, into the text of
-- rejected_reason. So the one answer that takes a merge apart was the one
-- answer with no date on it.
--
-- Production held no such answer on the day this was written (458 answered,
-- all "one driver"), so nothing needs filling in; a row without the date reads
-- "not recorded" on the page. rejected_reason keeps the reason, as before.
ALTER TABLE driver_identity_link ADD COLUMN IF NOT EXISTS rejected_at timestamptz;
ALTER TABLE driver_identity_link ADD COLUMN IF NOT EXISTS rejected_by text;
