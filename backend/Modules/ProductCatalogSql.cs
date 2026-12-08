// Fixed read-only SQL ported from the user-selected Amazon workbench.
// Request values are parameters; current source schema verified in migrations 0001/0006/0010.
namespace Yfn.Workbench.Api.Modules;

internal static class ProductCatalogSql
{
    internal static readonly string CurrentListings = $$"""
        current_listings AS (
          SELECT source_account, market_id, listing_id, published_at, asin, sku, fnsku, title, image_url,
            category_id, category_name, sales_state, sales_manager, sales_manager_ids,
            product_manager, product_manager_id, currency, sale_price, avg_seven_units,
            avg_fifteen_units, avg_thirty_units, fba_quantity, rating_quantity, average_star
          FROM mart.listings
        ), listing_shops AS (
          SELECT s.source_account, s.market_id, s.store_name, s.country_code, s.country_name
          FROM mart.shops s
          WHERE EXISTS (SELECT 1 FROM current_listings l
            WHERE l.source_account = s.source_account AND l.market_id = s.market_id)
        )
        """;

    internal static readonly string CategoryTree = $$"""
        category_tree AS (
          SELECT source_account, category_code, category_name, ARRAY[category_code] AS path
          FROM mart.product_categories
          WHERE parent_code IS NULL AND nullif(btrim(category_code), '') IS NOT NULL
          UNION ALL
          SELECT c.source_account, c.category_code, c.category_name, t.path || c.category_code
          FROM category_tree t
          JOIN mart.product_categories c ON c.source_account = t.source_account AND c.parent_code = t.category_code
          WHERE nullif(btrim(c.category_code), '') IS NOT NULL AND NOT (c.category_code = ANY(t.path))
        )
        """;

    internal static readonly string OperatorOptions = $$"""
        site_options AS (
          SELECT country_code AS value,
            coalesce(min(country_name) FILTER (WHERE nullif(btrim(country_name), '') IS NOT NULL), country_code) AS label
          FROM listing_shops WHERE nullif(btrim(country_code), '') IS NOT NULL
          GROUP BY country_code
        ), listing_operators AS (
          SELECT l.source_account, l.market_id, l.listing_id, l.published_at, l.sales_manager, l.sales_state,
            ARRAY(SELECT DISTINCT id FROM unnest(l.sales_manager_ids) AS ids(id)
              WHERE nullif(btrim(id), '') IS NOT NULL) AS operator_ids
          FROM current_listings l
        ), operator_name_candidates AS (
          SELECT l.source_account AS account, ids.id AS value, l.published_at, l.listing_id, l.market_id,
            CASE WHEN cardinality(l.operator_ids) = 1 AND nullif(btrim(l.sales_manager), '') IS NOT NULL
              THEN l.sales_manager END AS name
          FROM listing_operators l CROSS JOIN LATERAL unnest(l.operator_ids) AS ids(id)
        ), operator_options AS (
          SELECT DISTINCT ON (account, value) account, value, coalesce(name, value) AS label
          FROM operator_name_candidates
          ORDER BY account, value, (name IS NOT NULL) DESC, published_at DESC NULLS LAST, listing_id, market_id
        )
        """;

    internal static readonly string Filters = $$"""
        WITH RECURSIVE {{CurrentListings}}, {{CategoryTree}}, {{OperatorOptions}}, shop_options AS (
          SELECT DISTINCT source_account AS account, store_name AS value, store_name AS label
          FROM listing_shops WHERE nullif(btrim(store_name), '') IS NOT NULL
        ), developer_options AS (
          SELECT DISTINCT ON (source_account, product_manager_id) source_account AS account, product_manager_id AS value,
            CASE WHEN nullif(btrim(product_manager), '') IS NOT NULL THEN product_manager ELSE product_manager_id END AS label
          FROM current_listings WHERE nullif(btrim(product_manager_id), '') IS NOT NULL
          ORDER BY source_account, product_manager_id, (nullif(btrim(product_manager), '') IS NOT NULL) DESC,
            published_at DESC NULLS LAST, listing_id, market_id
        ), category_options AS (
          SELECT source_account AS account, category_code AS value,
            coalesce(min(category_name) FILTER (WHERE nullif(btrim(category_name), '') IS NOT NULL), category_code) AS label,
            path[2] IS NOT NULL AS is_child, CASE WHEN path[2] IS NOT NULL THEN path[1] END AS parent
          FROM category_tree WHERE cardinality(path) <= 2
          GROUP BY source_account, category_code, path
        )
        SELECT (SELECT max(published_at) FROM current_listings) AS published_at,
          EXISTS (SELECT 1 FROM current_listings) AS has_listings,
          coalesce((SELECT json_agg(o ORDER BY o.label, o.value) FROM site_options o), '[]'::json) AS sites,
          coalesce((SELECT json_agg(o ORDER BY o.label, o.account, o.value) FROM shop_options o), '[]'::json) AS shops,
          coalesce((SELECT json_agg(o ORDER BY o.label, o.account, o.value) FROM operator_options o), '[]'::json) AS operators,
          coalesce((SELECT json_agg(o ORDER BY o.label, o.account, o.value) FROM developer_options o), '[]'::json) AS developers,
          coalesce((SELECT json_agg(o ORDER BY o.label, o.account, o.value) FROM category_options o
            WHERE NOT o.is_child), '[]'::json) AS category_l1,
          coalesce((SELECT json_agg(o ORDER BY o.label, o.account, o.value, o.parent) FROM category_options o
            WHERE o.is_child), '[]'::json) AS category_l2
        """;

