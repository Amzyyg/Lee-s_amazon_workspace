-- Add typed projections of published raw batches. No source requests or existing-data replacement.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';
DO $$ BEGIN
 IF (SELECT max(version) FROM core.schema_version) <> 2 THEN RAISE EXCEPTION 'Expected schema v2'; END IF;
END $$;
CREATE TABLE core.reporting_batch (
 batch_id bigint PRIMARY KEY REFERENCES raw.collection_batch(batch_id),
 interface_code text NOT NULL REFERENCES raw.interface_catalog(interface_code),
 row_count bigint NOT NULL CHECK(row_count>=0),
 projected_at timestamptz NOT NULL DEFAULT now(),
 warnings text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE core.reporting_ad_daily (
 batch_id bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
 page_no integer NOT NULL,
 row_no integer NOT NULL,
 raw_path text[] NOT NULL,
 interface_code text NOT NULL,
 ad_type text NOT NULL CHECK(ad_type IN ('SP','SB','SD')),
 report_kind text NOT NULL CHECK(report_kind IN ('campaign','product','keyword','target','placement','search_keyword','search_target')),
 business_date date NOT NULL,
 market_id text NOT NULL,
 campaign_id text NOT NULL,
 campaign_name text,
 group_id text,
 group_name text,
 source_id text,
 portfolio_id text,
 portfolio_name text,
 currency text,
 currency_source text NOT NULL,
 state text,
 serving_status text,
 targeting_type text,
 target_id text,
 keyword_id text,
 keyword_text text,
 match_type text,
 expression text,
 search_term text,
 placement text,
 asin text,
 msku text,
 title text,
 image_url text,
 daily_budget numeric,
 bid numeric,
 impressions numeric,
 clicks numeric,
 cost numeric,
 ad_orders numeric,
 ad_sales numeric,
 PRIMARY KEY(batch_id,page_no,row_no)
);
CREATE INDEX reporting_ad_scope ON core.reporting_ad_daily(report_kind,ad_type,business_date,market_id,campaign_id);
CREATE INDEX reporting_ad_term ON core.reporting_ad_daily(market_id,campaign_id,group_id,report_kind);
CREATE TABLE core.reporting_sales_daily (
 batch_id bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
 page_no integer NOT NULL,
 row_no integer NOT NULL,
 raw_path text[] NOT NULL,
 interface_code text NOT NULL,
 source_key text NOT NULL CHECK(source_key IN ('salesAnalysis','productAnalyzeMultiIndex')),
 dimension text NOT NULL,
 business_date date NOT NULL,
 market_id text,
 asin text,
 parent_asin text,
 sku text,
 msku text,
 owner text,
 currency text,
 orders numeric,
 units numeric,
 sales numeric,
 actual_sales numeric,
 net_profit numeric,
 ad_orders numeric,
 ad_sales numeric,
 impressions numeric,
 clicks numeric,
 ad_spend numeric,
 refunds numeric,
 refund_amount numeric,
 returns numeric,
 PRIMARY KEY(batch_id,page_no,row_no)
);
CREATE INDEX reporting_sales_scope ON core.reporting_sales_daily(source_key,dimension,business_date,market_id,asin,sku);
CREATE VIEW mart.reporting_ad_daily AS
 SELECT p.source_account,p.scope_key,p.published_at,f.* FROM core.reporting_ad_daily f
 JOIN raw.current_batch p USING(batch_id) JOIN core.reporting_batch b USING(batch_id);
CREATE VIEW mart.reporting_sales_daily AS
 SELECT p.source_account,p.scope_key,p.published_at,f.* FROM core.reporting_sales_daily f
 JOIN raw.current_batch p USING(batch_id) JOIN core.reporting_batch b USING(batch_id);
CREATE VIEW mart.reporting_coverage AS
 SELECT c.interface_code,c.interface_name,c.update_policy,c.dataset,b.source_account,b.scope_key,b.business_date,
        b.market_id,b.scope->'request'->>'groupByType' AS dimension,b.currency_mode,p.published_at,b.batch_id,b.row_count,
        r.projected_at,r.row_count AS projected_rows,r.warnings
 FROM raw.current_batch p JOIN raw.collection_batch b USING(batch_id)
 JOIN raw.interface_catalog c ON c.dataset=b.dataset
 LEFT JOIN core.reporting_batch r USING(batch_id);
GRANT SELECT,INSERT,UPDATE ON core.reporting_batch,core.reporting_ad_daily,core.reporting_sales_daily TO yfn_collector;
GRANT SELECT ON mart.reporting_ad_daily,mart.reporting_sales_daily,mart.reporting_coverage TO yfn_reader,yfn_collector;
COMMENT ON TABLE core.reporting_ad_daily IS 'Typed source-grain ad facts. Report kinds are NOT additive across each other; current complete raw batch only via mart.';
COMMENT ON TABLE core.reporting_sales_daily IS 'Two separate source reports and explicit grouping dimension; never sum overlapping dimensions. Decimal amounts preserve source semantics.';
INSERT INTO core.schema_version(version) VALUES(3);
COMMIT;
