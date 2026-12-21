SELECT f.ad_type, f.campaign_id, f.group_id, upper(btrim(f.asin)) AS asin
FROM mart.reporting_ad_daily f
WHERE f.report_kind='product' AND f.source_account=@account AND f.market_id=@market
  AND f.business_date BETWEEN @start AND @end AND (@adtype='all' OR f.ad_type=@adtype)
  AND f.asin IS NOT NULL AND btrim(f.asin) <> ''
GROUP BY f.ad_type, f.campaign_id, f.group_id, upper(btrim(f.asin))