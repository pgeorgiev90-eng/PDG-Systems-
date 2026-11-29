CREATE TABLE IF NOT EXISTS pdg_price_run (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    scheduled_for DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY price_schedule_slot (scheduled_for)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pdg_price_job (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    run_id BIGINT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NOT NULL,
    own_price DECIMAL(12,2) NULL,
    currency CHAR(3) NOT NULL,
    status ENUM('pending','running','done','failed') NOT NULL DEFAULT 'pending',
    assigned_to VARCHAR(64) NULL,
    lease_expires_at DATETIME NULL,
    completed_at DATETIME NULL,
    UNIQUE KEY price_run_product (run_id,product_id),
    KEY price_lease (status,lease_expires_at,id),
    KEY price_product_history (product_id,status,completed_at,id),
    FOREIGN KEY (run_id) REFERENCES pdg_price_run(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pdg_price_offer (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    job_id BIGINT UNSIGNED NOT NULL,
    source_hash BINARY(32) NOT NULL,
    merchant VARCHAR(190) NOT NULL,
    source_url VARCHAR(2048) NOT NULL,
    price DECIMAL(12,2) NOT NULL,
    delivery DECIMAL(12,2) NULL,
    currency CHAR(3) NOT NULL,
    availability ENUM('in_stock','out_of_stock','unknown') NOT NULL,
    match_status ENUM('confirmed','review','rejected') NOT NULL,
    evidence TEXT NOT NULL,
    found_by VARCHAR(64) NOT NULL,
    reviewed_by VARCHAR(64) NULL,
    observed_at DATETIME NOT NULL,
    UNIQUE KEY price_offer_source (job_id,source_hash),
    KEY price_offer_comparison (job_id,currency,match_status,availability,price),
    FOREIGN KEY (job_id) REFERENCES pdg_price_job(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
