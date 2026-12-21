-- Apply fact predicates before testing live scope eligibility.
BEGIN;
SET LOCAL lock_timeout = '1s';

CREATE OR REPLACE VIEW mart.reporting_ad_current_candidate AS
SELECT f.source_account, f.scope_key, eligible.published_at,
       f.batch_id, f.page_no, f.row_no, f.raw_path, f.interface_code, f.ad_type, f.report_kind,
       f.business_date, f.market_id, f.campaign_id, f.campaign_name, f.group_id, f.group_name,
       f.source_id, f.portfolio_id, f.portfolio_name, f.currency, f.currency_source, f.state,
       f.serving_status, f.targeting_type, f.target_id, f.keyword_id, f.keyword_text, f.match_type,
       f.expression, f.search_term, f.placement, f.asin, f.msku, f.title, f.image_url,
       f.daily_budget, f.bid, f.impressions, f.clicks, f.cost, f.ad_orders, f.ad_sales
FROM core.reporting_ad_current f
CROSS JOIN LATERAL (
    SELECT s.published_at
    FROM core.reporting_current_scope s
    JOIN raw.current_batch p USING (dataset, source_account, scope_key)
    JOIN raw.interface_catalog c ON c.dataset = p.dataset
    WHERE (s.dataset, s.source_account, s.scope_key) = (f.dataset, f.source_account, f.scope_key)
      AND c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053')
    -- The joins are unique on the scope keys. LIMIT keeps the lookup correlated to the fact.
    LIMIT 1
) eligible;

REVOKE ALL ON mart.reporting_ad_current_candidate FROM PUBLIC;
GRANT SELECT ON mart.reporting_ad_current_candidate TO yfn_reader, yfn_collector;
COMMIT;
