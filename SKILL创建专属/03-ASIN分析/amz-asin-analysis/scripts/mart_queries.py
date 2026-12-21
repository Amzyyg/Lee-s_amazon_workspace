"""Fixed report SQL with driver-specific placeholder binding."""
from __future__ import annotations

from data import AD, DETAILS, DOMESTIC, FBA, IDENTIFIERS, METRICS, NUMBERS

RELATIONS = dict(sales='reporting_sales_daily', ad_daily='reporting_ad_daily', ad_details='reporting_ad_details',
                 coverage='reporting_coverage', inventory='fba_inventory_current', fba_publications='fba_publications',
                 ledger='fba_daily_ledger', transit='fba_transit', transit_publication='fba_transit_publication',
                 domestic='domestic_inventory_current', domestic_publications='domestic_inventory_publications',
                 promotions='promotion_calendar_event', shops='shops', listings='listings', rates='exchange_rates', returns='product_return_orders', reviews='product_reviews')
CORE = frozenset(('sales', 'coverage'))
START = ('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', 'SET LOCAL statement_timeout = 30000',
         'SET LOCAL jit = off', 'SET LOCAL search_path = mart, pg_catalog', "SET LOCAL TIME ZONE 'Asia/Shanghai'")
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


AD_BASE = f'{EXACT_ACCOUNT} AND {EXACT_MARKET} AND {BOUND}'
# The current views already expose the latest publication. Pool scope uses the site warehouse.
SHOP = "SELECT warehouse_id FROM mart.shops WHERE source_account=@account AND market_id=@market"
MARKETS = f"SELECT market_id FROM mart.shops WHERE source_account=@account AND warehouse_id IN ({SHOP})"
POOL = f"t.warehouse_id IN ({SHOP})"
SITE = f"{EXACT_ACCOUNT} AND {EXACT_MARKET}"
DAY = 'CAST(@end AS date)'
START_DAY = 'CAST(@start AS date)'
PRODUCT_SCOPE = f"{AD_BASE} AND t.report_kind='product' AND {EXACT_ASIN}"
CAMPAIGNS = "(SELECT c.campaign_id FROM jsonb_to_recordset(CAST(@campaign_keys AS jsonb)) c(campaign_id text, ad_type text) WHERE c.ad_type=t.ad_type)"
QUERIES = {
    'sales': select('sales', SALES_ID + ' parent_asin currency ' + ' '.join(METRICS), f'{CORE_SALES_FILTER} AND {EXACT_MARKET}', METRICS),
    'shops': select('shops', STAMP+' market_id warehouse_id store_name country_code', f'{EXACT_ACCOUNT} AND {POOL}'),
    'coverage': select('coverage', 'source_account interface_code market_id business_date dimension scope_key projected_at row_count projected_rows warnings published_at batch_id', f"{EXACT_ACCOUNT} AND {BOUND} AND t.interface_code='072' AND t.dimension='asin'"),
    'market_sales_days': pack(f'SELECT DISTINCT CAST(t.source_account AS text) AS source_account, CAST(t.market_id AS text) AS market_id, t.business_date FROM mart.reporting_sales_daily t WHERE {EXACT_ACCOUNT} AND {EXACT_MARKET} AND {BOUND} AND {SALES_ONLY}'),
    'regional_sales': select('regional_sales', SALES_ID+' units orders', f'{CORE_SALES_FILTER} AND t.market_id IN ({MARKETS})', ('units','orders'), rel=RELATIONS['sales']),
    'prior_year': pack(f"SELECT t.source_account,t.market_id,t.asin,avg(t.orders) AS velocity FROM mart.reporting_sales_daily t WHERE {EXACT_ACCOUNT} AND t.market_id IN ({MARKETS}) AND {SALES_ONLY} AND {EXACT_ASIN} AND t.business_date BETWEEN {DAY}-371 AND {DAY}-365 GROUP BY 1,2,3"),
    'parent_sales': pack(f"""SELECT t.source_account,t.market_id,t.asin,t.parent_asin,t.business_date,t.orders,t.net_profit,t.ad_spend,t.refund_amount,t.currency
FROM mart.reporting_sales_daily t WHERE {SITE} AND {SALES_ONLY} AND {BOUND}
AND upper(btrim(t.currency)) = (SELECT min(upper(btrim(s.currency))) FROM jsonb_to_recordset(CAST(@sales AS jsonb)) s(currency text)
                               HAVING count(DISTINCT upper(btrim(s.currency)))=1 AND count(*)=count(nullif(btrim(s.currency),'')))
AND regexp_split_to_array(t.parent_asin, ', *') && ARRAY(SELECT DISTINCT trim(unnest(string_to_array(s.parent_asin,','))) FROM jsonb_to_recordset(CAST(@sales AS jsonb)) s(parent_asin text))"""),
    'inventory': select('inventory', STOCK_ID+' region '+' '.join(FBA), f'{EXACT_ACCOUNT} AND {EXACT_ASIN} AND {POOL}', FBA),
    'domestic': select('domestic', STOCK_ID+' warehouse_country '+' '.join(DOMESTIC), f"{EXACT_ACCOUNT} AND {EXACT_ASIN} AND EXISTS ({SHOP}) AND t.warehouse_country IS NOT NULL", DOMESTIC),
    'ledger': select('ledger', STOCK_ID+' country disposition report_date ending_balance', f"{EXACT_ACCOUNT} AND {EXACT_ASIN} AND {POOL} AND t.disposition='SELLABLE' AND t.report_date BETWEEN {START_DAY} AND {DAY}"),
    'promotions': select('promotions','source_account market_id asin kind source_status activity_name starts_at ends_at discount observed_at', f'{SITE} AND {EXACT_ASIN} AND t.kind IS NOT NULL AND left(t.starts_at,10) <= to_char({DAY},\'YYYY-MM-DD\') AND left(t.ends_at,10) >= to_char({START_DAY},\'YYYY-MM-DD\')'),
    'listings': select('listings', STAMP+' market_id asin listing_id sku msku fulfillment currency sale_price sales_state title warehouse_id',f'{SITE} AND {EXACT_ASIN}'),
    'returns': pack(f"SELECT t.source_account,t.market_id,t.asin,t.return_day,substring(t.purchase_date,1,7) AS purchase_month,t.reason,sum(t.quantity) AS quantity FROM mart.product_return_orders t WHERE {SITE} AND {EXACT_ASIN} AND t.return_day BETWEEN {START_DAY} AND {DAY} GROUP BY 1,2,3,4,5,6"),
    'reviews': pack(f"SELECT t.source_account,t.market_id,t.asin,t.review_day,count(*) AS count FROM mart.product_reviews t WHERE {SITE} AND {EXACT_ASIN} AND coalesce(nullif(trim(t.star_final),''),trim(t.star)) ~ '^(1([.][0-9]+)?|2([.]0+)?)$' AND t.review_day BETWEEN {START_DAY} AND {DAY} GROUP BY 1,2,3,4"),
    'rates': pack(f"SELECT t.source_account,t.currency,t.rate_month,t.rate FROM mart.exchange_rates t WHERE {EXACT_ACCOUNT} AND EXISTS ({SHOP}) AND t.currency IN ('EUR','SEK','PLN','GBP') AND t.rate_month BETWEEN date_trunc('month',{START_DAY}) AND {DAY}"),
    'campaign_keys': pack(f'SELECT DISTINCT t.ad_type,t.campaign_id FROM mart.reporting_ad_daily t WHERE {PRODUCT_SCOPE}'),
}
DEPENDENCY = dict(market_sales_days='sales', regional_sales='sales', parent_sales='sales',prior_year='sales',campaign_keys='ad_daily',store_targets='ad_daily')
AD_PARTS = []
DETAIL_PARTS = []
for kind in ('campaign','product','keyword','target','placement','search_keyword','search_target'):
    # Aggregate to one daily record per entity. Keep the 90-day product slice for the CPA window.
    fields = 'source_account market_id business_date ad_type report_kind campaign_id currency'.split()
    fields += {'product':['asin','group_id'], 'keyword':['group_id','keyword_id','keyword_text','match_type'], 'target':['group_id','target_id','expression'], 'placement':['placement'], 'search_keyword':['group_id','keyword_id','search_term'], 'search_target':['group_id','target_id','search_term'], 'campaign':[]}[kind]
    keys = ','.join('t.'+f for f in fields)
    metrics = ','.join(f'CASE WHEN count(t.{m})=count(*) THEN sum(t.{m}) END AS {m}' for m in ('cost','impressions','clicks','ad_orders','ad_sales'))
    labels = ','.join(f'max(t.{m}) AS {m}' for m in ('campaign_name','group_name','daily_budget','bid','state','serving_status'))
    for offset in range(0,91,7):
        name = f'ad_{kind}_{offset}'
        dates = f't.business_date BETWEEN greatest({START_DAY},{DAY}-{offset+6}) AND {DAY}-{offset}'
        where = f"{SITE} AND {dates} AND t.report_kind='{kind}' AND t.campaign_id IN {CAMPAIGNS}"
        QUERIES[name] = pack(f'SELECT {keys},{metrics},{labels} FROM mart.reporting_ad_daily t WHERE {where} GROUP BY {keys}')
        DEPENDENCY[name] = 'ad_daily'
        AD_PARTS.append(name)
    # Daily facts already contain serving state and bid. Only placement adjustments need the detail view.
    if kind == 'placement':
        for offset in range(0,33,7):
            name = f'details_{kind}_{offset}'
            dates = f't.business_date BETWEEN {DAY}-{min(offset+6,32)} AND {DAY}-{offset}'
            # An uncorrelated array lets PostgreSQL apply the campaign filter on the daily relation.
            ids = 'ARRAY(SELECT c.campaign_id FROM jsonb_to_recordset(CAST(@campaign_keys AS jsonb)) c(campaign_id text))'
            QUERIES[name] = pack(f"SELECT {keys},CASE WHEN min(t.bid_adjustment)=max(t.bid_adjustment) THEN max(t.bid_adjustment) END AS bid_adjustment FROM mart.reporting_ad_details t WHERE {SITE} AND {dates} AND t.report_kind='placement' AND t.campaign_id=ANY({ids}) GROUP BY {keys}")
            DETAIL_PARTS.append(name)
            DEPENDENCY[name]='ad_details'
