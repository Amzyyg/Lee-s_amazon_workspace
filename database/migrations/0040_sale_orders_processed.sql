-- Sale orders processed layer: typed order/refund records plus this module's own publication metadata.
--
-- api_020 (order list) is an entity dataset: the collector leaves one raw.entity_head per order, naming the
-- exact page that carries its record. The projector reads only those records, so an order that moves to a
-- newer batch updates its own rows in place and an older batch is never re-read to reconstruct it. One order
-- carries 0..N records in itemVos, so a header table and an item table keep the two grains apart: flattening
-- them would repeat order_total once per item row and break every later sum.
--
-- api_023 (refund order list) is a date slice: one current published batch per source scope and no stable
-- source row id. A slice replaces the previous processed slice of its scope inside one transaction, so the
-- physical key carries the row position and never an invented business key.
--
-- Buyer personal fields are absent from the projector's explicit allowlist and from every column below.
--
-- core.schema_version is deliberately NOT changed here: fixed_window.py and raw_collect.py refuse to run
-- unless the maximum version is 3, and this migration only adds module tables and views.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $preflight$
BEGIN
    IF (SELECT max(version) FROM core.schema_version) IS DISTINCT FROM 3 THEN
        RAISE EXCEPTION 'Expected core.schema_version 3 before 0040';
    END IF;
    IF to_regclass('raw.entity_head') IS NULL OR to_regclass('raw.current_batch') IS NULL
       OR to_regclass('raw.api_020_order_page') IS NULL OR to_regclass('raw.api_023_refundorder_page') IS NULL THEN
        RAISE EXCEPTION 'Expected the raw page and publication tables of migration 0002';
    END IF;
END
$preflight$;

-- api_020 order headers, one row per published entity head. The key is the whole head identity, so a head
-- that later moves to another batch updates its own row in place and batch_business_date plus batch_id keep
-- that update monotonic: an older batch arriving late never overwrites a newer order state. purchase_day and
-- last_update_day are the source calendar dates the projector derived once, used for filtering and bucketing
-- instead of re-parsing the stored timestamp on every request. Text columns are the source values unchanged
-- (missing stays NULL, '' stays ''), and no buyer name, phone, email or street address has a column here.
CREATE TABLE core.sale_order_processed (
    source_account          text NOT NULL,
    scope_base              text NOT NULL,
    entity_key              text NOT NULL,
    batch_id                bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    batch_business_date     date,
    page_no                 integer NOT NULL CHECK (page_no > 0),
    raw_path                text[] NOT NULL,
    id                      text,
    order_id                text,
    seller_order_id         text,
    market_id               text,
    sales_channel           text,
    purchase_date           text,
    last_update_date        text,
    update_date             text,
    time_zone               text,
    purchase_day            date,
    last_update_day         date,
    order_status            integer,
    order_type              text,
    fulfillment             text,
    payment_method          text,
    b2b                     integer,
    tbyb_order              integer,
    bogus_flag              boolean,
    evaluation              boolean,
    rating                  integer,
    refund                  integer,
    returns                 integer,
    replaced_order_id       text,
    request_review_status   text,
    currency_code           text,
    order_total             numeric,
    order_total_amount      numeric,
    order_total_currency    text,
    item_count              integer NOT NULL DEFAULT 0 CHECK (item_count >= 0),
    carrier                 text,
    ship_service_level      text,
    shipment_level          text,
    shipment_warehouse_id   integer,
    shipment_warehouse      text,
    shipments_method        text,
    shipments_method_name   text,
    ship_number             integer,
    ship_price              numeric,
    ship_currency           text,
    earliest_ship           text,
    last_ship               text,
    earliest_delivery       text,
    last_delivery           text,
    vat                     integer,
    vat_permission          boolean,
    buyer_tax_classifications text,
    server_id               integer,
    address_country_code    text,
    address_state_or_region text,
    address_city            text,
    address_county          text,
    address_postal_code     text,
    PRIMARY KEY (source_account, scope_base, entity_key)
);

COMMENT ON TABLE core.sale_order_processed IS
 'api_020 order headers, one row per published entity head; purchase_day is the source calendar date, derived once.';

