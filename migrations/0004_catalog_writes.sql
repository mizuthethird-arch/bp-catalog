ALTER TABLE product_variants ADD CONSTRAINT uq_variants_name UNIQUE (product_id, name);

CREATE TABLE product_pairings (
  product_id        CHAR(36) NOT NULL,
  paired_product_id CHAR(36) NOT NULL,
  PRIMARY KEY (product_id, paired_product_id),
  CONSTRAINT fk_pairings_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_pairings_paired FOREIGN KEY (paired_product_id) REFERENCES products (id),
  CONSTRAINT chk_pairings_not_self CHECK (product_id <> paired_product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE price_history (
  id              CHAR(36)    NOT NULL,
  product_id      CHAR(36)    NOT NULL,
  variant_name    VARCHAR(40) NOT NULL,
  old_price_cents INT         NULL,
  new_price_cents INT         NOT NULL,
  changed_by      VARCHAR(64) NOT NULL,
  changed_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_price_history_product (product_id, changed_at),
  CONSTRAINT fk_price_history_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_price_history_new CHECK (new_price_cents >= 0),
  CONSTRAINT chk_price_history_old CHECK (old_price_cents IS NULL OR old_price_cents >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
