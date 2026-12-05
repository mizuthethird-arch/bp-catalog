CREATE TABLE categories (
  id        CHAR(36)    NOT NULL,
  venue_id  CHAR(36)    NOT NULL,
  name      VARCHAR(40) NOT NULL,
  slug      VARCHAR(40) NOT NULL,
  sort      SMALLINT    NOT NULL DEFAULT 0,
  is_active TINYINT(1)  NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_slug (venue_id, slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
  id                 CHAR(36)    NOT NULL,
  venue_id           CHAR(36)    NOT NULL,
  category_id        CHAR(36)    NOT NULL,
  name               VARCHAR(80) NOT NULL,
  description        TEXT        NULL,
  badge              VARCHAR(20) NULL,
  channel_visibility VARCHAR(10) NOT NULL DEFAULT 'all',
  is_available       TINYINT(1)  NOT NULL DEFAULT 1,
  sold_out_reason    VARCHAR(12) NULL,
  sold_out_at        DATETIME(3) NULL,
  sort               SMALLINT    NOT NULL DEFAULT 0,
  archived_at        DATETIME(3) NULL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_products_venue (venue_id, category_id, sort),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_variants (
  id          CHAR(36)     NOT NULL,
  product_id  CHAR(36)     NOT NULL,
  name        VARCHAR(40)  NOT NULL,
  price_cents INT          NOT NULL,
  vat_rate    DECIMAL(4,2) NOT NULL DEFAULT 10.00,
  sku         VARCHAR(32)  NULL,
  is_default  TINYINT(1)   NOT NULL DEFAULT 0,
  sort        SMALLINT     NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  CONSTRAINT fk_variants_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_variants_price CHECK (price_cents >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE allergens (
  code    VARCHAR(16) NOT NULL,
  name_es TEXT        NOT NULL,
  name_gl TEXT        NOT NULL,
  icon    TEXT        NULL,
  PRIMARY KEY (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_allergens (
  product_id    CHAR(36)    NOT NULL,
  allergen_code VARCHAR(16) NOT NULL,
  may_contain   TINYINT(1)  NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, allergen_code),
  CONSTRAINT fk_product_allergens_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_product_allergens_allergen FOREIGN KEY (allergen_code) REFERENCES allergens (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The 14 allergens of Regulation (EU) 1169/2011, Annex II.
INSERT INTO allergens (code, name_es, name_gl) VALUES
  ('gluten', 'Cereales con gluten', 'Cereais con glute'),
  ('crustaceos', 'Crustáceos', 'Crustáceos'),
  ('huevo', 'Huevos', 'Ovos'),
  ('pescado', 'Pescado', 'Peixe'),
  ('cacahuetes', 'Cacahuetes', 'Cacahuetes'),
  ('soja', 'Soja', 'Soia'),
  ('leche', 'Leche', 'Leite'),
  ('frutos_secos', 'Frutos de cáscara', 'Froitos de casca'),
  ('apio', 'Apio', 'Apio'),
  ('mostaza', 'Mostaza', 'Mostaza'),
  ('sesamo', 'Sésamo', 'Sésamo'),
  ('sulfitos', 'Sulfitos', 'Sulfitos'),
  ('altramuces', 'Altramuces', 'Altramuces'),
  ('moluscos', 'Moluscos', 'Moluscos');