-- api_020 order item rows, one row per itemVos entry. item_ordinal is the one-based position in that array,
-- because the source item id is not proven stable or unique; the source id, fid and itemId keep their own
-- columns. The redundant order_id, market_id, currency_code, order_status, purchase_day and last_update_day
-- let a per day/per market/per ASIN detail query skip the parent join. The four cost fields keep the source
-- number and the nested currencyAmount/currencyCode of the same field in separate columns: the row's sale
-- currency and a cost currency may differ, and nothing here is converted or summed across currencies.
CREATE TABLE core.sale_order_item_processed (
    source_account        text NOT NULL,
    scope_base            text NOT NULL,
    entity_key            text NOT NULL,
    item_ordinal          integer NOT NULL CHECK (item_ordinal > 0),
    batch_id              bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    page_no               integer NOT NULL CHECK (page_no > 0),
    raw_path              text[] NOT NULL,
    order_id              text,
    market_id             text,
    currency_code         text,
    order_status          integer,
    purchase_day          date,
    last_update_day       date,
    id                    text,
    fid                   text,
    item_id               text,
    asin                  text,
    asin_url              text,
    seller_sku            text,
    sku                   text,
    spu                   text,
    spu_name              text,
    product_name          text,
    listing_title         text,
    listing_level         text,
    small_image_url       text,
    quantity_ordered      integer,
    quantity_shipped      integer,
    selling_price         numeric,
    item_price            numeric,
    item_tax              numeric,
    shipping_price        numeric,
    shipping_tax          numeric,
    shipping_discount     numeric,
    promotion_discount    numeric,
    promotion_id          text,
    gift_wrap_price       numeric,
    gift_wrap_tax         numeric,
    refund_fee            numeric,
    product_cost          numeric,
    product_cost_amount   numeric,
    product_cost_currency text,
    product_shipping_cost          numeric,
    product_shipping_cost_amount   numeric,
    product_shipping_cost_currency text,
    product_arrive_cost          numeric,
    product_arrive_cost_amount   numeric,
    product_arrive_cost_currency text,
    product_vat           numeric,
    product_vat_amount    numeric,
    product_vat_currency  text,
    selling_manager_id    text,
    selling_manager_name  text,
    buyer_requested_cancel boolean,
    buyer_cancel_reason   text,
    sale_order_promotions jsonb,
    PRIMARY KEY (source_account, scope_base, entity_key, item_ordinal),
    FOREIGN KEY (source_account, scope_base, entity_key)
        REFERENCES core.sale_order_processed (source_account, scope_base, entity_key) ON DELETE CASCADE
);

COMMENT ON TABLE core.sale_order_item_processed IS
 'api_020 itemVos rows, one row per one-based array position; cascades from the order header it belongs to.';
COMMENT ON COLUMN core.sale_order_item_processed.sale_order_promotions IS
 'Source saleOrderPromotionVOS reduced to itemId, promotionId and promotionType; a missing or non-array value stays NULL.';

-- api_023 refund slice rows. The source publishes a whole date slice per scope with no stable row id, so the
-- key is the row position inside the published slice: identical source lines stay distinct rows at the
-- ordinals they occupy, and a replaced slice can never show two batches of the same scope at once. Each
-- nested amount object is split into its currencyAmount and currencyCode; the sign is the source sign.
CREATE TABLE core.sale_refund_order_processed (
    source_account          text NOT NULL,
    scope_key               text NOT NULL,
    page_no                 integer NOT NULL CHECK (page_no > 0),
    ordinal                 integer NOT NULL CHECK (ordinal > 0),
    batch_id                bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    batch_business_date     date,
    raw_path                text[] NOT NULL,
    order_id                text,
    market_id               text,
    msku                    text,
    type_detail             text,
    price                   numeric,
    currency                text,
    base_amount             numeric,
    base_currency           text,
    market_amount           numeric,
    market_currency         text,
    purchase_date           text,
    settlement_time         text,
    settlement_time_market  text,
    purchase_day            date,
    settlement_day          date,
    settlement_market_day   date,
    PRIMARY KEY (source_account, scope_key, page_no, ordinal)
);

COMMENT ON TABLE core.sale_refund_order_processed IS
 'api_023 refund rows of the current published slice of one scope; the key is the slice row position, not a source id.';

-- One row per raw batch this module has projected: the projector's own idempotency ledger. It stays separate
-- from core.reporting_batch so the reporting candidate scan is not disturbed, and a batch is written here
-- only together with the rows it describes.
CREATE TABLE core.sale_order_projected_batch (
    dataset          text NOT NULL CHECK (dataset IN ('api_020', 'api_023')),
    source_account   text NOT NULL,
    batch_id         bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    order_count      bigint NOT NULL DEFAULT 0 CHECK (order_count >= 0),
    item_count       bigint NOT NULL DEFAULT 0 CHECK (item_count >= 0),
    refund_count     bigint NOT NULL DEFAULT 0 CHECK (refund_count >= 0),
    warnings         text[] NOT NULL DEFAULT '{}',
    processed_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (dataset, source_account, batch_id)
);