    internal static readonly string Listings = $$"""
        WITH RECURSIVE {{CurrentListings}}, {{CategoryTree}}, requested_filters AS (
          SELECT @p1::text AS site, @p2::text AS shop_account, @p3::text AS shop_name,
            @p4::text AS operator_account, @p5::text AS operator_id,
            @p6::text AS developer_account, @p7::text AS developer_id,
            @p8::text AS category_account, @p9::text AS category_root, @p10::text AS category_child,
            @p13::text[] AS status_codes
        ), valid_filters AS (
          SELECT (p.site IS NULL OR EXISTS (SELECT 1 FROM listing_shops s WHERE s.country_code = p.site))
            AND (p.shop_name IS NULL OR EXISTS (SELECT 1 FROM listing_shops s
              WHERE s.source_account = p.shop_account AND s.store_name = p.shop_name))
            AND (p.operator_id IS NULL OR EXISTS (SELECT 1 FROM current_listings l
              WHERE l.source_account = p.operator_account AND p.operator_id = ANY(l.sales_manager_ids)))
            AND (p.developer_id IS NULL OR EXISTS (SELECT 1 FROM current_listings l
              WHERE l.source_account = p.developer_account AND l.product_manager_id = p.developer_id))
            AND (p.category_root IS NULL OR EXISTS (SELECT 1 FROM category_tree t
              WHERE t.source_account = p.category_account AND t.path[1] = p.category_root
                AND ((p.category_child IS NULL AND cardinality(t.path) = 1)
                  OR (p.category_child IS NOT NULL AND cardinality(t.path) = 2 AND t.path[2] = p.category_child)))) AS valid
          FROM requested_filters p
        ), matched_listings AS (
          SELECT l.source_account, l.market_id, l.listing_id, l.published_at, l.image_url, l.title, l.asin, l.sku,
            l.fnsku, l.category_name, l.avg_seven_units, l.avg_fifteen_units, l.avg_thirty_units,
            l.average_star, l.rating_quantity, l.sale_price, l.currency, l.fba_quantity,
            l.sales_state, l.sales_manager, l.product_manager, s.country_code, s.store_name
          FROM requested_filters p CROSS JOIN valid_filters v CROSS JOIN current_listings l
          LEFT JOIN listing_shops s ON s.source_account = l.source_account AND s.market_id = l.market_id
          WHERE v.valid
            AND (p.status_codes IS NULL OR l.sales_state = ANY(p.status_codes))
            AND (p.site IS NULL OR s.country_code = p.site)
            AND (p.shop_name IS NULL OR (l.source_account = p.shop_account AND s.store_name = p.shop_name))
            AND (p.operator_id IS NULL OR (l.source_account = p.operator_account AND p.operator_id = ANY(l.sales_manager_ids)))
            AND (p.developer_id IS NULL OR (l.source_account = p.developer_account AND l.product_manager_id = p.developer_id))
            AND (p.category_root IS NULL OR EXISTS (SELECT 1 FROM category_tree t
              WHERE t.source_account = l.source_account AND t.source_account = p.category_account
                AND t.category_code = l.category_id AND t.path[1] = p.category_root
                AND (p.category_child IS NULL OR t.path[2] = p.category_child)))
        ), matched_summary AS (
          SELECT count(*)::text AS total, max(published_at) AS published_at,
            count(*) FILTER (WHERE NOT coalesce(sales_state = ANY(@p14::text[]), false)) > 0 AS has_unknown_status
          FROM matched_listings
        ), page_rows AS (
          SELECT source_account, market_id, listing_id, image_url AS "imageUrl", title AS "productName", asin, sku, fnsku,
            category_name AS "categoryName", country_code AS site, store_name AS store,
            avg_seven_units::text AS "avgUnits7d", avg_fifteen_units::text AS "avgUnits15d", avg_thirty_units::text AS "avgUnits30d",
            average_star::text AS "ratingStar", rating_quantity::text AS "ratingCount", sale_price::text AS "salePrice",
            currency, fba_quantity::text AS "fbaQuantity", sales_state AS "rawStatus",
            sales_manager AS "salesManager", product_manager AS "productManager"
          FROM matched_listings ORDER BY source_account, market_id, listing_id LIMIT @p11::integer OFFSET @p12::bigint
        )
        SELECT v.valid, m.total, m.published_at, m.has_unknown_status,
          coalesce((SELECT json_agg(r ORDER BY r.source_account, r.market_id, r.listing_id) FROM page_rows r), '[]'::json) AS rows
        FROM valid_filters v CROSS JOIN matched_summary m
        """;

