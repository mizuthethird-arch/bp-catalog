ALTER TABLE daily_features DROP CHECK chk_daily_kind;
ALTER TABLE daily_features
  DROP PRIMARY KEY,
  ADD COLUMN id CHAR(36) NULL FIRST,
  ADD COLUMN business_date DATE NULL AFTER venue_id,
  ADD COLUMN note VARCHAR(120) NULL;

UPDATE daily_features
   SET id = UUID(), business_date = CURRENT_DATE(), kind = IF(kind = 'special', 'temporada', kind);

ALTER TABLE daily_features
  MODIFY id CHAR(36) NOT NULL,
  MODIFY business_date DATE NOT NULL,
  ADD PRIMARY KEY (id),
  ADD UNIQUE KEY uq_daily_day_product (venue_id, business_date, product_id),
  ADD CONSTRAINT chk_daily_kind CHECK (kind IN ('plato_del_dia', 'temporada', 'de_la_casa'));

ALTER TABLE daily_features DROP INDEX idx_daily_venue_kind, ADD KEY idx_daily_day (venue_id, business_date, kind, position);
