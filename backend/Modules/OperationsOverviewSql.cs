// Fixed period queries adapted from the user-selected reference, no runtime dependency.
namespace Yfn.Workbench.Api.Modules;

internal static class OperationsOverviewSql
{
    internal static readonly string Base = $$"""
        WITH selected_shop_names AS (
            SELECT store_name, shop
            FROM (VALUES
              ('AZ01EU', '01'), ('AZ01UK', '01'), ('AZ12EU', '12'), ('AZ12UK', '12')
            ) AS names(store_name, shop)
            WHERE @p4::text = 'all' OR shop = @p4::text
          ), selected_shop_rows AS (
            SELECT s.source_account, s.market_id, s.store_name, s.country_code, s.country_name, n.shop
            FROM mart.shops s
            JOIN selected_shop_names n ON n.store_name = s.store_name
          ), shops AS (
            SELECT s.source_account, s.market_id,
              CASE WHEN count(DISTINCT s.shop) = 1 THEN min(s.shop) END AS shop,
              CASE WHEN count(DISTINCT s.store_name) = 1 THEN min(s.store_name) END AS store_name,
              CASE WHEN count(DISTINCT s.country_code) = 1 THEN min(s.country_code) END AS country_code,
              CASE WHEN count(DISTINCT s.country_name) = 1 THEN min(s.country_name) END AS country_name,
              count(DISTINCT s.store_name) > 1 OR count(DISTINCT s.country_code) > 1
                OR count(DISTINCT s.country_name) > 1 AS metadata_conflict
            FROM selected_shop_rows s
            GROUP BY s.source_account, s.market_id
          ), selected_accounts AS (
            SELECT DISTINCT source_account FROM shops
          ), coverage AS (
            SELECT DISTINCT c.source_account, c.scope_key, c.batch_id, c.interface_code,
              c.business_date::date AS business_date
            FROM mart.reporting_coverage c
            JOIN selected_accounts a ON a.source_account = c.source_account
            WHERE c.interface_code = '072' AND c.dimension = 'asin' AND c.currency_mode = 'YUAN'
              AND c.published_at IS NOT NULL
              AND c.business_date::date BETWEEN @p1::date AND @p2::date
          ), scoped_facts AS (
            SELECT f.source_account, f.market_id, s.shop, f.business_date::date AS business_date,
              f.asin, f.currency, f.sales::numeric AS raw_sales, f.net_profit::numeric AS raw_net_profit,
              f.ad_spend::numeric AS raw_ad_spend, f.units::numeric AS raw_units,
              s.store_name, s.country_code, s.metadata_conflict,
              CASE WHEN btrim(coalesce(f.owner, '')) IN ('', '-') THEN NULL ELSE btrim(f.owner) END AS owner,
              CASE WHEN strpos(coalesce(f.category, ''), '水管类') > 0 THEN 'hose' ELSE 'tools' END AS category_group,
              CASE
                WHEN strpos(coalesce(f.category, ''), '水管类') > 0 THEN 'hose'
                WHEN nullif(btrim(f.category), '') IS NULL THEN 'tools:unclassified'
                ELSE 'tools:category:' || f.category
              END AS category_id,
              CASE
                WHEN strpos(coalesce(f.category, ''), '水管类') > 0 THEN '水管类目'
                WHEN nullif(btrim(f.category), '') IS NULL THEN '未分类'
                ELSE f.category
              END AS category_label
            FROM mart.reporting_sales_daily f
            JOIN shops s ON s.source_account = f.source_account AND s.market_id = f.market_id
            WHERE f.interface_code = '072' AND f.dimension = 'asin'
              AND f.business_date::date BETWEEN @p1::date AND @p2::date
              AND (@p3::text = 'all' OR @p3::text =
                CASE WHEN strpos(coalesce(f.category, ''), '水管类') > 0 THEN 'hose' ELSE 'tools' END)
              AND (@p5::text = '' OR btrim(f.owner) = @p5::text)
              AND EXISTS (
                SELECT 1 FROM coverage c
                WHERE c.source_account = f.source_account AND c.scope_key = f.scope_key
                  AND c.batch_id = f.batch_id AND c.interface_code = f.interface_code
                  AND c.business_date = f.business_date::date
              )
          ), fx_keys AS (
            SELECT DISTINCT source_account, currency, date_trunc('month', business_date)::date AS rate_month
            FROM scoped_facts WHERE currency IS DISTINCT FROM 'CNY'
          ), fx AS (
            SELECT e.source_account, e.currency, e.rate_month::date AS rate_month,
              CASE WHEN count(DISTINCT e.rate::numeric) = 1
                  AND bool_and(e.rate IS NOT NULL AND e.rate::numeric > 0)
                THEN min(e.rate::numeric) END AS rate
            FROM mart.exchange_rates e
            JOIN fx_keys k ON k.source_account = e.source_account AND k.currency = e.currency
              AND k.rate_month = e.rate_month::date
            GROUP BY e.source_account, e.currency, e.rate_month::date
          ), rated_facts AS (
            SELECT f.*, CASE WHEN f.currency = 'CNY' THEN 1::numeric ELSE fx.rate END AS fx_rate
            FROM scoped_facts f
            LEFT JOIN fx ON fx.source_account = f.source_account AND fx.currency = f.currency
              AND fx.rate_month = date_trunc('month', f.business_date)::date
          ), valued_facts AS (
            SELECT f.*, raw_sales * fx_rate AS sales_cny, raw_net_profit * fx_rate AS net_profit_cny,
              raw_ad_spend * fx_rate AS ad_spend_cny
            FROM rated_facts f
          ), coverage_dates AS (
            SELECT DISTINCT business_date FROM coverage
          ), coverage_summary AS (
            SELECT json_build_object(
              'startDate', (SELECT to_char(min(business_date), 'YYYY-MM-DD') FROM coverage_dates),
              'endDate', (SELECT to_char(max(business_date), 'YYYY-MM-DD') FROM coverage_dates),
              'missingDates', coalesce((
                SELECT json_agg(to_char(days.day, 'YYYY-MM-DD') ORDER BY days.day)
                FROM generate_series(@p1::date::timestamp, @p2::date::timestamp, interval '1 day') AS days(day)
                WHERE NOT EXISTS (SELECT 1 FROM coverage_dates c WHERE c.business_date = days.day::date)
              ), '[]'::json)
            ) AS value
          ), quality AS (
            SELECT EXISTS (SELECT 1 FROM valued_facts) AS "hasFacts",
              EXISTS (SELECT 1 FROM valued_facts WHERE fx_rate IS NULL) AS "missingFx",
              EXISTS (SELECT 1 FROM valued_facts WHERE raw_sales IS NULL OR raw_net_profit IS NULL
                OR raw_ad_spend IS NULL OR raw_units IS NULL) AS "missingSourceValues",
              EXISTS (SELECT 1 FROM valued_facts WHERE metadata_conflict) AS "shopGap"
          )
        """;

