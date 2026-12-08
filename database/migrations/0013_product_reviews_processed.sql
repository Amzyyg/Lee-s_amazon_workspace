-- Product Reviews processed layer: persistent typed records plus this module's own publication metadata.
--
-- Forward migration from 0012. 0012 built the module's read models as views that read raw.entity_head,
-- raw.current_batch and the raw page tables at request time. That is replaced here: collectors/
-- product_reviews_project.py projects already-published raw pages into the typed tables below, and every
-- mart view of this module reads only these tables. No request path of this module reads raw data,
-- raw.entity_head or raw.current_batch, including the freshness metadata.
--
-- Entity mode (api_059 reviews, api_027 return orders): one row per published entity head, keyed by the
-- whole head identity (source account, scope base, entity key). A head that later moves to another batch
-- updates its own row in place, so the current batch/page of every head stays addressable and an older
-- batch is never re-read to reconstruct it.
--
-- Snapshot mode (api_057 customer voice): the current published snapshot of one scope replaces the previous
-- processed snapshot of that scope inside one transaction. A valid but empty snapshot clears the scope; a
-- rejected snapshot leaves the last good processed snapshot and its publication row untouched.
--
-- core.schema_version is deliberately NOT changed here: the existing projection task refuses to run unless
-- the maximum version is 3, and this migration only adds module tables and views.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$ BEGIN
    IF to_regclass('mart.product_reviews') IS NULL THEN
        RAISE EXCEPTION 'Expected migration 0012 to be applied before 0013';
    END IF;
END $$;

-- One row per raw batch this module has projected. It is the projector's own idempotency ledger, kept
-- separate from core.reporting_batch so the reporting candidate scan (published pointer + not yet in
-- core.reporting_batch) is not disturbed. A batch is written here only after its rows are committed.
CREATE TABLE core.product_review_projected_batch (
    batch_id     bigint PRIMARY KEY REFERENCES raw.collection_batch(batch_id),
    dataset      text NOT NULL CHECK (dataset IN ('api_059', 'api_027', 'api_057')),
    projected_at timestamptz NOT NULL DEFAULT now(),
    row_count    bigint NOT NULL CHECK (row_count >= 0),
    warnings     text[] NOT NULL DEFAULT '{}'
);

COMMENT ON TABLE core.product_review_projected_batch IS
 'api_059/api_027/api_057 batches already projected into the processed tables; separate from core.reporting_batch.';

-- api_059 review entity rows. Column order and source values follow the 0012 read model so the mart view
-- keeps the same shape: every text column is the source value unchanged (missing stays NULL, '' stays ''),
-- and review_day is the source calendar date the projector derived once, used for date filtering and
-- bucketing instead of re-parsing the stored timestamp on every request.
CREATE TABLE core.product_review_processed (
    batch_id             bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    page_no              integer NOT NULL,
    source_account       text NOT NULL,
    scope_base           text NOT NULL,
    entity_key           text NOT NULL,
    id                   text,
    asin                 text,
    review_id            text,
    star                 text,
    star_final           text,
    title                text,
    content              text,
    product              text,
    market_id            text,
    review_date          text,
    update_date          text,
    create_time          text,
    product_name         text,
    listing_title        text,
    product_img_url      text,
    category_name        text,
    country_name         text,
    selling_manager_name text,
    verified             text,
    exist_image          text,
    exist_video          text,
    helpful_num          text,
    state                text,
    result               text,
    review_url           text,
    asin_url             text,
    review_day           date,
    raw_path             text[] NOT NULL,
    PRIMARY KEY (source_account, scope_base, entity_key)
);

COMMENT ON TABLE core.product_review_processed IS
 'api_059 review entities, one row per published entity head; review_day is the source calendar date, derived once.';

CREATE INDEX ix_product_review_processed_asin ON core.product_review_processed (source_account, market_id, asin);
CREATE INDEX ix_product_review_processed_day ON core.product_review_processed (source_account, review_day);

-- api_027 customer return order entity rows. reason, listingTitle and customerComments stay three separate
-- source texts and the source timestamps stay separate columns. quantity is numeric but never summed
-- across sources or turned into a rate.
CREATE TABLE core.product_return_order_processed (
    batch_id          bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    page_no           integer NOT NULL,
    source_account    text NOT NULL,
    scope_base        text NOT NULL,
    entity_key        text NOT NULL,
    id                text,
    sku               text,
    spu               text,
    asin              text,
    msku              text,
    fnsku             text,
    reason            text,
    status            text,
    order_id          text,
    image_url         text,
    market_id         text,
    quantity          numeric,
    create_time       text,
    return_date       text,
    update_time       text,
    disposition       text,
    product_name      text,
    category_name     text,
    listing_title     text,
    purchase_date     text,
    variation_asin    text,
    return_datetime   text,
    customer_comments text,
    return_day        date,
    raw_path          text[] NOT NULL,
    PRIMARY KEY (source_account, scope_base, entity_key)
);

