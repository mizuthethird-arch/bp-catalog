CREATE TABLE price_rules (
  id         CHAR(36)     NOT NULL,
  venue_id   CHAR(36)     NOT NULL,
  name       VARCHAR(80)  NOT NULL,
  kind       VARCHAR(10)  NOT NULL,
  value      INT UNSIGNED NOT NULL,
  scope      VARCHAR(10)  NOT NULL,
  target_id  CHAR(36)     NULL,
  days       JSON         NOT NULL,
  starts_at  CHAR(5)      NOT NULL,
  ends_at    CHAR(5)      NOT NULL,
  channels   JSON         NOT NULL,
  is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  created_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_price_rules_venue (venue_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
