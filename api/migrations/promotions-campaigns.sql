CREATE TABLE IF NOT EXISTS pdg_promotions (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title         VARCHAR(120)    NOT NULL,
  starts_at_ms  BIGINT UNSIGNED NOT NULL,
  ends_at_ms    BIGINT UNSIGNED NOT NULL,
  mode          VARCHAR(10)     NOT NULL,
  value         INT UNSIGNED    NOT NULL,
  status        VARCHAR(12)     NOT NULL,
  created_at_ms BIGINT UNSIGNED NOT NULL,
  created_by    VARCHAR(128)    NOT NULL,

  INDEX idx_status_window (status, starts_at_ms, ends_at_ms),

  CONSTRAINT chk_title_nonempty
    CHECK (CHAR_LENGTH(title) >= 1),

  CONSTRAINT chk_time_range
    CHECK (ends_at_ms > starts_at_ms),

  CONSTRAINT chk_mode
    CHECK (mode IN ('amount', 'percent', 'target')),

  CONSTRAINT chk_value_range
    CHECK (value BETWEEN 1 AND 1000000000),

  CONSTRAINT chk_percent_cap
    CHECK (mode <> 'percent' OR value <= 10000),

  CONSTRAINT chk_status
    CHECK (status IN ('draft','scheduled','active','stopped','expired','failed')),

  CONSTRAINT chk_created_by_nonempty
    CHECK (CHAR_LENGTH(created_by) >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pdg_promotion_items (
  promotion_id    BIGINT UNSIGNED  NOT NULL,
  product_id      BIGINT UNSIGNED  NOT NULL,
  state           VARCHAR(10)      NOT NULL,

  prior_cents     INT UNSIGNED     NULL,
  regular_cents   INT UNSIGNED     NULL,
  price_cents     INT UNSIGNED     NULL,

  activated_at_ms BIGINT UNSIGNED  NULL,
  ended_at_ms     BIGINT UNSIGNED  NULL,

  active_product_id BIGINT UNSIGNED
    GENERATED ALWAYS AS (
      CASE WHEN state = 'active' THEN product_id ELSE NULL END
    ) STORED,

  PRIMARY KEY (promotion_id, product_id),

  CONSTRAINT fk_pi_promotion
    FOREIGN KEY (promotion_id) REFERENCES pdg_promotions(id)
    ON DELETE RESTRICT,

  CONSTRAINT fk_pi_product
    FOREIGN KEY (product_id) REFERENCES products(id)
    ON DELETE RESTRICT,

  CONSTRAINT chk_pi_state
    CHECK (state IN ('pending','active','stopped','expired','failed')),

  CONSTRAINT chk_pi_prior
    CHECK (prior_cents IS NULL OR prior_cents BETWEEN 1 AND 1000000000),

  CONSTRAINT chk_pi_regular
    CHECK (regular_cents IS NULL OR regular_cents BETWEEN 1 AND 1000000000),

  CONSTRAINT chk_pi_price
    CHECK (price_cents IS NULL OR price_cents BETWEEN 1 AND 1000000000),

  CONSTRAINT chk_pi_active_integrity
    CHECK (
      state <> 'active'
      OR (
        prior_cents   IS NOT NULL
        AND regular_cents IS NOT NULL
        AND price_cents   IS NOT NULL
        AND activated_at_ms IS NOT NULL
        AND price_cents < prior_cents
        AND price_cents < regular_cents
        AND ended_at_ms  IS NULL
      )
    ),

  UNIQUE KEY uq_pi_active_product (active_product_id),
  KEY ix_pi_product_state (product_id, state)

) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
