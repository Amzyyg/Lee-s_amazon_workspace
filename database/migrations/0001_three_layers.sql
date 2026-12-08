-- v1: complete raw pages, typed source rows, atomic publication pointers.
-- Apply once with psql -v ON_ERROR_STOP=1; do not run during API startup or collection.
BEGIN;
CREATE SCHEMA raw;
CREATE SCHEMA core;
CREATE SCHEMA mart;
CREATE TABLE core.schema_version (
    version integer PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE raw.collection_batch (
    batch_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dataset text NOT NULL CHECK (dataset IN ('shops','listings','product_performance','sp_campaign','sp_product','sp_keyword','sp_target','sp_placement','sp_search_keyword','sp_search_target')),
    source_account text NOT NULL,
    scope_key text NOT NULL,
    endpoint text NOT NULL,
    market_id text,
    business_date date,
    currency_mode text,
    scope jsonb NOT NULL,
    status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','captured','published','failed')),
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    page_count integer NOT NULL DEFAULT 0 CHECK (page_count >= 0),
    row_count bigint NOT NULL DEFAULT 0 CHECK (row_count >= 0),
    error_code text,
    UNIQUE (batch_id, dataset),
    UNIQUE (batch_id, dataset, source_account, scope_key, status)
);
CREATE TABLE raw.response_page (
    batch_id bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    page_no integer NOT NULL CHECK (page_no > 0),
    request_parameters jsonb NOT NULL,
    payload jsonb NOT NULL,
    fetched_at timestamptz NOT NULL DEFAULT now(),
    http_status integer NOT NULL,
    response_code text,
    source_row_count integer CHECK (source_row_count >= 0),
    next_cursor text,
    redacted_paths text[] NOT NULL DEFAULT '{}',
    PRIMARY KEY (batch_id, page_no)
);
COMMENT ON COLUMN raw.response_page.payload IS 'Complete business response; only credential values are redacted, with paths recorded. Never use a business-field allowlist.';
CREATE TABLE core.published_batch (
    dataset text NOT NULL,
    source_account text NOT NULL,
    scope_key text NOT NULL,
    batch_id bigint NOT NULL UNIQUE,
    status text NOT NULL DEFAULT 'published' CHECK (status = 'published'),
    published_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (dataset, source_account, scope_key),
    FOREIGN KEY (batch_id, dataset, source_account, scope_key, status)
        REFERENCES raw.collection_batch(batch_id, dataset, source_account, scope_key, status)
);

CREATE TABLE core.shop (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'shops' CHECK (dataset = 'shops'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    market_id text NOT NULL,
    market_name text,
    store_name text,
    seller_id text,
    country_id text,
    country_code text,
    country_name text,
    area_id text,
    area_name text,
    warehouse_id text,
    warehouse_name text,
    market_state text,
    api_state text,
    ads_state text,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, market_id)
);

CREATE TABLE core.listing (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'listings' CHECK (dataset = 'listings'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    listing_id text NOT NULL,
    parent_listing_id text,
    market_id text NOT NULL,
    asin text,
    parent_asin text,
    sku text,
    msku text,
    fnsku text,
    title text,
    image_url text,
    brand text,
    category_id text,
    category_name text,
    sales_state text,
    asin_type text,
    fulfillment text,
    sales_manager text,
    sales_manager_ids text[],
    product_manager text,
    product_manager_id text,
    currency text,
    sale_price numeric,
    avg_seven_units numeric,
    avg_fifteen_units numeric,
    avg_thirty_units numeric,
    fba_quantity bigint,
    fbm_quantity bigint,
    warehouse_id text,
    review_quantity bigint,
    rating_quantity bigint,
    average_star numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, market_id, listing_id)
);

CREATE TABLE core.product_performance_daily (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'product_performance' CHECK (dataset = 'product_performance'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    business_date date NOT NULL,
    source_id text,
    market_id text NOT NULL,
    warehouse_id text,
    asin text,
    parent_asin text,
    sku text,
    msku text,
    currency text,
    orders bigint,
    units bigint,
    sales numeric,
    actual_sales numeric,
    net_profit numeric,
    ad_impressions bigint,
    ad_clicks bigint,
    ad_orders bigint,
    ad_sales numeric,
    ad_spend numeric,
    refunds bigint,
    refund_sales numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no)
);

CREATE TABLE core.sp_campaign_daily (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'sp_campaign' CHECK (dataset = 'sp_campaign'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    business_date date NOT NULL,
    source_id text,
    source_hash text,
    market_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text,
    portfolio_id text,
    portfolio_name text,
    currency text,
    campaign_type text,
    targeting_type text,
    state text,
    serving_status text,
    daily_budget numeric,
    campaign_start_date date,
    campaign_end_date date,
    placement text,
    impressions bigint,
    clicks bigint,
    spend numeric,
    ad_orders bigint,
    ad_sales numeric,
    advertised_product_orders bigint,
    advertised_product_sales numeric,
    other_product_sales numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, source_hash)
);

CREATE TABLE core.sp_product_daily (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'sp_product' CHECK (dataset = 'sp_product'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    business_date date NOT NULL,
    source_id text,
    source_hash text,
    market_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text,
    portfolio_id text,
    portfolio_name text,
    currency text,
    group_id text,
    group_name text,
    ad_id text,
    asin text,
    msku text,
    title text,
    image_url text,
    group_targeting_type text,
    state text,
    serving_status text,
    impressions bigint,
    clicks bigint,
    spend numeric,
    ad_orders bigint,
    ad_sales numeric,
    advertised_product_orders bigint,
    advertised_product_sales numeric,
    other_product_sales numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, source_hash)
);

CREATE TABLE core.sp_keyword_daily (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'sp_keyword' CHECK (dataset = 'sp_keyword'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    business_date date NOT NULL,
    source_id text,
    source_hash text,
    market_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text,
    portfolio_id text,
    portfolio_name text,
    currency text,
    group_id text,
    group_name text,
    keyword_id text,
    keyword_text text,
    match_type text,
    bid numeric,
    state text,
    serving_status text,
    impressions bigint,
    clicks bigint,
    spend numeric,
    ad_orders bigint,
    ad_sales numeric,
    advertised_product_orders bigint,
    advertised_product_sales numeric,
    other_product_sales numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, source_hash)
);

CREATE TABLE core.sp_target_daily (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'sp_target' CHECK (dataset = 'sp_target'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    business_date date NOT NULL,
    source_id text,
    source_hash text,
    market_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text,
    portfolio_id text,
    portfolio_name text,
    currency text,
    group_id text,
    group_name text,
    target_id text,
    targeting_type jsonb,
    expression text,
    expression_value text,
    resolved_expression text,
    resolved_expression_value text,
    impressions bigint,
    clicks bigint,
    spend numeric,
    ad_orders bigint,
    ad_sales numeric,
    advertised_product_orders bigint,
    advertised_product_sales numeric,
    other_product_sales numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, source_hash)
);

CREATE TABLE core.sp_placement_daily (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'sp_placement' CHECK (dataset = 'sp_placement'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    business_date date NOT NULL,
    source_id text,
    source_hash text,
    market_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text,
    portfolio_id text,
    portfolio_name text,
    currency text,
    campaign_type text,
    targeting_type text,
    state text,
    serving_status text,
    placement text,
    daily_budget numeric,
    bid_strategy text,
    bid_strategy_name text,
    rule_roas numeric,
    bid_adjustment numeric,
    bidding text,
    impressions bigint,
    clicks bigint,
    spend numeric,
    ad_orders bigint,
    ad_sales numeric,
    advertised_product_orders bigint,
    advertised_product_sales numeric,
    other_product_sales numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, source_hash)
);

CREATE TABLE core.sp_search_keyword_daily (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'sp_search_keyword' CHECK (dataset = 'sp_search_keyword'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    business_date date NOT NULL,
    source_id text,
    source_hash text,
    market_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text,
    portfolio_id text,
    portfolio_name text,
    currency text,
    group_id text,
    group_name text,
    keyword_id text,
    keyword_text text,
    match_type text,
    search_term text,
    impressions bigint,
    clicks bigint,
    spend numeric,
    ad_orders bigint,
    ad_sales numeric,
    advertised_product_orders bigint,
    advertised_product_sales numeric,
    other_product_sales numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, source_hash)
);

CREATE TABLE core.sp_search_target_daily (
    batch_id bigint NOT NULL,
    dataset text NOT NULL DEFAULT 'sp_search_target' CHECK (dataset = 'sp_search_target'),
    row_no bigint NOT NULL CHECK (row_no > 0),
    page_no integer NOT NULL,
    raw_path text[] NOT NULL,
    business_date date NOT NULL,
    source_id text,
    source_hash text,
    market_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text,
    portfolio_id text,
    portfolio_name text,
    currency text,
    group_id text,
    group_name text,
    target_id text,
    targeting_text text,
    targeting_type text,
    search_term text,
    impressions bigint,
    clicks bigint,
    spend numeric,
    ad_orders bigint,
    ad_sales numeric,
    advertised_product_orders bigint,
    advertised_product_sales numeric,
    other_product_sales numeric,
    PRIMARY KEY (batch_id, row_no),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset),
    FOREIGN KEY (batch_id, page_no) REFERENCES raw.response_page(batch_id, page_no) ,
    UNIQUE (batch_id, source_hash)
);

