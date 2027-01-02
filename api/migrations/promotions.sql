CREATE TABLE IF NOT EXISTS pdg_promotion_price_events (
  product_id BIGINT UNSIGNED NOT NULL,
  at_ms BIGINT UNSIGNED NOT NULL,
  cents INT UNSIGNED NOT NULL CHECK (cents BETWEEN 1 AND 1000000000),
  PRIMARY KEY (product_id, at_ms),
  CONSTRAINT fk_ppe_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pdg_promotion_coverage (
  product_id BIGINT UNSIGNED NOT NULL,
  coverage_start_ms BIGINT UNSIGNED NOT NULL,
  verified_through_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (product_id),
  CONSTRAINT fk_pcv_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  CONSTRAINT chk_pcv_range CHECK (verified_through_ms >= coverage_start_ms)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pdg_promotion_costs (
  product_id BIGINT UNSIGNED NOT NULL,
  cost_cents INT UNSIGNED NOT NULL CHECK (cost_cents BETWEEN 1 AND 1000000000),
  margin_bp SMALLINT UNSIGNED NOT NULL CHECK (margin_bp <= 9999),
  verified_at_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (product_id),
  CONSTRAINT fk_pcs_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TRIGGER IF NOT EXISTS pdg_ppe_bu BEFORE UPDATE ON pdg_promotion_price_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='immutable price history';

CREATE TRIGGER IF NOT EXISTS pdg_ppe_bd BEFORE DELETE ON pdg_promotion_price_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='immutable price history';
