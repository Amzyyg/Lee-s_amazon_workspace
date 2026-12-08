-- Minimal projection input permissions; no schema/data changes and no version bump.
BEGIN;
GRANT USAGE ON SCHEMA mart TO yfn_collector;
GRANT SELECT ON mart.shops TO yfn_collector;
COMMIT;
