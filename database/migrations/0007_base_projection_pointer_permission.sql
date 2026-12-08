-- Base snapshot projection atomically replaces only the account/dataset publication pointers.
-- Historical raw/core records are retained. No ERP requests or business-row deletion.
BEGIN;
GRANT DELETE ON core.published_batch TO yfn_collector;
COMMIT;
