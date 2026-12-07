CREATE TABLE product_translations (
  product_id CHAR(36)    NOT NULL,
  locale     CHAR(2)     NOT NULL,
  name       VARCHAR(80) NOT NULL,
  PRIMARY KEY (product_id, locale),
  CONSTRAINT fk_translations_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_translations_locale CHECK (locale IN ('gl', 'en', 'pt'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO product_translations (product_id, locale, name)
SELECT entity_id, locale, LEFT(value, 80) FROM translations WHERE entity = 'product' AND field = 'name';

DROP TABLE translations;
