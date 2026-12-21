-- One snapshot for pointer identity, full rows and all 30 daily multiset differences. Source: checked sol2-pointer-equivalence.sql.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH original_pointers AS MATERIALIZED (
SELECT p.dataset, p.source_account, p.scope_key, COALESCE(fallback.finished_at, p.published_at) AS published_at, COALESCE(current_projection.batch_id, fallback.batch_id) AS batch_id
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
-- Advertising interfaces projected by reporting_project.AD_SOURCES.
WHERE c.interface_code IN ('035', '037', '038', '039', '040', '041', '042', '043',
                           '048', '049', '050', '051', '052', '053')
), original AS MATERIALIZED (
    SELECT dataset, source_account, scope_key, published_at, batch_id FROM original_pointers WHERE batch_id IS NOT NULL
), candidate AS MATERIALIZED (SELECT dataset,source_account,scope_key,published_at,batch_id FROM core.reporting_ad_effective_batch)
SELECT json_build_object('original',(SELECT count(*) FROM original),'candidate',(SELECT count(*) FROM candidate),
 'old_only',(SELECT count(*) FROM (TABLE original EXCEPT ALL TABLE candidate) d),
 'new_only',(SELECT count(*) FROM (TABLE candidate EXCEPT ALL TABLE original) d));
WITH a AS MATERIALIZED (SELECT * FROM mart.reporting_ad_daily WHERE market_id='49' AND business_date=DATE '2026-12-08'),
 b AS MATERIALIZED (SELECT * FROM mart.reporting_ad_daily_v2 WHERE market_id='49' AND business_date=DATE '2026-12-08')
SELECT json_build_object('original',(SELECT count(*) FROM a),'candidate',(SELECT count(*) FROM b),
 'old_only',(SELECT count(*) FROM (TABLE a EXCEPT ALL TABLE b) d),'new_only',(SELECT count(*) FROM (TABLE b EXCEPT ALL TABLE a) d));
WITH days AS (SELECT date '2026-11-09'+n AS day FROM generate_series(0,29) n),
 a AS MATERIALIZED (SELECT * FROM mart.reporting_ad_daily WHERE market_id='49' AND business_date BETWEEN DATE '2026-11-09' AND DATE '2026-12-08'),
 b AS MATERIALIZED (SELECT * FROM mart.reporting_ad_daily_v2 WHERE market_id='49' AND business_date BETWEEN DATE '2026-11-09' AND DATE '2026-12-08'),
 old_only AS (TABLE a EXCEPT ALL TABLE b), new_only AS (TABLE b EXCEPT ALL TABLE a),
 totals AS (SELECT business_date,1 AS k FROM a UNION ALL SELECT business_date,2 FROM b UNION ALL SELECT business_date,3 FROM old_only UNION ALL SELECT business_date,4 FROM new_only),
 daily AS (SELECT day,count(*) FILTER(WHERE k=1) AS old_rows,count(*) FILTER(WHERE k=2) AS new_rows,count(*) FILTER(WHERE k=3) AS old_only,count(*) FILTER(WHERE k=4) AS new_only FROM days LEFT JOIN totals ON business_date=day GROUP BY day)
SELECT json_agg(daily ORDER BY day) FROM daily;
SELECT json_build_object('drift',drift_count) FROM mart.reporting_ad_effective_drift;
COMMIT;