COMMENT ON TABLE core.product_return_order_processed IS
 'api_027 return order entities, one row per published entity head; return_day is the source calendar date, derived once.';

CREATE INDEX ix_product_return_order_processed_asin ON core.product_return_order_processed (source_account, market_id, asin);
CREATE INDEX ix_product_return_order_processed_sku ON core.product_return_order_processed (source_account, sku);
CREATE INDEX ix_product_return_order_processed_day ON core.product_return_order_processed (source_account, return_day);

-- api_057 current per product/market snapshot rows. Identity is the snapshot location (batch, page, ordinal),
-- because the source does not prove a stable row id. The four nested arrays keep only their documented
-- entry fields; a missing or non-array source value stays NULL so "not reported" differs from "no entries".
-- ncx_rate keeps source percentage points, unscaled and unrecomputed; order_count keeps the source value
-- whose window is not stated. last_update_day is the source report date, derived once.
CREATE TABLE core.product_voice_of_customer_processed (
    batch_id                               bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    page_no                                integer NOT NULL,
    ordinal                                integer NOT NULL CHECK (ordinal > 0),
    source_account                         text NOT NULL,
    scope_key                              text NOT NULL,
    id                                     text,
    sku                                    text,
    asin                                   text,
    msku                                   text,
    fnsku                                  text,
    market_id                              text,
    market_name                            text,
    image_url                              text,
    item_name                              text,
    product_name                           text,
    category_name                          text,
    pcx_health                             text,
    ncx_rate                               numeric,
    ncx_count                              numeric,
    order_count                            numeric,
    last_update                            text,
    update_time                            text,
    most_common_return_reason_bucket        text,
    most_common_return_reason_bucket_count  numeric,
    most_common_return_reason_bucket_percent numeric,
    product_reviews                        jsonb,
    return_comments                        jsonb,
    return_summaries                       jsonb,
    return_reason_buckets                  jsonb,
    last_update_day                        date,
    raw_path                               text[] NOT NULL,
    PRIMARY KEY (batch_id, page_no, ordinal)
);

COMMENT ON TABLE core.product_voice_of_customer_processed IS
 'api_057 current snapshot rows, one row per published snapshot row; the four nested arrays are reduced to their documented fields.';

CREATE INDEX ix_product_voice_processed_asin ON core.product_voice_of_customer_processed (source_account, market_id, asin);
CREATE INDEX ix_product_voice_processed_sku ON core.product_voice_of_customer_processed (source_account, sku);
CREATE INDEX ix_product_voice_processed_scope ON core.product_voice_of_customer_processed (source_account, scope_key);

-- Published state of the processed layer, one row per dataset and source scope. It is written inside the
-- same transaction as the rows it describes. published_at is the raw collection publication time of the
-- newest contributing batch (the batch completion time for entity datasets, which carry no per-scope
-- pointer), and processed_at is when this row set was written. Neither value is a source update date, and a
-- scope without a row here has no published processed data at all.
CREATE TABLE core.product_review_publication (
    dataset       text NOT NULL CHECK (dataset IN ('api_059', 'api_027', 'api_057')),
    source_account text NOT NULL,
    scope_base    text NOT NULL,
    batch_id      bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    published_at  timestamptz,
    processed_at  timestamptz NOT NULL DEFAULT now(),
    page_count    integer CHECK (page_count IS NULL OR page_count >= 0),
    row_count     bigint NOT NULL CHECK (row_count >= 0),
    warnings      text[] NOT NULL DEFAULT '{}',
    PRIMARY KEY (dataset, source_account, scope_base)
);

COMMENT ON TABLE core.product_review_publication IS
 'Published state of the Product Reviews processed layer; published_at is collection publication time, processed_at is when these rows were written.';

