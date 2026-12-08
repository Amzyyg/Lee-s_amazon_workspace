"""固定业务 SQL；占位符只由适配器转换。"""
from __future__ import annotations

from data import AD, DETAILS, DOMESTIC, FBA, IDENTIFIERS, METRICS, NUMBERS

RELATIONS = dict(sales='reporting_sales_daily', ad_daily='reporting_ad_daily', ad_details='reporting_ad_details',
                 coverage='reporting_coverage', inventory='fba_inventory_current', fba_publications='fba_publications',
                 ledger='fba_daily_ledger', transit='fba_transit', transit_publication='fba_transit_publication',
                 domestic='domestic_inventory_current', domestic_publications='domestic_inventory_publications',
                 promotions='promotion_calendar_event', shops='shops', listings='listings', exchange_rates='exchange_rates')
CORE = frozenset(('sales', 'coverage'))
START = ('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', 'SET LOCAL statement_timeout = 30000',
         'SET LOCAL search_path = mart, pg_catalog', "SET LOCAL TIME ZONE 'Asia/Shanghai'")
PRIVILEGES = 'SELECT ' + ', '.join(f"pg_catalog.has_table_privilege(current_user, 'mart.{rel}', 'SELECT') AS {k}"
                                   for k, rel in RELATIONS.items())
STAMP = 'source_account scope_key published_at batch_id page_no row_no'
SALES_ID = STAMP + ' interface_code source_key dimension business_date market_id asin'
AD_ID = STAMP + ' interface_code ad_type report_kind business_date market_id campaign_id campaign_name group_id group_name source_id target_id keyword_id keyword_text match_type expression search_term placement asin msku currency currency_source state serving_status targeting_type'
STOCK_ID = 'source_account batch_id page_no ordinal published_at asin sku msku fnsku warehouse_id warehouse_name'
EXACT_ACCOUNT = 't.source_account = @account'
EXACT_ASIN = 'upper(btrim(t.asin)) = @asin'
EXACT_MARKET = 't.market_id = @market'
BOUND = 't.business_date BETWEEN CAST(@start AS date) AND CAST(@end AS date)'
SALES_ONLY = "t.interface_code = '072' AND t.source_key = 'salesAnalysis' AND lower(btrim(t.dimension)) = 'asin'"
CORE_SALES_FILTER = f'{EXACT_ACCOUNT} AND {EXACT_ASIN} AND {BOUND} AND {SALES_ONLY}'


def pack(inner):
    return "SELECT COALESCE(jsonb_agg(to_jsonb(row_data)), '[]'::jsonb)::text AS payload FROM (" + inner + ') row_data'


def select(name, fields, where, numerical=(), prefix='', rel=None):
    stringify = set(numerical) | IDENTIFIERS | {'row_count','projected_rows','page_count','shipment_count','delivery_count','shipment_batch_id','delivery_batch_id'}
    columns = ', '.join(f'CAST(t.{c} AS text) AS {c}' if c in stringify else f't.{c}' for c in fields.split())
    return pack(f"{prefix} SELECT {columns} FROM mart.{rel or RELATIONS[name]} t WHERE {where}".strip())


# These JSON parameters come from earlier fixed reads within the same snapshot.
SHOP_LIST = 'jsonb_to_recordset(CAST(@shops AS jsonb)) AS s(source_account text, market_id text, warehouse_id text)'
REGION_LIST = 'jsonb_to_recordset(CAST(@warehouse_regions AS jsonb)) AS f(source_account text, warehouse_id text, region text)'
REGIONS = f"""WITH market_regions AS (
  SELECT s.market_id, min(f.region) AS region
  FROM {SHOP_LIST} JOIN {REGION_LIST}
    ON f.source_account = s.source_account AND f.warehouse_id = s.warehouse_id
  WHERE s.source_account = @account AND s.market_id IS NOT NULL
  GROUP BY s.market_id HAVING count(DISTINCT f.region) = 1
), pool AS (SELECT region FROM market_regions WHERE market_id = @market)"""
SIBLINGS = 't.market_id IN (SELECT m.market_id FROM market_regions m JOIN pool p ON m.region = p.region)'
POOL_REGION = 'upper(btrim(t.region)) = (SELECT region FROM pool)'
AD_BASE = f'{EXACT_ACCOUNT} AND {EXACT_MARKET} AND {BOUND}'
AD_CTE = f"""WITH links_in_window AS (
 SELECT DISTINCT t.ad_type, t.campaign_id, nullif(btrim(t.group_id), '') AS group_id, t.report_kind
 FROM mart.reporting_ad_daily t WHERE {AD_BASE} AND {EXACT_ASIN} AND t.campaign_id IS NOT NULL
 ), links AS (
 SELECT DISTINCT l.ad_type, l.campaign_id, l.group_id FROM links_in_window l
 WHERE l.report_kind = 'product' OR NOT EXISTS (SELECT 1 FROM links_in_window WHERE report_kind = 'product'))"""
AD_SCOPE = f"""{AD_BASE} AND (nullif(btrim(t.asin), '') IS NULL OR {EXACT_ASIN})
 AND EXISTS (SELECT 1 FROM links l WHERE l.ad_type = t.ad_type AND l.campaign_id = t.campaign_id
 AND (t.report_kind IN ('campaign','placement') OR nullif(btrim(t.group_id), '') IS NULL OR l.group_id IS NULL OR l.group_id = nullif(btrim(t.group_id), '')))"""
AD_DETAIL_SCOPE = f"""{AD_BASE} AND t.report_kind IN ('placement','target','keyword')
 AND EXISTS (SELECT 1 FROM jsonb_to_recordset(CAST(@ad_daily AS jsonb)) AS a(batch_id text, page_no text, row_no text)
 WHERE t.batch_id = CAST(a.batch_id AS bigint) AND t.page_no = CAST(a.page_no AS integer) AND t.row_no = CAST(a.row_no AS integer))"""

