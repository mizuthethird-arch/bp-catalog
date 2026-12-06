CREATE TABLE product_media (
  id           CHAR(36)    NOT NULL,
  product_id   CHAR(36)    NOT NULL,
  content_type VARCHAR(24) NOT NULL,
  bytes        MEDIUMBLOB  NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_media_product (product_id),
  CONSTRAINT fk_media_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_media_type CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_translations (
  product_id CHAR(36)    NOT NULL,
  locale     CHAR(2)     NOT NULL,
  name       VARCHAR(80) NOT NULL,
  PRIMARY KEY (product_id, locale),
  CONSTRAINT fk_translations_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_translations_locale CHECK (locale IN ('gl', 'en', 'pt'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE daily_features (
  venue_id   CHAR(36)    NOT NULL,
  product_id CHAR(36)    NOT NULL,
  kind       VARCHAR(16) NOT NULL,
  position   TINYINT     NOT NULL,
  PRIMARY KEY (venue_id, product_id),
  KEY idx_daily_venue_kind (venue_id, kind, position),
  CONSTRAINT fk_daily_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_daily_kind CHECK (kind IN ('plato_del_dia', 'special'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
