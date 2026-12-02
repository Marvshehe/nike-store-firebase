CREATE DATABASE IF NOT EXISTS nike_shop
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE nike_shop;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(60) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL DEFAULT 'customer',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY users_email_unique (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(64) NOT NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  name VARCHAR(160) NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  category VARCHAR(40) NOT NULL,
  product_status VARCHAR(24) NOT NULL DEFAULT '',
  stock_status VARCHAR(16) NOT NULL DEFAULT 'in_stock',
  image VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  PRIMARY KEY (id),
  KEY products_category_index (category)
) ENGINE=InnoDB;

SET @role_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'role'
);
SET @role_migration = IF(
  @role_exists = 0,
  'ALTER TABLE users ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT ''customer''',
  'SELECT 1'
);
PREPARE role_statement FROM @role_migration;
EXECUTE role_statement;
DEALLOCATE PREPARE role_statement;

SET @active_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'is_active'
);
SET @active_migration = IF(
  @active_exists = 0,
  'ALTER TABLE users ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1',
  'SELECT 1'
);
PREPARE active_statement FROM @active_migration;
EXECUTE active_statement;
DEALLOCATE PREPARE active_statement;

SET @stock_status_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'products' AND column_name = 'stock_status'
);
SET @stock_status_migration = IF(
  @stock_status_exists = 0,
  'ALTER TABLE products ADD COLUMN stock_status VARCHAR(16) NOT NULL DEFAULT ''in_stock''',
  'SELECT 1'
);
PREPARE stock_status_statement FROM @stock_status_migration;
EXECUTE stock_status_statement;
DEALLOCATE PREPARE stock_status_statement;

SET @sort_order_exists = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'products'
    AND column_name = 'sort_order'
);
SET @sort_order_migration = IF(
  @sort_order_exists = 0,
  'ALTER TABLE products ADD COLUMN sort_order INT UNSIGNED NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE sort_order_statement FROM @sort_order_migration;
EXECUTE sort_order_statement;
DEALLOCATE PREPARE sort_order_statement;

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_number VARCHAR(32) NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  customer_name VARCHAR(60) NOT NULL,
  customer_email VARCHAR(254) NOT NULL,
  customer_address VARCHAR(500) NOT NULL DEFAULT '',
  payment_method VARCHAR(16) NOT NULL,
  payment_status VARCHAR(16) NOT NULL DEFAULT 'pending',
  order_status VARCHAR(16) NOT NULL DEFAULT 'pending',
  subtotal DECIMAL(10, 2) NOT NULL,
  discount DECIMAL(10, 2) NOT NULL DEFAULT 0,
  total DECIMAL(10, 2) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY orders_number_unique (order_number),
  KEY orders_created_index (created_at),
  KEY orders_user_index (user_id),
  CONSTRAINT orders_user_fk FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

SET @customer_address_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'orders'
    AND column_name = 'customer_address'
);
SET @customer_address_migration = IF(
  @customer_address_exists = 0,
  'ALTER TABLE orders ADD COLUMN customer_address VARCHAR(500) NOT NULL DEFAULT '''' AFTER customer_email',
  'SELECT 1'
);
PREPARE customer_address_statement FROM @customer_address_migration;
EXECUTE customer_address_statement;
DEALLOCATE PREPARE customer_address_statement;

CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  product_id VARCHAR(64) NULL,
  product_name VARCHAR(160) NOT NULL,
  product_image VARCHAR(255) NOT NULL DEFAULT '',
  quantity INT UNSIGNED NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  PRIMARY KEY (id),
  KEY order_items_order_index (order_id),
  KEY order_items_product_index (product_id),
  CONSTRAINT order_items_order_fk FOREIGN KEY (order_id)
    REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT order_items_product_fk FOREIGN KEY (product_id)
    REFERENCES products (id) ON DELETE SET NULL
) ENGINE=InnoDB;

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

SET @product_image_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'order_items'
    AND column_name = 'product_image'
);
SET @product_image_migration = IF(
  @product_image_exists = 0,
  'ALTER TABLE order_items ADD COLUMN product_image VARCHAR(255) NOT NULL DEFAULT '''' AFTER product_name',
  'SELECT 1'
);
PREPARE product_image_statement FROM @product_image_migration;
EXECUTE product_image_statement;
DEALLOCATE PREPARE product_image_statement;

