ALTER TABLE products ADD COLUMN allergens_confirmed_at DATETIME(3) NULL;

UPDATE products SET allergens_confirmed_at = NOW(3);