    internal static readonly string Aggregate = $$"""
        CASE WHEN count(*) > 0 AND count(sales_cny) = count(*) THEN sum(sales_cny) END AS sales,
          CASE WHEN count(*) > 0 AND count(net_profit_cny) = count(*) THEN sum(net_profit_cny) END AS net_profit,
          CASE WHEN count(*) > 0 AND count(raw_units) = count(*) THEN sum(raw_units) END AS units,
          CASE WHEN count(*) > 0 AND count(ad_spend_cny) = count(*) THEN abs(sum(ad_spend_cny)) END AS ad_spend
        """;

    internal static readonly string Period = $$"""
        {{Base}}, summary AS (
            SELECT {{Aggregate}} FROM valued_facts
          ), daily AS (
            SELECT business_date, {{Aggregate}} FROM valued_facts GROUP BY business_date
          ), site_keys AS (
            SELECT source_account, market_id, shop FROM shops
          ), site_metrics AS (
            SELECT source_account, market_id, {{Aggregate}}
            FROM valued_facts GROUP BY source_account, market_id
          ), category_metrics AS (
            SELECT category_id, category_group, category_label, {{Aggregate}}
            FROM valued_facts GROUP BY category_id, category_group, category_label
          )
          SELECT json_build_object('sales', CASE WHEN (s.sales) = 0 THEN '0' ELSE (s.sales)::text END,
            'netProfit', CASE WHEN (s.net_profit) = 0 THEN '0' ELSE (s.net_profit)::text END,
            'netProfitRate', CASE WHEN (s.net_profit / nullif(s.sales, 0)) = 0 THEN '0' ELSE (s.net_profit / nullif(s.sales, 0))::text END,
            'units', CASE WHEN (s.units) = 0 THEN '0' ELSE (s.units)::text END,
            'adSpend', CASE WHEN (s.ad_spend) = 0 THEN '0' ELSE (s.ad_spend)::text END,
            'tacos', CASE WHEN (s.ad_spend / nullif(s.sales, 0)) = 0 THEN '0' ELSE (s.ad_spend / nullif(s.sales, 0))::text END) AS summary,
            coalesce((SELECT json_agg(json_build_object(
              'date', to_char(d.business_date, 'YYYY-MM-DD'), 'sales', CASE WHEN (d.sales) = 0 THEN '0' ELSE (d.sales)::text END,
              'netProfit', CASE WHEN (d.net_profit) = 0 THEN '0' ELSE (d.net_profit)::text END,
              'netProfitRate', CASE WHEN (d.net_profit / nullif(d.sales, 0)) = 0 THEN '0' ELSE (d.net_profit / nullif(d.sales, 0))::text END
            ) ORDER BY d.business_date) FROM daily d), '[]'::json) AS trend,
            coalesce((SELECT json_agg(json_build_object(
              'id', json_build_array(k.source_account, k.market_id)::text,
              'shop', k.shop, 'siteCode', coalesce(sh.country_code, ''),
              'siteName', coalesce(nullif(sh.country_name, ''), sh.country_code, ''),
              'metrics', json_build_object('sales', CASE WHEN (m.sales) = 0 THEN '0' ELSE (m.sales)::text END,
            'netProfit', CASE WHEN (m.net_profit) = 0 THEN '0' ELSE (m.net_profit)::text END,
            'netProfitRate', CASE WHEN (m.net_profit / nullif(m.sales, 0)) = 0 THEN '0' ELSE (m.net_profit / nullif(m.sales, 0))::text END,
            'units', CASE WHEN (m.units) = 0 THEN '0' ELSE (m.units)::text END,
            'adSpend', CASE WHEN (m.ad_spend) = 0 THEN '0' ELSE (m.ad_spend)::text END,
            'tacos', CASE WHEN (m.ad_spend / nullif(m.sales, 0)) = 0 THEN '0' ELSE (m.ad_spend / nullif(m.sales, 0))::text END,
            'unitsShare', CASE WHEN (m.units / nullif(s.units, 0)) = 0 THEN '0' ELSE (m.units / nullif(s.units, 0))::text END,
            'salesShare', CASE WHEN (m.sales / nullif(s.sales, 0)) = 0 THEN '0' ELSE (m.sales / nullif(s.sales, 0))::text END,
            'netProfitShare', CASE WHEN (m.net_profit / nullif(s.net_profit, 0)) = 0 THEN '0' ELSE (m.net_profit / nullif(s.net_profit, 0))::text END)
            ) ORDER BY m.sales DESC NULLS LAST, k.source_account, k.market_id)
            FROM site_keys k
            LEFT JOIN shops sh ON sh.source_account = k.source_account AND sh.market_id = k.market_id
            LEFT JOIN site_metrics m ON m.source_account = k.source_account
              AND m.market_id IS NOT DISTINCT FROM k.market_id), '[]'::json) AS sites,
            coalesce((SELECT json_agg(json_build_object(
              'id', c.category_id, 'group', c.category_group, 'label', c.category_label,
              'metrics', json_build_object('sales', CASE WHEN (c.sales) = 0 THEN '0' ELSE (c.sales)::text END,
            'netProfit', CASE WHEN (c.net_profit) = 0 THEN '0' ELSE (c.net_profit)::text END,
            'netProfitRate', CASE WHEN (c.net_profit / nullif(c.sales, 0)) = 0 THEN '0' ELSE (c.net_profit / nullif(c.sales, 0))::text END,
            'units', CASE WHEN (c.units) = 0 THEN '0' ELSE (c.units)::text END,
            'adSpend', CASE WHEN (c.ad_spend) = 0 THEN '0' ELSE (c.ad_spend)::text END,
            'tacos', CASE WHEN (c.ad_spend / nullif(c.sales, 0)) = 0 THEN '0' ELSE (c.ad_spend / nullif(c.sales, 0))::text END,
            'unitsShare', CASE WHEN (c.units / nullif(s.units, 0)) = 0 THEN '0' ELSE (c.units / nullif(s.units, 0))::text END,
            'salesShare', CASE WHEN (c.sales / nullif(s.sales, 0)) = 0 THEN '0' ELSE (c.sales / nullif(s.sales, 0))::text END,
            'netProfitShare', CASE WHEN (c.net_profit / nullif(s.net_profit, 0)) = 0 THEN '0' ELSE (c.net_profit / nullif(s.net_profit, 0))::text END)
            ) ORDER BY c.sales DESC NULLS LAST, c.category_id) FROM category_metrics c), '[]'::json) AS categories,
            coalesce((SELECT json_agg(json_build_object(
              'name', o.owner, 'sales', CASE WHEN (o.sales) = 0 THEN '0' ELSE (o.sales)::text END)
              ORDER BY o.sales DESC NULLS LAST, o.owner)
              FROM (SELECT owner, {{Aggregate}} FROM valued_facts WHERE owner IS NOT NULL GROUP BY owner) o), '[]'::json) AS owners,
            cov.value AS coverage, row_to_json(q) AS quality
          FROM summary s CROSS JOIN coverage_summary cov CROSS JOIN quality q
        """;
}
