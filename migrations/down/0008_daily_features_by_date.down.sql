DELETE FROM daily_features
 WHERE business_date <> (SELECT latest FROM (SELECT MAX(business_date) AS latest FROM daily_features) AS newest);

ALTER TABLE daily_features DROP CHECK chk_daily_kind;
UPDATE daily_features SET kind = IF(kind = 'plato_del_dia', kind, 'special');

ALTER TABLE daily_features
  DROP PRIMARY KEY,
  DROP INDEX uq_daily_day_product,
  DROP INDEX idx_daily_day,
  DROP COLUMN id,
  DROP COLUMN business_date,
  DROP COLUMN note,
  ADD PRIMARY KEY (venue_id, product_id),
  ADD KEY idx_daily_venue_kind (venue_id, kind, position),
  ADD CONSTRAINT chk_daily_kind CHECK (kind IN ('plato_del_dia', 'special'));
