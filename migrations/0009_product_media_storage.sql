DROP TABLE product_media;

CREATE TABLE product_media (
  id          CHAR(36)          NOT NULL,
  product_id  CHAR(36)          NOT NULL,
  storage_key VARCHAR(200)      NOT NULL,
  mime        VARCHAR(24)       NOT NULL,
  width       SMALLINT UNSIGNED NULL,
  height      SMALLINT UNSIGNED NULL,
  bytes       INT UNSIGNED      NOT NULL,
  position    TINYINT UNSIGNED  NOT NULL DEFAULT 0,
  status      VARCHAR(10)       NOT NULL DEFAULT 'pending',
  created_at  DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_media_product (product_id, status, position),
  KEY idx_media_pending (status, created_at),
  CONSTRAINT fk_media_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_media_mime CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT chk_media_status CHECK (status IN ('pending', 'ready'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
