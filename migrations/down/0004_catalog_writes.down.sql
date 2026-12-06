DROP TABLE price_history;
DROP TABLE product_pairings;
ALTER TABLE product_variants ADD KEY idx_variants_product (product_id), DROP INDEX uq_variants_name;
