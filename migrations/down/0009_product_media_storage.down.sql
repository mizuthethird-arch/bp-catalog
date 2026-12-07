DROP TABLE product_media;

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
