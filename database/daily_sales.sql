USE nike_shop;

CREATE TABLE IF NOT EXISTS daily_sales_imports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  file_hash CHAR(64) NOT NULL,
  source_name VARCHAR(255) NOT NULL,
  row_count INT UNSIGNED NOT NULL,
  imported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY daily_sales_import_hash_unique (file_hash)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS daily_sales (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  import_id BIGINT UNSIGNED NOT NULL,
  import_row INT UNSIGNED NOT NULL,
  sale_date DATE NOT NULL,
  product_id VARCHAR(64) NOT NULL,
  product_name VARCHAR(160) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  total_amount DECIMAL(12, 2) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY daily_sales_import_row_unique (import_id, import_row),
  KEY daily_sales_date_index (sale_date),
  CONSTRAINT daily_sales_import_fk FOREIGN KEY (import_id)
    REFERENCES daily_sales_imports (id) ON DELETE CASCADE
) ENGINE=InnoDB;