-- The four mart views replace 0012 definitions that were built over raw. CREATE OR REPLACE VIEW requires the
-- existing output columns to keep their exact name, order and type, so each 0012 column is projected explicitly
-- below, in its 0012 order, and only new columns are appended at the end.
--
-- Types verified against 0001 and 0012 (no implicit conversion is relied on):
--   raw.collection_batch.page_count integer, raw.collection_batch.row_count bigint,
--   raw.current_batch.published_at timestamptz, every source text column text,
--   api_027 quantity numeric, api_057 ncx_rate/ncx_count/order_count/most_common_return_reason_bucket_count/
--   most_common_return_reason_bucket_percent numeric, the four nested api_057 arrays jsonb,
--   api_059/api_027 ordinal columns integer (page_no) and integer (api_057 ordinal).
-- Appended columns: the projector-derived source calendar date and the raw page path. No existing column is
-- renamed, reordered or retyped.
CREATE OR REPLACE VIEW mart.product_reviews AS
SELECT f.batch_id,
       f.page_no,
       f.source_account,
       f.scope_base,
       f.entity_key,
       f.id,
       f.asin,
       f.review_id,
       f.star,
       f.star_final,
       f.title,
       f.content,
       f.product,
       f.market_id,
       f.review_date,
       f.update_date,
       f.create_time,
       f.product_name,
       f.listing_title,
       f.product_img_url,
       f.category_name,
       f.country_name,
       f.selling_manager_name,
       f.verified,
       f.exist_image,
       f.exist_video,
       f.helpful_num,
       f.state,
       f.result,
       f.review_url,
       f.asin_url,
       f.review_day,
       f.raw_path
FROM core.product_review_processed f;

CREATE OR REPLACE VIEW mart.product_return_orders AS
SELECT f.batch_id,
       f.page_no,
       f.source_account,
       f.scope_base,
       f.entity_key,
       f.id,
       f.sku,
       f.spu,
       f.asin,
       f.msku,
       f.fnsku,
       f.reason,
       f.status,
       f.order_id,
       f.image_url,
       f.market_id,
       f.quantity,
       f.create_time,
       f.return_date,
       f.update_time,
       f.disposition,
       f.product_name,
       f.category_name,
       f.listing_title,
       f.purchase_date,
       f.variation_asin,
       f.return_datetime,
       f.customer_comments,
       f.return_day,
       f.raw_path
FROM core.product_return_order_processed f;

CREATE OR REPLACE VIEW mart.product_voice_of_customer AS
SELECT f.batch_id,
       f.page_no,
       f.ordinal,
       f.source_account,
       f.scope_key,
       f.id,
       f.sku,
       f.asin,
       f.msku,
       f.fnsku,
       f.market_id,
       f.market_name,
       f.image_url,
       f.item_name,
       f.product_name,
       f.category_name,
       f.pcx_health,
       f.ncx_rate,
       f.ncx_count,
       f.order_count,
       f.last_update,
       f.update_time,
       f.most_common_return_reason_bucket,
       f.most_common_return_reason_bucket_count,
       f.most_common_return_reason_bucket_percent,
       f.product_reviews,
       f.return_comments,
       f.return_summaries,
       f.return_reason_buckets,
       f.last_update_day,
       f.raw_path
FROM core.product_voice_of_customer_processed f;

-- Publication state of the processed layer. The first seven columns are exactly the 0012 publication view
-- (dataset text, source_account text, scope_key text, batch_id bigint, published_at timestamptz, page_count
-- integer, row_count bigint); processed_at is appended so a stale projection can never be presented as fresh.
CREATE OR REPLACE VIEW mart.product_review_publications AS
SELECT f.dataset,
       f.source_account,
       f.scope_base AS scope_key,
       f.batch_id,
       f.published_at,
       f.page_count,
       f.row_count,
       f.processed_at
FROM core.product_review_publication f;

-- The 0012 core views are removed here: after this migration the processed tables are the only input of the
-- mart views, so nothing of this module can reach a raw page at request time. Dropped without CASCADE, after
-- the mart views above stop referencing them, and only the three module-owned views are dropped.

DROP VIEW IF EXISTS core.product_review;
DROP VIEW IF EXISTS core.product_return_order;
DROP VIEW IF EXISTS core.product_voice_of_customer;

COMMENT ON VIEW mart.product_reviews IS
 'api_059 review entities from the processed layer; one row per published entity head. Partial historical coverage.';
COMMENT ON VIEW mart.product_return_orders IS
 'api_027 return order entities from the processed layer; reason, listingTitle and customerComments are distinct source texts.';
COMMENT ON VIEW mart.product_voice_of_customer IS
 'api_057 current snapshot rows from the processed layer; a snapshot is never summed across publications.';
COMMENT ON VIEW mart.product_review_publications IS
 'Published processed state for api_059, api_027 and api_057; published_at is collection publication time and processed_at is the processing time of these rows.';

GRANT SELECT, INSERT, UPDATE, DELETE ON
    core.product_review_processed,
    core.product_return_order_processed,
    core.product_voice_of_customer_processed,
    core.product_review_publication,
    core.product_review_projected_batch
    TO yfn_collector;

GRANT SELECT ON mart.product_review_publications, mart.product_reviews, mart.product_return_orders,
    mart.product_voice_of_customer
    TO yfn_reader;

COMMIT;