QUERIES = {
 'sales': select('sales', SALES_ID + ' currency ' + ' '.join(METRICS), f'{CORE_SALES_FILTER} AND {EXACT_MARKET}', METRICS),
 'shops': select('shops', STAMP + ' market_id warehouse_id store_name market_name country_code country_name', EXACT_ACCOUNT),
 'ledger': select('ledger', STOCK_ID + ' country disposition report_date ' + ' '.join(NUMBERS['ledger']),
                  f'{EXACT_ACCOUNT} AND {EXACT_ASIN} AND t.report_date BETWEEN CAST(@start AS date) AND CAST(@end AS date)', NUMBERS['ledger']),
 'warehouse_regions': pack(f"""SELECT DISTINCT t.source_account, t.warehouse_id, upper(btrim(t.region)) AS region
 FROM mart.fba_inventory_current t WHERE {EXACT_ACCOUNT} AND nullif(btrim(t.region), '') IS NOT NULL
 AND t.warehouse_id IN (SELECT s.warehouse_id FROM {SHOP_LIST} UNION
 SELECT l.warehouse_id FROM jsonb_to_recordset(CAST(@ledger AS jsonb)) AS l(warehouse_id text))"""),
 'coverage': select('coverage', 'interface_code interface_name update_policy dataset source_account scope_key business_date market_id dimension currency_mode published_at batch_id row_count projected_at projected_rows warnings',
                    f"{EXACT_ACCOUNT} AND {BOUND} AND ({EXACT_MARKET} OR (t.interface_code = '072' AND lower(btrim(t.dimension)) = 'asin' AND {SIBLINGS}))", prefix=REGIONS),
 'regional_sales': select('regional_sales', SALES_ID + ' units', f'{CORE_SALES_FILTER} AND {SIBLINGS}', ('units',), REGIONS, RELATIONS['sales']),
 'inventory': select('inventory', STOCK_ID + ' region ' + ' '.join(FBA), f'{EXACT_ACCOUNT} AND {EXACT_ASIN} AND {POOL_REGION}', FBA, REGIONS),
 'domestic': select('domestic', STOCK_ID + ' warehouse_country ' + ' '.join(DOMESTIC), f'{EXACT_ACCOUNT} AND {EXACT_ASIN}', DOMESTIC),
 'ad_daily': select('ad_daily', AD_ID + ' ' + ' '.join(AD), AD_SCOPE, AD, AD_CTE),
 'ad_details': select('ad_details', AD_ID + ' ' + ' '.join(AD + DETAILS), AD_DETAIL_SCOPE, AD),
 'transit': select('transit', 'source_account shipment_id shipment_name country region mode delivery_codes transport_name shipped_date received_date transit_days exclusion_reason shipment_batch_id delivery_batch_id processed_at',
                   f"{EXACT_ACCOUNT} AND {POOL_REGION} AND t.mode IN ('truck','rail','sea') AND t.received_date BETWEEN CAST(@start AS date) AND CAST(@end AS date) AND t.exclusion_reason IS NULL", ('transit_days',), REGIONS),
 'transit_publication': select('transit_publication', 'source_account processed_at shipment_source_at delivery_source_at shipment_count delivery_count warnings', EXACT_ACCOUNT),
 'promotions': select('promotions', 'kind source_account scope_base entity_key source_id activity_id activity_name market_id source_status starts_at ends_at observed_at discount discount_type discount_currency deal_type mapping_confirmed batch_id page_no product_ordinal asin msku',
                       f"{EXACT_ACCOUNT} AND {EXACT_ASIN} AND {EXACT_MARKET} AND ((t.starts_at < CAST(@end AS date) + 1 AND t.ends_at >= CAST(@start AS date)) OR ((t.starts_at IS NULL OR t.ends_at IS NULL) AND t.observed_at >= CAST(@start AS date) AND t.observed_at < CAST(@end AS date) + 1))", ('discount',)),
 'listings': select('listings', STAMP + ' market_id asin listing_id sku msku fulfillment currency sale_price sales_state title warehouse_id',
                    f'{EXACT_ACCOUNT} AND {EXACT_MARKET} AND {EXACT_ASIN}', ('sale_price',)),
 'fba_publications': select('fba_publications', 'dataset source_account batch_id published_at business_date row_count page_count warehouse_ids',
                            f"{EXACT_ACCOUNT} AND t.dataset IN ('api_107','api_177') AND (t.business_date BETWEEN CAST(@start AS date) AND CAST(@end AS date) OR t.business_date IS NULL) AND (EXISTS (SELECT 1 FROM jsonb_to_recordset(CAST(@inventory AS jsonb)) AS i(batch_id text) WHERE CAST(i.batch_id AS bigint) = t.batch_id) OR EXISTS (SELECT 1 FROM jsonb_to_recordset(CAST(@ledger AS jsonb)) AS l(batch_id text) WHERE CAST(l.batch_id AS bigint) = t.batch_id))"),
 'domestic_publications': select('domestic_publications', 'dataset source_account scope_key batch_id published_at row_count page_count warehouse_ids',
                                 f"{EXACT_ACCOUNT} AND t.dataset = 'api_107' AND EXISTS (SELECT 1 FROM jsonb_to_recordset(CAST(@domestic AS jsonb)) AS i(batch_id text) WHERE CAST(i.batch_id AS bigint) = t.batch_id)"),
}
DEPENDENCY = dict(warehouse_regions='inventory', regional_sales='sales')
