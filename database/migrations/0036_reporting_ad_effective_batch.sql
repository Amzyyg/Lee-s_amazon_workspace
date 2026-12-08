BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

CREATE INDEX IF NOT EXISTS collection_batch_published_scope
    ON raw.collection_batch (dataset, source_account, scope_key, batch_id DESC)
    WHERE status = 'published';

CREATE OR REPLACE VIEW mart.reporting_ad_daily AS
SELECT p.source_account, p.scope_key, COALESCE(fallback.finished_at, p.published_at) AS published_at, f.*
FROM raw.interface_catalog c
JOIN raw.current_batch p ON p.dataset = c.dataset
LEFT JOIN core.reporting_batch current_projection
    ON current_projection.batch_id = p.batch_id AND current_projection.row_count > 0
LEFT JOIN LATERAL (
    SELECT h.batch_id, h.finished_at
    FROM raw.collection_batch h
    JOIN core.reporting_batch projected ON projected.batch_id = h.batch_id AND projected.row_count > 0
    WHERE current_projection.batch_id IS NULL
      AND h.dataset = p.dataset AND h.source_account = p.source_account AND h.scope_key = p.scope_key
      AND h.status = 'published'
    ORDER BY h.batch_id DESC
    LIMIT 1
) fallback ON true
JOIN core.reporting_ad_daily f ON f.batch_id = COALESCE(current_projection.batch_id, fallback.batch_id)
-- Advertising interfaces projected by reporting_project.AD_SOURCES.
WHERE c.interface_code IN ('035', '037', '038', '039', '040', '041', '042', '043',
                           '048', '049', '050', '051', '052', '053');

COMMENT ON VIEW mart.reporting_ad_daily IS
    'Advertising facts from the current nonempty projection, or the latest published nonempty projection for the same dataset, account and scope. Scopes without either projection yield no rows.';
GRANT SELECT ON mart.reporting_ad_daily TO yfn_reader, yfn_collector;
COMMIT;