CREATE VIEW mart.shops AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.shop f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'shops';

CREATE VIEW mart.listings AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.listing f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'listings';

CREATE VIEW mart.product_performance_daily AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.product_performance_daily f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'product_performance';
CREATE INDEX ix_product_performance_daily_query ON core.product_performance_daily (business_date, market_id, batch_id);

CREATE VIEW mart.sp_campaign_daily AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.sp_campaign_daily f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'sp_campaign';
CREATE INDEX ix_sp_campaign_daily_query ON core.sp_campaign_daily (business_date, market_id, batch_id);

CREATE VIEW mart.sp_product_daily AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.sp_product_daily f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'sp_product';
CREATE INDEX ix_sp_product_daily_query ON core.sp_product_daily (business_date, market_id, batch_id);

CREATE VIEW mart.sp_keyword_daily AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.sp_keyword_daily f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'sp_keyword';
CREATE INDEX ix_sp_keyword_daily_query ON core.sp_keyword_daily (business_date, market_id, batch_id);

CREATE VIEW mart.sp_target_daily AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.sp_target_daily f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'sp_target';
CREATE INDEX ix_sp_target_daily_query ON core.sp_target_daily (business_date, market_id, batch_id);

CREATE VIEW mart.sp_placement_daily AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.sp_placement_daily f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'sp_placement';
CREATE INDEX ix_sp_placement_daily_query ON core.sp_placement_daily (business_date, market_id, batch_id);

