CREATE INDEX CONCURRENTLY IF NOT EXISTS reporting_ad_fact_market_index
    ON core.reporting_ad_daily (market_id, report_kind, business_date, batch_id);

BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM pg_catalog.pg_index i
        WHERE i.indexrelid = pg_catalog.to_regclass('core.reporting_ad_fact_market_index')
          AND i.indrelid = 'core.reporting_ad_daily'::regclass
          AND i.indisvalid AND i.indisready AND i.indislive
          AND pg_catalog.pg_get_indexdef(i.indexrelid) =
              'CREATE INDEX reporting_ad_fact_market_index ON core.reporting_ad_daily USING btree (market_id, report_kind, business_date, batch_id)'
    ) THEN
        RAISE EXCEPTION 'Missing, unusable or mismatched core.reporting_ad_fact_market_index'
            USING HINT = 'Inspect pg_index and pg_get_indexdef. For an invalid index with the exact intended definition, run REINDEX INDEX CONCURRENTLY core.reporting_ad_fact_market_index and retry.';
    END IF;
END $$;
COMMIT;
