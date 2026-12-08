-- Promotion calendar: current published entities, not a sum of historical response pages.
-- 044/045 mappings are grounded in stored responses. 046/047 have no nonempty response
-- in the inspected publication and no documented response schema; retain their evidence
-- without inventing dates, ASIN arrays, names or discount fields.
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE VIEW core.promotion_calendar_entity AS
WITH heads AS (
    SELECT 'coupon'::text AS kind, h.*, p.request_parameters, p.payload #> h.record_path AS record
    FROM raw.entity_head h JOIN raw.api_044_coupon_query p USING (batch_id, page_no)
    WHERE h.dataset = 'api_044'
    UNION ALL
    SELECT 'deal', h.*, p.request_parameters, p.payload #> h.record_path
    FROM raw.entity_head h JOIN raw.api_045_deal_query p USING (batch_id, page_no)
    WHERE h.dataset = 'api_045'
    UNION ALL
    SELECT 'promotion', h.*, p.request_parameters, p.payload #> h.record_path
    FROM raw.entity_head h JOIN raw.api_046_openmanagepromotion_query p USING (batch_id, page_no)
    WHERE h.dataset = 'api_046'
    UNION ALL
    SELECT 'prime', h.*, p.request_parameters, p.payload #> h.record_path
    FROM raw.entity_head h JOIN raw.api_047_openprimediscount_query p USING (batch_id, page_no)
    WHERE h.dataset = 'api_047'
)
SELECT h.kind, h.source_account, h.scope_base, h.entity_key, h.batch_id, h.page_no,
       h.updated_at AS observed_at,
       h.request_parameters->>'marketId' AS market_id,
       CASE WHEN h.kind IN ('coupon','deal') THEN h.record->>'id' ELSE h.entity_key END AS source_id,
       CASE WHEN h.kind = 'coupon' THEN h.record->>'couponId'
            WHEN h.kind = 'deal' THEN h.record->>'dealId' END AS activity_id,
       CASE WHEN h.kind IN ('coupon','deal') THEN h.record->>'internalDescription' END AS activity_name,
       CASE WHEN h.kind IN ('coupon','deal') THEN h.record->>'marketName' END AS source_market_name,
       CASE WHEN h.kind IN ('coupon','deal') THEN h.record->>'status' END AS source_status,
       CASE WHEN h.kind IN ('coupon','deal') THEN h.record->>'startDate' END AS starts_at,
       CASE WHEN h.kind IN ('coupon','deal') THEN h.record->>'endDate' END AS ends_at,
       CASE WHEN h.kind IN ('coupon','deal') THEN h.record->>'latestSyncTime' END AS source_updated_at,
       CASE WHEN h.kind = 'coupon' THEN h.record->>'discount' END AS discount,
       CASE WHEN h.kind = 'coupon' THEN h.record->>'discountType' END AS discount_type,
       CASE WHEN h.kind = 'coupon' THEN h.record #>> '{discountAmount,currencyCode}' END AS discount_currency,
       CASE WHEN h.kind = 'deal' THEN h.record->>'dealType' END AS deal_type,
       CASE h.kind WHEN 'coupon' THEN h.record->'adsOpenCouponGoodsVOList'
                   WHEN 'deal' THEN h.record->'adsOpenDealGoodsVOList' END AS products,
       h.kind IN ('coupon','deal') AS mapping_confirmed
FROM heads h
JOIN raw.collection_batch b ON b.batch_id=h.batch_id AND b.dataset=h.dataset
    AND b.source_account=h.source_account AND b.status='published';

CREATE VIEW mart.promotion_calendar_event AS
SELECT e.kind, e.source_account, e.scope_base, e.entity_key, e.source_id, e.activity_id,
       e.activity_name, e.market_id,
       coalesce(s.market_name, e.source_market_name, e.market_id) AS shop_name,
       s.country_code AS country, e.source_status, e.starts_at, e.ends_at,
       e.source_updated_at, e.observed_at, e.discount, e.discount_type, e.discount_currency,
       e.deal_type, e.mapping_confirmed, e.batch_id, e.page_no,
       g.ordinality AS product_ordinal, g.value->>'asin' AS asin,
       g.value->>'msku' AS msku, g.value->>'title' AS product_title
FROM core.promotion_calendar_entity e
LEFT JOIN mart.shops s ON s.source_account=e.source_account AND s.market_id=e.market_id
LEFT JOIN LATERAL jsonb_array_elements(nullif(e.products, 'null'::jsonb)) WITH ORDINALITY g(value, ordinality) ON true;

-- Latest publication time reports capture freshness, never historical business completeness.
CREATE VIEW mart.promotion_calendar_source AS
SELECT c.source_account, p.request_parameters->>'marketId' AS market_id,
       'coupon'::text AS kind, max(c.published_at) AS published_at
FROM raw.current_batch c JOIN raw.api_044_coupon_query p USING (batch_id)
WHERE c.dataset='api_044' GROUP BY c.source_account, p.request_parameters->>'marketId'
UNION ALL
SELECT c.source_account, p.request_parameters->>'marketId', 'deal', max(c.published_at)
FROM raw.current_batch c JOIN raw.api_045_deal_query p USING (batch_id)
WHERE c.dataset='api_045' GROUP BY c.source_account, p.request_parameters->>'marketId'
UNION ALL
SELECT c.source_account, p.request_parameters->>'marketId', 'promotion', max(c.published_at)
FROM raw.current_batch c JOIN raw.api_046_openmanagepromotion_query p USING (batch_id)
WHERE c.dataset='api_046' GROUP BY c.source_account, p.request_parameters->>'marketId'
UNION ALL
SELECT c.source_account, p.request_parameters->>'marketId', 'prime', max(c.published_at)
FROM raw.current_batch c JOIN raw.api_047_openprimediscount_query p USING (batch_id)
WHERE c.dataset='api_047' GROUP BY c.source_account, p.request_parameters->>'marketId';

GRANT SELECT ON mart.promotion_calendar_event, mart.promotion_calendar_source TO yfn_reader;
COMMIT;