CREATE VIEW mart.sp_search_keyword_daily AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.sp_search_keyword_daily f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'sp_search_keyword';
CREATE INDEX ix_sp_search_keyword_daily_query ON core.sp_search_keyword_daily (business_date, market_id, batch_id);

CREATE VIEW mart.sp_search_target_daily AS
SELECT p.source_account, p.scope_key, p.published_at, f.*
FROM core.sp_search_target_daily f
JOIN core.published_batch p ON p.batch_id = f.batch_id AND p.dataset = 'sp_search_target';
CREATE INDEX ix_sp_search_target_daily_query ON core.sp_search_target_daily (business_date, market_id, batch_id);

CREATE VIEW mart.sales_metrics_daily AS
SELECT f.*,
       orders - ad_orders AS organic_orders,
       net_profit / NULLIF(sales, 0) AS net_profit_rate,
       ad_clicks::numeric / NULLIF(ad_impressions, 0) AS ctr,
       ad_orders::numeric / NULLIF(ad_clicks, 0) AS cvr,
       abs(ad_spend) / NULLIF(ad_clicks, 0) AS cpc,
       abs(ad_spend) / NULLIF(ad_sales, 0) AS acos,
       abs(ad_spend) / NULLIF(sales, 0) AS acoas,
       refunds::numeric / NULLIF(orders, 0) AS refund_rate
FROM mart.product_performance_daily f;

CREATE VIEW mart.sp_campaign_totals AS
WITH totals AS (
    SELECT source_account, business_date, market_id, campaign_id, currency,
           CASE WHEN count(impressions) = count(*) THEN sum(impressions) END AS impressions,
           CASE WHEN count(clicks) = count(*) THEN sum(clicks) END AS clicks,
           CASE WHEN count(spend) = count(*) THEN sum(spend) END AS spend,
           CASE WHEN count(ad_orders) = count(*) THEN sum(ad_orders) END AS ad_orders,
           CASE WHEN count(ad_sales) = count(*) THEN sum(ad_sales) END AS ad_sales
    FROM mart.sp_campaign_daily
    GROUP BY source_account, business_date, market_id, campaign_id, currency
)
SELECT t.*,
       clicks / NULLIF(impressions, 0) AS ctr,
       spend / NULLIF(clicks, 0) AS cpc,
       ad_orders / NULLIF(clicks, 0) AS cvr,
       spend / NULLIF(ad_orders, 0) AS cpa,
       spend / NULLIF(ad_sales, 0) AS acos,
       ad_sales / NULLIF(spend, 0) AS roas
FROM totals t;

COMMENT ON SCHEMA raw IS 'Full upstream business responses and capture attempts; credentials excluded.';
COMMENT ON SCHEMA core IS 'Typed records with raw lineage; only completed batches can be published.';
COMMENT ON SCHEMA mart IS 'Read models using current published batches; no mixed-grain or mixed-currency sums.';
INSERT INTO core.schema_version(version) VALUES (1);
COMMIT;
