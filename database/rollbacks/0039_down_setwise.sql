BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE VIEW mart.reporting_ad_daily AS
WITH ad_datasets AS (
    SELECT c.dataset
    FROM raw.interface_catalog c
    WHERE c.interface_code IN ('035', '037', '038', '039', '040', '041', '042', '043',
                           '048', '049', '050', '051', '052', '053')
), current_pointers AS MATERIALIZED (
    SELECT p.dataset, p.source_account, p.scope_key, p.published_at,
           cp.batch_id AS projected_batch_id
    FROM ad_datasets c
    JOIN raw.current_batch p ON p.dataset = c.dataset
    LEFT JOIN core.reporting_batch cp ON cp.batch_id = p.batch_id AND cp.row_count > 0
), published_projections AS MATERIALIZED (
    SELECT h.dataset, h.source_account, h.scope_key, h.batch_id, h.finished_at
    FROM core.reporting_batch projected
    JOIN raw.collection_batch h ON h.batch_id = projected.batch_id
    WHERE projected.row_count > 0 AND h.status = 'published'
      AND h.dataset IN (SELECT dataset FROM ad_datasets)
), latest_fallback AS MATERIALIZED (
    SELECT DISTINCT ON (h.dataset, h.source_account, h.scope_key)
           h.dataset, h.source_account, h.scope_key, h.batch_id, h.finished_at
    FROM published_projections h
    JOIN current_pointers p USING (dataset, source_account, scope_key)
    WHERE p.projected_batch_id IS NULL
    ORDER BY h.dataset, h.source_account, h.scope_key, h.batch_id DESC
), effective_pointers AS MATERIALIZED (
    SELECT source_account, scope_key, published_at, projected_batch_id AS batch_id
    FROM current_pointers
    WHERE projected_batch_id IS NOT NULL
    UNION ALL
    SELECT p.source_account, p.scope_key, COALESCE(h.finished_at, p.published_at), h.batch_id
    FROM current_pointers p
    JOIN latest_fallback h USING (dataset, source_account, scope_key)
    WHERE p.projected_batch_id IS NULL
)
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM effective_pointers p
JOIN (
    SELECT * FROM core.reporting_ad_daily WHERE report_kind = 'campaign'
    UNION ALL
    SELECT * FROM core.reporting_ad_daily WHERE report_kind = 'product'
    UNION ALL
    SELECT * FROM core.reporting_ad_daily WHERE report_kind = 'keyword'
    UNION ALL
    SELECT * FROM core.reporting_ad_daily WHERE report_kind = 'target'
    UNION ALL
    SELECT * FROM core.reporting_ad_daily WHERE report_kind = 'placement'
    UNION ALL
    SELECT * FROM core.reporting_ad_daily WHERE report_kind = 'search_keyword'
    UNION ALL
    SELECT * FROM core.reporting_ad_daily WHERE report_kind = 'search_target'
) f ON f.batch_id = p.batch_id;

COMMENT ON VIEW mart.reporting_ad_daily IS
    'Advertising facts from the current nonempty projection, or the latest published nonempty projection for the same dataset, account and scope. Scopes without either projection yield no rows.';
GRANT SELECT ON mart.reporting_ad_daily TO yfn_reader, yfn_collector;
COMMIT;