    internal static readonly string Overview = $$"""
        WITH RECURSIVE {{CurrentListings}}, {{CategoryTree}}, {{OperatorOptions}}, sku_roots AS (
          SELECT l.source_account, l.sku,
            CASE WHEN count(DISTINCT t.path[1]) = 1 THEN min(t.path[1]) END AS root_code,
            count(DISTINCT t.path[1]) > 1 AS conflict
          FROM current_listings l
          LEFT JOIN category_tree t ON t.source_account = l.source_account AND t.category_code = l.category_id
          WHERE nullif(btrim(l.sku), '') IS NOT NULL
          GROUP BY l.source_account, l.sku
        ), root_labels AS (
          SELECT source_account, category_code,
            coalesce(min(category_name) FILTER (WHERE nullif(btrim(category_name), '') IS NOT NULL), category_code) AS label
          FROM category_tree WHERE cardinality(path) = 1 GROUP BY source_account, category_code
        ), category_counts AS (
          SELECT CASE WHEN conflict THEN 'conflict' WHEN root_code IS NULL THEN 'unclassified' ELSE 'root' END AS kind,
            CASE WHEN root_code IS NOT NULL THEN source_account END AS account, root_code, count(*) AS sku_count
          FROM sku_roots GROUP BY 1, 2, 3
        ), sku_total AS (
          SELECT count(*) AS total FROM sku_roots
        ), category_distribution AS (
          SELECT c.kind, c.account, c.root_code, c.sku_count,
            CASE c.kind WHEN 'conflict' THEN '类目归属冲突' WHEN 'unclassified' THEN '未分类' ELSE r.label END AS label,
            (c.sku_count::numeric / nullif(st.total, 0))::text AS share_ratio
          FROM category_counts c CROSS JOIN sku_total st
          LEFT JOIN root_labels r ON r.source_account = c.account AND r.category_code = c.root_code
        ), inventory_listing_keys AS MATERIALIZED (
          SELECT DISTINCT source_account, asin FROM current_listings
        ), inventory AS (
          SELECT CASE WHEN count(available) = count(*) THEN sum(available)::text END AS total,
            max(published_at) AS published_at
          FROM mart.fba_inventory_current i
          JOIN inventory_listing_keys k ON k.source_account = i.source_account AND k.asin = i.asin
        ), current_accounts AS (
          SELECT DISTINCT source_account FROM current_listings
        ), sales_range AS (
          SELECT shanghai_today - 30 AS start_date, shanghai_today - 1 AS end_date
          FROM (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date AS shanghai_today) days
        ), coverage AS (
          SELECT c.source_account, c.scope_key, c.batch_id, c.business_date
          FROM mart.reporting_coverage c CROSS JOIN sales_range r
          WHERE c.interface_code = '072' AND c.dimension = 'asin' AND c.currency_mode = 'YUAN'
            AND c.published_at IS NOT NULL AND c.business_date BETWEEN r.start_date AND r.end_date
        ), missing_sales_dates AS (
          SELECT r.start_date + days.day_offset AS business_date
          FROM sales_range r CROSS JOIN generate_series(0, 29) AS days(day_offset)
          WHERE EXISTS (SELECT 1 FROM current_accounts a WHERE NOT EXISTS (
            SELECT 1 FROM coverage c WHERE c.source_account = a.source_account AND c.business_date = r.start_date + days.day_offset
          ))
        ), sales_listing_keys AS MATERIALIZED (
          SELECT DISTINCT source_account, market_id, asin FROM current_listings
        ), sales_facts AS MATERIALIZED (
          -- Materialize the filtered fact view so the listing-key join cannot expand it repeatedly.
          SELECT f.source_account, f.market_id, f.asin, f.units
          FROM mart.reporting_sales_daily f
          CROSS JOIN sales_range r
          WHERE f.interface_code = '072' AND f.dimension = 'asin' AND f.business_date BETWEEN r.start_date AND r.end_date
            AND EXISTS (SELECT 1 FROM coverage c WHERE c.source_account = f.source_account
              AND c.scope_key = f.scope_key AND c.batch_id = f.batch_id AND c.business_date = f.business_date)
        ), sales AS (
          SELECT count(f.units) <> count(*) AS missing_units, coalesce(sum(f.units), 0)::text AS total
          FROM sales_facts f
          JOIN sales_listing_keys k ON k.source_account = f.source_account AND k.market_id = f.market_id AND k.asin = f.asin
        ), listings_summary AS (
          SELECT count(*)::text AS listing_total, count(DISTINCT asin) FILTER (WHERE nullif(btrim(asin), '') IS NOT NULL)::text AS asin_total,
            count(*) FILTER (WHERE nullif(btrim(sku), '') IS NULL)::text AS missing_sku_rows, max(published_at) AS published_at,
            count(DISTINCT (source_account, market_id, listing_id)) FILTER (WHERE sales_state = ANY(@p1::text[]))::text AS on_sale_total,
            count(DISTINCT (source_account, market_id, listing_id)) FILTER (WHERE sales_state = ANY(@p2::text[]))::text AS off_sale_total,
            count(*) FILTER (WHERE NOT coalesce(sales_state = ANY(@p3::text[]), false)) > 0 AS has_unknown_status
          FROM current_listings
        ), operator_on_sale AS (
          SELECT l.source_account AS account, ids.id AS value,
            count(DISTINCT (l.market_id, l.listing_id))::text AS on_sale_count
          FROM listing_operators l CROSS JOIN LATERAL unnest(l.operator_ids) AS ids(id)
          WHERE l.sales_state = ANY(@p1::text[])
          GROUP BY l.source_account, ids.id
        ), site_on_sale AS (
          SELECT sh.country_code AS value, count(DISTINCT (l.source_account, l.market_id, l.listing_id))::text AS on_sale_count
          FROM current_listings l JOIN listing_shops sh ON sh.source_account = l.source_account AND sh.market_id = l.market_id
          WHERE l.sales_state = ANY(@p1::text[])
          GROUP BY sh.country_code
        )
        SELECT ls.*, st.total::text AS sku_total, i.total AS inventory_total, i.published_at AS inventory_published_at,
          r.start_date::text AS start_date, r.end_date::text AS end_date,
          ARRAY(SELECT d.business_date::text FROM missing_sales_dates d ORDER BY d.business_date) AS missing_sales_dates,
          s.missing_units,
          CASE WHEN NOT s.missing_units AND EXISTS (SELECT 1 FROM current_accounts)
            AND NOT EXISTS (SELECT 1 FROM missing_sales_dates) THEN s.total END AS sales_total,
          coalesce((SELECT json_agg(json_build_object('kind', c.kind, 'account', c.account, 'root_code', c.root_code,
              'label', c.label, 'sku_count', c.sku_count::text, 'share_ratio', c.share_ratio)
            ORDER BY c.sku_count DESC, c.kind, c.account, c.root_code) FROM category_distribution c), '[]'::json) AS categories,
          coalesce((SELECT json_agg(json_build_object('account', o.account, 'value', o.value,
              'label', o.label, 'on_sale_count', coalesce(a.on_sale_count, '0')) ORDER BY o.label, o.account, o.value)
            FROM operator_options o LEFT JOIN operator_on_sale a ON a.account = o.account AND a.value = o.value), '[]'::json) AS operators,
          coalesce((SELECT json_agg(json_build_object('value', o.value, 'label', o.label,
              'on_sale_count', coalesce(a.on_sale_count, '0')) ORDER BY o.label, o.value)
            FROM site_options o LEFT JOIN site_on_sale a ON a.value = o.value), '[]'::json) AS sites
        FROM listings_summary ls CROSS JOIN sku_total st CROSS JOIN inventory i CROSS JOIN sales_range r CROSS JOIN sales s
        """;

    internal static readonly string Detail = $$"""
        SELECT published_at, attributes_projected_at,
          fee::text, fee_currency AS "feeCurrency", fee_source AS "feeSource",
          length::text, width::text, height::text, dimension_unit AS "dimensionUnit",
          weight::text, weight_unit AS "weightUnit"
        FROM mart.listings_enriched
        WHERE source_account = @p1 AND market_id = @p2 AND listing_id = @p3
        """;
}