COMMENT ON TABLE core.sale_order_projected_batch IS
 'api_020 and api_023 batches already projected; separate from core.reporting_batch.';

-- Published state of the processed layer, one row per dataset and source scope, written in the same
-- transaction as the rows it describes. For api_020 this is the newest successful processing event of the
-- scope, because an entity dataset has no per-scope pointer of its own; each order row still carries the
-- batch that produced it. For api_023 it is the current published slice of that scope. published_at is the
-- raw collection publication time, never a source update date, and processed_at is when these rows were
-- written; a stale projection therefore cannot be presented as fresh.
CREATE TABLE core.sale_order_publication (
    dataset               text NOT NULL CHECK (dataset IN ('api_020', 'api_023')),
    source_account        text NOT NULL,
    scope_key             text NOT NULL,
    batch_id              bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    batch_business_date   date,
    published_at          timestamptz,
    processed_at          timestamptz NOT NULL DEFAULT now(),
    page_count            integer CHECK (page_count IS NULL OR page_count >= 0),
    row_count             bigint NOT NULL CHECK (row_count >= 0),
    item_count            bigint NOT NULL DEFAULT 0 CHECK (item_count >= 0),
    warnings              text[] NOT NULL DEFAULT '{}',
    PRIMARY KEY (dataset, source_account, scope_key)
);

COMMENT ON TABLE core.sale_order_publication IS
 'Published state of the sale order processed layer; published_at is collection publication time, processed_at is when these rows were written.';

CREATE INDEX ix_sale_order_processed_market_day ON core.sale_order_processed (source_account, market_id, purchase_day);
CREATE INDEX ix_sale_order_processed_order ON core.sale_order_processed (source_account, order_id);
CREATE INDEX ix_sale_order_processed_batch ON core.sale_order_processed (batch_id);
CREATE INDEX ix_sale_order_item_processed_asin ON core.sale_order_item_processed (source_account, market_id, asin);
CREATE INDEX ix_sale_order_item_processed_sku ON core.sale_order_item_processed (source_account, seller_sku);
CREATE INDEX ix_sale_order_item_processed_order ON core.sale_order_item_processed (source_account, order_id);
CREATE INDEX ix_sale_order_item_processed_batch ON core.sale_order_item_processed (batch_id);
CREATE INDEX ix_sale_refund_processed_order ON core.sale_refund_order_processed (source_account, order_id);
CREATE INDEX ix_sale_refund_processed_day ON core.sale_refund_order_processed (source_account, settlement_day);
CREATE INDEX ix_sale_refund_processed_batch ON core.sale_refund_order_processed (batch_id);
CREATE INDEX ix_sale_order_publication_batch ON core.sale_order_publication (batch_id);
CREATE INDEX ix_sale_order_projected_batch_batch ON core.sale_order_projected_batch (batch_id);

-- The four mart views are the only read surface of this module and they read the processed tables alone, so no
-- request path of this module reads raw. Each view names its columns explicitly: a column added to a core table
-- is never exposed by accident, and buyer personal fields have no column to leak in the first place.
CREATE VIEW mart.sale_orders AS
SELECT f.source_account, f.scope_base, f.entity_key, f.batch_id,
       f.batch_business_date, f.page_no, f.raw_path, f.id,
       f.order_id, f.seller_order_id, f.market_id, f.sales_channel,
       f.purchase_date, f.last_update_date, f.update_date, f.time_zone,
       f.purchase_day, f.last_update_day, f.order_status, f.order_type,
       f.fulfillment, f.payment_method, f.b2b, f.tbyb_order,
       f.bogus_flag, f.evaluation, f.rating, f.refund,
       f.returns, f.replaced_order_id, f.request_review_status, f.currency_code,
       f.order_total, f.order_total_amount, f.order_total_currency, f.item_count,
       f.carrier, f.ship_service_level, f.shipment_level, f.shipment_warehouse_id,
       f.shipment_warehouse, f.shipments_method, f.shipments_method_name, f.ship_number,
       f.ship_price, f.ship_currency, f.earliest_ship, f.last_ship,
       f.earliest_delivery, f.last_delivery, f.vat, f.vat_permission,
       f.buyer_tax_classifications, f.server_id, f.address_country_code, f.address_state_or_region,
       f.address_city, f.address_county, f.address_postal_code
