BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL search_path = pg_catalog, pg_temp;
LOCK TABLE core.reporting_ad_daily IN SHARE UPDATE EXCLUSIVE MODE NOWAIT;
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

CREATE OR REPLACE VIEW mart.reporting_ad_daily AS
SELECT e.source_account, e.scope_key, e.published_at, f.*
FROM core.reporting_ad_effective_batch e JOIN core.reporting_ad_daily f USING (batch_id);

COMMENT ON VIEW mart.reporting_ad_daily IS
    'Advertising facts from the current nonempty projection, or the latest published nonempty projection for the same dataset, account and scope. Scopes without either projection yield no rows.';
GRANT SELECT ON mart.reporting_ad_daily TO yfn_reader, yfn_collector;
COMMIT;
