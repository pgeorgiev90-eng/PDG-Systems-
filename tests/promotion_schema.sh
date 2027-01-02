#!/usr/bin/env bash
set -euo pipefail

sql(){ docker exec -i "$DB_CONTAINER" mariadb -uroot -pfixture promotions_test "$@"; }

sql <<'SQL'
CREATE TABLE IF NOT EXISTS products (
  id BIGINT UNSIGNED PRIMARY KEY
) ENGINE=InnoDB;
INSERT IGNORE INTO products VALUES (1);
SQL

sql < api/migrations/promotions.sql
sql < api/migrations/promotions.sql

count=$(sql -N -e "SELECT COUNT(*) FROM pdg_promotion_price_events;")
[ "$count" -eq 0 ] || exit 1

sql -e "INSERT INTO pdg_promotion_price_events VALUES (1,100,8000);"

reject(){ if sql -e "$1"; then exit 1; fi; }

reject "UPDATE pdg_promotion_price_events SET cents=999 WHERE product_id=1;"
reject "DELETE FROM pdg_promotion_price_events WHERE product_id=1;"
reject "REPLACE INTO pdg_promotion_price_events VALUES (1,100,1);"
reject "INSERT INTO pdg_promotion_price_events VALUES (1,200,0);"
reject "INSERT INTO pdg_promotion_price_events VALUES (2,200,500);"

cents=$(sql -N -e "SELECT cents FROM pdg_promotion_price_events WHERE product_id=1;")
[ "$cents" -eq 8000 ] || exit 1

echo PROMOTIONS_SCHEMA_OK
