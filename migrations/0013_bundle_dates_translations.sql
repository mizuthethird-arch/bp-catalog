ALTER TABLE bundles
  ADD COLUMN starts_on DATE NULL,
  ADD COLUMN ends_on DATE NULL,
  ADD COLUMN translations JSON NULL;
