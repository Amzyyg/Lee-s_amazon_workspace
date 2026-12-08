-- Read-only advertising fields from already-published raw pages. No collection or data rewrite.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';
CREATE VIEW mart.reporting_ad_details AS
SELECT f.*,
       (CASE f.interface_code
           WHEN '041' THEN p41.payload #> f.raw_path
           WHEN '049' THEN p49.payload #> f.raw_path
        END)->>'bidAdjustment' AS bid_adjustment,
       (CASE f.interface_code
           WHEN '041' THEN p41.payload #> f.raw_path
           WHEN '049' THEN p49.payload #> f.raw_path
        END)->>'bidAdjustmentName' AS bid_adjustment_name,
       (CASE f.interface_code
           WHEN '043' THEN p43.payload #> f.raw_path
           WHEN '037' THEN p37.payload #> f.raw_path
        END)->>'expression' AS source_expression,
       (CASE f.interface_code
           WHEN '043' THEN p43.payload #> f.raw_path
           WHEN '037' THEN p37.payload #> f.raw_path
        END)->>'expressionValue' AS expression_value,
       (CASE f.interface_code
           WHEN '043' THEN p43.payload #> f.raw_path
           WHEN '037' THEN p37.payload #> f.raw_path
        END)->>'resolvedExpression' AS resolved_expression,
       (CASE f.interface_code
           WHEN '043' THEN p43.payload #> f.raw_path
           WHEN '037' THEN p37.payload #> f.raw_path
        END)->>'resolvedExpressionValue' AS resolved_expression_value
FROM mart.reporting_ad_daily f
LEFT JOIN raw.api_041_adsspplacement_page p41
  ON f.interface_code='041' AND p41.batch_id=f.batch_id AND p41.page_no=f.page_no
LEFT JOIN raw.api_049_sbplacementpage_query p49
  ON f.interface_code='049' AND p49.batch_id=f.batch_id AND p49.page_no=f.page_no
LEFT JOIN raw.api_043_adsspproducttargeting_query p43
  ON f.interface_code='043' AND p43.batch_id=f.batch_id AND p43.page_no=f.page_no
LEFT JOIN raw.api_037_adssbtargeting_query p37
  ON f.interface_code='037' AND p37.batch_id=f.batch_id AND p37.page_no=f.page_no;
GRANT SELECT ON mart.reporting_ad_details TO yfn_reader;
COMMENT ON VIEW mart.reporting_ad_details IS 'Advertising facts plus original placement adjustment and target expressions at the exact published batch/page/raw_path; preserves fact grain, missing and null. Reader receives no raw table privilege.';
COMMIT;
