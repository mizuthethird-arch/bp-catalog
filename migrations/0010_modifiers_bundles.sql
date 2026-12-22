CREATE TABLE modifier_groups (
  id          CHAR(36)         NOT NULL,
  venue_id    CHAR(36)         NOT NULL,
  name        VARCHAR(40)      NOT NULL,
  min_choices TINYINT UNSIGNED NOT NULL,
  max_choices TINYINT UNSIGNED NOT NULL,
  created_at  DATETIME(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_modifier_groups_venue (venue_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE modifiers (
  id                CHAR(36)     NOT NULL,
  group_id          CHAR(36)     NOT NULL,
  name              VARCHAR(40)  CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  price_delta_cents INT UNSIGNED NOT NULL DEFAULT 0,
  sort              SMALLINT     NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_modifiers_name (group_id, name),
  CONSTRAINT fk_modifiers_group FOREIGN KEY (group_id) REFERENCES modifier_groups (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_modifier_groups (
  product_id CHAR(36) NOT NULL,
  group_id   CHAR(36) NOT NULL,
  sort       SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, group_id),
  CONSTRAINT fk_product_modifier_groups_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_product_modifier_groups_group FOREIGN KEY (group_id) REFERENCES modifier_groups (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE bundles (
  id           CHAR(36)     NOT NULL,
  venue_id     CHAR(36)     NOT NULL,
  name         VARCHAR(80)  NOT NULL,
  description  VARCHAR(500) NULL,
  price_cents  INT UNSIGNED NOT NULL,
  is_active    TINYINT(1)   NOT NULL DEFAULT 1,
  days         JSON         NOT NULL,
  starts_at    CHAR(5)      NOT NULL,
  ends_at      CHAR(5)      NOT NULL,
  course_names JSON         NOT NULL,
  created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_bundles_venue (venue_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE bundle_items (
  id                CHAR(36)         NOT NULL,
  bundle_id         CHAR(36)         NOT NULL,
  course            TINYINT UNSIGNED NOT NULL,
  variant_id        CHAR(36)         NOT NULL,
  price_delta_cents INT UNSIGNED     NOT NULL DEFAULT 0,
  sort              SMALLINT         NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bundle_items_variant (bundle_id, course, variant_id),
  CONSTRAINT fk_bundle_items_bundle FOREIGN KEY (bundle_id) REFERENCES bundles (id) ON DELETE CASCADE,
  CONSTRAINT fk_bundle_items_variant FOREIGN KEY (variant_id) REFERENCES product_variants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