FROM core.sale_order_processed f;

CREATE VIEW mart.sale_order_items AS
SELECT f.source_account, f.scope_base, f.entity_key, f.item_ordinal,
       f.batch_id, f.page_no, f.raw_path, f.order_id,
       f.market_id, f.currency_code, f.order_status, f.purchase_day,
       f.last_update_day, f.id, f.fid, f.item_id,
       f.asin, f.asin_url, f.seller_sku, f.sku,
       f.spu, f.spu_name, f.product_name, f.listing_title,
       f.listing_level, f.small_image_url, f.quantity_ordered, f.quantity_shipped,
       f.selling_price, f.item_price, f.item_tax, f.shipping_price,
       f.shipping_tax, f.shipping_discount, f.promotion_discount, f.promotion_id,
       f.gift_wrap_price, f.gift_wrap_tax, f.refund_fee, f.product_cost,
       f.product_cost_amount, f.product_cost_currency, f.product_shipping_cost, f.product_shipping_cost_amount,
       f.product_shipping_cost_currency, f.product_arrive_cost, f.product_arrive_cost_amount, f.product_arrive_cost_currency,
       f.product_vat, f.product_vat_amount, f.product_vat_currency, f.selling_manager_id,
       f.selling_manager_name, f.buyer_requested_cancel, f.buyer_cancel_reason, f.sale_order_promotions
FROM core.sale_order_item_processed f;

-- A refund row is only published when its own batch is still the published slice of its scope, so the join
-- both proves freshness and attaches the publication times; a slice replaced underneath cannot be read as
-- current.
CREATE VIEW mart.sale_refund_orders AS
SELECT f.source_account, f.scope_key, f.page_no, f.ordinal,
       f.batch_id, f.batch_business_date, f.raw_path, f.order_id,
       f.market_id, f.msku, f.type_detail, f.price,
       f.currency, f.base_amount, f.base_currency, f.market_amount,
       f.market_currency, f.purchase_date, f.settlement_time, f.settlement_time_market,
       f.purchase_day, f.settlement_day, f.settlement_market_day,
       p.published_at, p.processed_at
FROM core.sale_refund_order_processed f
JOIN core.sale_order_publication p
  ON p.dataset = 'api_023' AND p.source_account = f.source_account
 AND p.scope_key = f.scope_key AND p.batch_id = f.batch_id;

CREATE VIEW mart.sale_order_publications AS
SELECT f.dataset, f.source_account, f.scope_key, f.batch_id,
       f.batch_business_date, f.published_at, f.processed_at, f.page_count,
       f.row_count, f.item_count, f.warnings
FROM core.sale_order_publication f;

COMMENT ON VIEW mart.sale_orders IS
 'api_020 order headers from the processed layer; one row per published entity head.';
COMMENT ON VIEW mart.sale_order_items IS
 'api_020 order item rows from the processed layer; order header amounts are never repeated here.';
COMMENT ON VIEW mart.sale_refund_orders IS
 'api_023 refund rows of the published slice of each scope, joined to its publication for freshness.';
COMMENT ON VIEW mart.sale_order_publications IS
 'Published processed state for api_020 and api_023; published_at is collection publication time and processed_at the processing time of these rows.';

GRANT SELECT, INSERT, UPDATE, DELETE ON
    core.sale_order_processed,
    core.sale_order_item_processed,
    core.sale_refund_order_processed,
    core.sale_order_projected_batch,
    core.sale_order_publication
    TO yfn_collector;

GRANT SELECT ON mart.sale_orders, mart.sale_order_items, mart.sale_refund_orders,
    mart.sale_order_publications
    TO yfn_reader;

-- yfn_data_viewer is optional on this installation: granted only where the role already exists, and no role is
-- created here. hermes_reader is deliberately not granted anything by this migration.
DO $grants$
DECLARE
    grantee name;
BEGIN
    FOR grantee IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = 'yfn_data_viewer' LOOP
        EXECUTE format('GRANT USAGE ON SCHEMA mart TO %I', grantee);
        EXECUTE format('GRANT SELECT ON mart.sale_orders, mart.sale_order_items, mart.sale_refund_orders, '
                       'mart.sale_order_publications TO %I', grantee);
    END LOOP;
END
$grants$;

COMMIT;