QUERIES['store_targets'] = pack(f"""SELECT t.source_account,t.market_id,t.keyword_text,t.match_type,count(distinct t.campaign_id) AS campaigns
FROM mart.reporting_ad_daily t WHERE {SITE} AND {BOUND} AND t.ad_type='SP' AND t.report_kind='keyword'
AND t.campaign_id NOT IN {CAMPAIGNS} AND lower(t.keyword_text) IN (
    SELECT lower(z.search_term) FROM mart.reporting_ad_daily z WHERE z.source_account=@account AND z.market_id=@market
    AND z.business_date BETWEEN {DAY}-32 AND {DAY}-3 AND z.ad_type='SP'
    AND z.report_kind IN ('search_keyword','search_target')
    AND z.campaign_id IN (SELECT c.campaign_id FROM jsonb_to_recordset(CAST(@campaign_keys AS jsonb)) c(campaign_id text, ad_type text) WHERE c.ad_type='SP'))
GROUP BY 1,2,3,4""")
# Historical membership is bounded by the report day, independently of the 90-day scoring window.
HISTORY = "t.business_date BETWEEN DATE '1970-01-01' AND CAST(@end AS date)"
QUERIES['history_keys'] = pack(f"SELECT DISTINCT t.campaign_id,t.ad_type FROM mart.reporting_ad_daily t WHERE {SITE} AND {HISTORY} AND t.report_kind='product' AND {EXACT_ASIN}")
DEPENDENCY['history_keys']='ad_daily'
QUERIES['target_registry'] = pack(f"SELECT t.source_account,t.market_id,t.keyword_text,t.match_type FROM mart.reporting_ad_daily t WHERE {SITE} AND {HISTORY} AND t.report_kind='keyword' AND t.campaign_id IN (SELECT c.campaign_id FROM jsonb_to_recordset(CAST(@history_keys AS jsonb)) c(campaign_id text, ad_type text) WHERE c.ad_type=t.ad_type) GROUP BY 1,2,3,4")
DEPENDENCY['target_registry']='ad_daily'

# Resolve placement history immediately after campaign discovery, before the larger drill-down export.
QUERIES = {**{k:v for k,v in QUERIES.items() if k not in AD_PARTS+DETAIL_PARTS},
           **{k:QUERIES[k] for k in DETAIL_PARTS+AD_PARTS}}
