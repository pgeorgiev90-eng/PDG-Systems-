#!/usr/bin/env bash
set -euo pipefail

sql(){ docker exec -i "$DB_CONTAINER" mariadb -uroot -pfixture promotions_test "$@"; }

sql < api/migrations/promotions-campaigns.sql
sql < api/migrations/promotions-campaigns.sql

sql -e "INSERT INTO pdg_promotions(title,starts_at_ms,ends_at_ms,mode,value,status,created_at_ms,created_by) VALUES ('a',100,200,'percent',1000,'scheduled',50,'fixture'),('b',100,200,'percent',1000,'scheduled',50,'fixture');"

sql -e "INSERT INTO pdg_promotion_items(promotion_id,product_id,state,prior_cents,regular_cents,price_cents,activated_at_ms) VALUES(1,1,'active',1000,1000,900,100);"

if sql -e "INSERT INTO pdg_promotion_items(promotion_id,product_id,state,prior_cents,regular_cents,price_cents,activated_at_ms) VALUES(2,1,'active',1000,1000,800,110);"; then exit 1; fi

sql -e "INSERT INTO pdg_promotion_items(promotion_id,product_id,state,prior_cents,regular_cents,price_cents,activated_at_ms) VALUES(2,2,'active',1000,1000,900,100);"

sql -e "UPDATE pdg_promotion_items SET state='stopped' WHERE promotion_id=1 AND product_id=1;"
sql -e "INSERT INTO pdg_promotion_items(promotion_id,product_id,state,prior_cents,regular_cents,price_cents,activated_at_ms) VALUES(2,1,'active',1000,1000,800,150);"

count=$(sql -Nse "SELECT COUNT(*) FROM pdg_promotion_items WHERE state='active';")
[ "$count" -eq 2 ] || { echo "FAIL: expected 2 active, got $count"; exit 1; }

echo CAMPAIGN_OK
