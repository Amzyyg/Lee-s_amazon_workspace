-- One-time provisioning of an independent read-only business-data login.
-- Run ONLY through docs/release/hermes-reader/03-create-reader.txt.
-- The SCRAM verifier token is replaced in memory; never store a live verifier here.
-- No default privileges, no role memberships, no raw/core/ops access.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '20s';
DO $preflight$
BEGIN
  IF current_database() <> 'yfn_data' THEN RAISE EXCEPTION 'WRONG_DATABASE'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hermes_reader') THEN RAISE EXCEPTION 'ROLE_ALREADY_EXISTS'; END IF;
  IF (SELECT count(*) FROM pg_hba_file_rules WHERE user_name = ARRAY['hermes_reader']) <> 6 THEN RAISE EXCEPTION 'HBA_GUARD_MISSING'; END IF;
  IF EXISTS (SELECT 1 FROM pg_hba_file_rules WHERE error IS NOT NULL) THEN RAISE EXCEPTION 'HBA_INVALID'; END IF;
END
$preflight$;
CREATE ROLE hermes_reader LOGIN PASSWORD '__SCRAM_VERIFIER__'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 3;
GRANT CONNECT ON DATABASE yfn_data TO hermes_reader;
GRANT USAGE ON SCHEMA mart TO hermes_reader;
GRANT SELECT ON TABLE
  mart.shops,
  mart.listings,
  mart.listings_enriched,
  mart.exchange_rates,
  mart.product_categories,
  mart.sales_category_descendants,
  mart.reporting_sales_daily,
  mart.reporting_ad_daily,
  mart.reporting_ad_details,
  mart.reporting_coverage,
  mart.fba_inventory_current,
  mart.fba_daily_ledger,
  mart.fba_movement_event,
  mart.fba_publications,
  mart.domestic_inventory_current,
  mart.domestic_inventory_publications,
  mart.fba_transit,
  mart.fba_transit_publication,
  mart.product_reviews,
  mart.product_return_orders,
  mart.product_voice_of_customer,
  mart.product_review_publications,
  mart.market_traffic_week,
  mart.market_traffic_publication,
  mart.keyword_rank_daily,
  mart.competitor_snapshot_daily,
  mart.top100_snapshot,
  mart.top100_product,
  mart.promotion_calendar_event,
  mart.promotion_calendar_source
TO hermes_reader;
ALTER ROLE hermes_reader SET default_transaction_read_only = on;
ALTER ROLE hermes_reader SET search_path = pg_catalog, mart;
ALTER ROLE hermes_reader SET statement_timeout = '20s';
ALTER ROLE hermes_reader SET lock_timeout = '2s';
ALTER ROLE hermes_reader SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE hermes_reader SET idle_session_timeout = '120s';
ALTER ROLE hermes_reader SET work_mem = '4MB';
ALTER ROLE hermes_reader SET max_parallel_workers_per_gather = 0;
COMMENT ON ROLE hermes_reader IS 'Hermes business analysis: SELECT on explicit mart allowlist only; no business writes, no raw/core/ops, no role memberships. Remote access separately gated.';
DO $verify$
DECLARE n integer;
BEGIN
  IF has_database_privilege('hermes_reader','yfn_data','CREATE') OR has_database_privilege('hermes_reader','yfn_data','TEMP') THEN RAISE EXCEPTION 'DATABASE_WRITE_PRIVILEGE'; END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND has_schema_privilege('hermes_reader',oid,'CREATE')) THEN RAISE EXCEPTION 'SCHEMA_CREATE_PRIVILEGE'; END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='hermes_reader')) THEN RAISE EXCEPTION 'UNEXPECTED_MEMBERSHIP'; END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname IN ('raw','core','ops') AND has_schema_privilege('hermes_reader',oid,'USAGE')) THEN RAISE EXCEPTION 'PRIVATE_SCHEMA_ACCESS'; END IF;
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
   WHERE s.nspname='mart' AND c.relkind IN ('r','v','m','p','f') AND has_table_privilege('hermes_reader',c.oid,'SELECT');
  IF n <> 30 THEN RAISE EXCEPTION 'SELECT_ALLOWLIST_COUNT'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname IN ('raw','core','mart','ops','public') AND c.relkind IN ('r','v','m','p','f') AND has_table_privilege('hermes_reader',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')) THEN RAISE EXCEPTION 'BUSINESS_WRITE_PRIVILEGE'; END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname IN ('raw','core','mart','ops','public') AND has_function_privilege('hermes_reader',p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'CUSTOM_FUNCTION_ACCESS'; END IF;
END
$verify$;
COMMIT;
SELECT json_build_object('status','created','role','hermes_reader','allowed_objects',30,'business_writes',false,'network_opened',false);
