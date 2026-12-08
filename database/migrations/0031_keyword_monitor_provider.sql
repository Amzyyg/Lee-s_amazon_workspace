-- Keyword monitoring: explicitly selected source, default Sorftime, no automatic fallback.
BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE ops.keyword_monitor_configuration
 ADD COLUMN provider_id text NOT NULL DEFAULT 'sorftime-legacy'
 CHECK (provider_id IN ('sorftime-legacy', 'xydc'));
COMMENT ON COLUMN ops.keyword_monitor_configuration.provider_id IS
 'The only provider collected and displayed for this project/site. Existing configurations start on Sorftime; old observations remain untouched.';

-- Sorftime requests page 1, not a date range. NULL is an unspecified request bound, not a missing source date.
ALTER TABLE raw.keyword_rank_response ALTER COLUMN window_from DROP NOT NULL;
ALTER TABLE raw.keyword_rank_response ALTER COLUMN window_to DROP NOT NULL;

-- Keep the existing preferred-source view unchanged for other readers. This module selects one provider explicitly.
CREATE VIEW mart.keyword_rank_daily_by_provider AS
 SELECT DISTINCT ON (project_id, site_code, asin, keyword, source_date, position_type, provider_id)
    project_id, site_code, asin, keyword, source_date, position_type, total_rank, page, page_rank,
    observed_time, provider_id, collected_at, source_response_id
 FROM core.keyword_rank_observation
 ORDER BY project_id, site_code, asin, keyword, source_date, position_type, provider_id,
          observed_time DESC NULLS LAST, collected_at DESC, source_response_id DESC;
COMMENT ON VIEW mart.keyword_rank_daily_by_provider IS
 'One daily observation per scope/ASIN/keyword/position/provider. Consumers must filter the selected provider; no cross-provider replacement.';
GRANT SELECT ON mart.keyword_rank_daily_by_provider TO yfn_reader;

COMMIT;
