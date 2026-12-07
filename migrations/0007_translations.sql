CREATE TABLE translations (
  entity    VARCHAR(16) NOT NULL,
  entity_id CHAR(36)    NOT NULL,
  locale    CHAR(2)     NOT NULL,
  field     VARCHAR(16) NOT NULL,
  value     TEXT        NOT NULL,
  PRIMARY KEY (entity, entity_id, locale, field),
  CONSTRAINT chk_texts_entity CHECK (entity IN ('category', 'product', 'variant', 'daily_feature')),
  CONSTRAINT chk_texts_locale CHECK (locale IN ('gl', 'en', 'pt')),
  CONSTRAINT chk_texts_field CHECK (field IN ('name', 'description', 'note'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO translations (entity, entity_id, locale, field, value)
SELECT 'product', product_id, locale, 'name', name FROM product_translations;

DROP TABLE product_translations;