UPDATE order_items oi
JOIN products p ON p.id = oi.product_id
SET oi.product_image = p.image
WHERE oi.product_image = '';

DELETE FROM products
WHERE id IN ('uaa-splatter', 'uaa-fade', 'uaa-forest', 'uaa-mesh', 'uaa-palms', 'uaa-sunset');

INSERT INTO products
  (id, sort_order, name, price, category, product_status, image, description)
VALUES
  ('nike-gt-cut-3', 1, 'Nike Zoom GT Cut 3', 8995.00, 'basketball', 'new',
   'img/products/gt-cut-3.jpg',
   'Built for quick cuts and sudden stops, the GT Cut 3 pairs a responsive ride with a lightweight, supportive upper for all-game movement.'),
  ('nike-ja-2', 2, 'Nike Ja 2', 7495.00, 'basketball', 'popular',
   'img/products/ja-2.jpg',
   'A low-profile basketball shoe made for explosive takeoffs, sharp direction changes, and confident court control.'),
  ('nike-jordan-38', 3, 'Air Jordan XXXVIII', 9995.00, 'basketball', '',
   'img/products/jordan-38.jpg',
   'A supportive high-top built for hard landings and quick transitions, with a cushioned platform for all four quarters.'),
  ('nike-kd-16', 4, 'Nike KD 16', 8495.00, 'basketball', 'sale',
   'img/products/kd-16.jpg',
   'Lightweight support and responsive cushioning combine in a versatile basketball shoe made for scoring from anywhere.'),
  ('nike-book-1', 5, 'Nike Book 1', 7995.00, 'basketball', 'new',
   'img/products/book-1.jpg',
   'A modern basketball shoe with a secure fit, low-to-the-ground feel, and durable traction for precise footwork.'),
  ('nike-gt-cut-3-ep', 6, 'Nike Zoom GT Cut 3 EP', 9295.00, 'basketball', 'popular',
   'img/products/gt-cut-3.jpg',
   'A court-ready GT Cut 3 edition with responsive cushioning and a supportive fit for fast changes of direction.'),
  ('nike-ja-2-ep', 7, 'Nike Ja 2 EP', 7795.00, 'basketball', 'new',
   'img/products/ja-2.jpg',
   'A lightweight Ja 2 edition designed for quick takeoffs, sharp cuts, and confident play on indoor and outdoor courts.'),
  ('nike-jordan-38-se', 8, 'Air Jordan XXXVIII SE', 10495.00, 'basketball', 'popular',
   'img/products/jordan-38.jpg',
   'An elevated Jordan XXXVIII edition with secure ankle support and cushioned landings for explosive play.'),
  ('nike-kd-16-ep', 9, 'Nike KD 16 EP', 8795.00, 'basketball', '',
   'img/products/kd-16.jpg',
   'A versatile KD 16 edition pairing responsive cushioning with a stable fit for all-around scoring and defense.'),
  ('nike-book-1-ep', 10, 'Nike Book 1 EP', 8295.00, 'basketball', 'sale',
   'img/products/book-1.jpg',
   'A durable Book 1 edition with court-gripping traction and a locked-in feel for precise footwork.')
ON DUPLICATE KEY UPDATE
  sort_order = VALUES(sort_order),
  name = VALUES(name),
  price = VALUES(price),
  category = VALUES(category),
  product_status = VALUES(product_status),
  image = VALUES(image),
  description = VALUES(description);
