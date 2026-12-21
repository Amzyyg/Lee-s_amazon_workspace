-- Restore a 0039_down view first. RESTRICT keeps the live view safe if still dependent.
BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE raw.collection_batch, raw.current_batch, core.reporting_batch,
    core.reporting_ad_effective_batch, core.reporting_ad_expected_batch,
    mart.reporting_ad_daily_v2, mart.reporting_ad_effective_drift IN ACCESS EXCLUSIVE MODE NOWAIT;
DROP TRIGGER reporting_ad_effective_change ON raw.current_batch;
DROP TRIGGER reporting_ad_effective_change ON core.reporting_batch;
DROP TRIGGER reporting_ad_effective_change ON raw.collection_batch;
DROP TRIGGER reporting_ad_effective_delete ON raw.collection_batch;
DROP TRIGGER reporting_ad_effective_truncate ON raw.current_batch;
DROP TRIGGER reporting_ad_effective_truncate ON core.reporting_batch;
DROP TRIGGER reporting_ad_effective_truncate ON raw.collection_batch;
DROP FUNCTION core.reporting_ad_effective_truncate_event(), core.reporting_ad_effective_scope_event(),
    core.reporting_ad_effective_projection_event(), core.reporting_ad_effective_rebuild(),
    core.reporting_ad_effective_refresh(text,text,text);
DROP VIEW mart.reporting_ad_daily_v2, mart.reporting_ad_effective_drift, core.reporting_ad_expected_batch;
DROP TABLE core.reporting_ad_effective_batch;
COMMIT;
