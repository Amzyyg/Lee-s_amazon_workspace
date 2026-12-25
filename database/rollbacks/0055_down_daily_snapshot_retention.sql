-- Local source only: execute separately when server database changes are authorized.
-- Revert the collector first. This rollback loses accumulated daily snapshot history.
BEGIN;
SET LOCAL lock_timeout = '10s';

DROP VIEW mart.buyer_voice_daily;
DROP VIEW mart.fba_inventory_age_daily;
DROP VIEW mart.domestic_inventory_daily;
DROP VIEW mart.daily_snapshot_publication;

DROP TABLE core.buyer_voice_daily;
DROP TABLE core.fba_inventory_age_daily;
DROP TABLE core.domestic_inventory_daily;
DROP TABLE core.daily_snapshot_publication;

COMMIT;
