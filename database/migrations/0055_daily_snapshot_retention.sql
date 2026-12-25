-- Local source only: execute separately when server database changes are authorized.
-- Retain published daily inventory and buyer voice snapshots. Apply once during coordinated activation.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('core.daily_snapshot_publication') IS NOT NULL THEN
        RAISE EXCEPTION '0055 was already applied';
    END IF;
END $$;

CREATE TABLE core.daily_snapshot_publication (
    dataset        text NOT NULL,
    source_account text NOT NULL,
    scope_key      text NOT NULL,
    snapshot_day   date NOT NULL,
    batch_id       bigint NOT NULL UNIQUE REFERENCES raw.collection_batch (batch_id),
    published_at   timestamptz NOT NULL,
    row_count      integer NOT NULL,
    PRIMARY KEY (dataset, source_account, scope_key, snapshot_day)
);

CREATE TABLE core.domestic_inventory_daily (
    batch_id                 bigint NOT NULL REFERENCES core.daily_snapshot_publication (batch_id) ON DELETE CASCADE,
    page_no                  integer NOT NULL,
    ordinal                  integer NOT NULL,
    published_at             timestamptz NOT NULL,
    snapshot_day             date NOT NULL,
    source_account           text NOT NULL,
    scope_key                text NOT NULL,
    sku                      text,
    msku                     text,
    asin                     text,
    fnsku                    text,
    product_id               text,
    warehouse_id             text,
    warehouse_country        text,
    warehouse_type           text,
    unit                     text,
    available_quantity       numeric,
    inbound_quantity         numeric,
    reserved_quantity        numeric,
    reserved_fc_transfer     numeric,
    erp_inbound_working       numeric,
    erp_inbound_wait_shipped  numeric,
    inventory_quantity       numeric,
    defective_quantity       numeric,
    po_quantity              numeric,
    purchase_quantity        numeric,
    pl_quantity              numeric,
    PRIMARY KEY (batch_id, page_no, ordinal)
);

CREATE INDEX ix_domestic_inventory_daily_sku
    ON core.domestic_inventory_daily (source_account, scope_key, sku, warehouse_id, snapshot_day DESC);

CREATE TABLE core.fba_inventory_age_daily (
    batch_id               bigint NOT NULL REFERENCES core.daily_snapshot_publication (batch_id) ON DELETE CASCADE,
    page_no                integer NOT NULL,
    ordinal                integer NOT NULL,
    published_at           timestamptz NOT NULL,
    snapshot_day           date NOT NULL,
    source_account         text NOT NULL,
    scope_key              text NOT NULL,
    sku                    text,
    msku                   text,
    asin                   text,
    fnsku                  text,
    product_id             text,
    warehouse_id           text,
    region                 text,
    warehouse_type         text,
    unit                   text,
    available              numeric,
    inbound                numeric,
    reserved               numeric,
    fc_transfer            numeric,
    erp_awaiting_out        numeric,
    erp_awaiting_shipment   numeric,
    on_hand                numeric,
    unsellable             numeric,
    erp_inbound_shipped     numeric,
    erp_inbound_receiving   numeric,
    fc_processing          numeric,
    customer_orders        numeric,
    good_available         numeric,
    age_0_30               numeric,
    age_31_60              numeric,
    age_61_90              numeric,
    age_91_180             numeric,
    age_over_180           numeric,
    PRIMARY KEY (batch_id, page_no, ordinal)
);

CREATE INDEX ix_fba_inventory_age_daily_asin
    ON core.fba_inventory_age_daily (source_account, scope_key, asin, warehouse_id, snapshot_day DESC);

CREATE TABLE core.buyer_voice_daily (
    batch_id                                 bigint NOT NULL REFERENCES core.daily_snapshot_publication (batch_id) ON DELETE CASCADE,
    page_no                                  integer NOT NULL,
    ordinal                                  integer NOT NULL,
    published_at                             timestamptz NOT NULL,
    snapshot_day                             date NOT NULL,
    source_account                           text NOT NULL,
    scope_key                                text NOT NULL,
    id                                       text,
    sku                                      text,
    asin                                     text,
    msku                                     text,
    fnsku                                    text,
    market_id                                text,
    market_name                              text,
    pcx_health                               text,
    last_update                              text,
    update_time                              text,
    most_common_return_reason_bucket         text,
    ncx_rate                                 numeric,
    ncx_count                                numeric,
    order_count                              numeric,
    most_common_return_reason_bucket_count   numeric,
    most_common_return_reason_bucket_percent numeric,
    last_update_day                          date,
    return_reason_buckets                    jsonb,
    PRIMARY KEY (batch_id, page_no, ordinal)
);

CREATE INDEX ix_buyer_voice_daily_asin
    ON core.buyer_voice_daily (source_account, scope_key, market_id, asin, snapshot_day DESC);

CREATE VIEW mart.daily_snapshot_publication AS SELECT * FROM core.daily_snapshot_publication;
CREATE VIEW mart.domestic_inventory_daily AS SELECT * FROM core.domestic_inventory_daily;
CREATE VIEW mart.fba_inventory_age_daily AS SELECT * FROM core.fba_inventory_age_daily;
CREATE VIEW mart.buyer_voice_daily AS SELECT * FROM core.buyer_voice_daily;

GRANT SELECT, INSERT, DELETE ON core.daily_snapshot_publication, core.domestic_inventory_daily,
    core.fba_inventory_age_daily, core.buyer_voice_daily TO yfn_collector;
GRANT SELECT ON mart.daily_snapshot_publication, mart.domestic_inventory_daily,
    mart.fba_inventory_age_daily, mart.buyer_voice_daily TO yfn_reader;

COMMENT ON TABLE core.daily_snapshot_publication IS
    'One publication per dataset, account and scope per Shanghai day. An absent row means no successful copy. A row_count of 0 means a successful empty copy.';
COMMENT ON TABLE core.domestic_inventory_daily IS
    'One row per domestic inventory snapshot row per Shanghai day. Balances must not be added across days.';
COMMENT ON TABLE core.fba_inventory_age_daily IS
    'One row per FBA inventory age snapshot row per Shanghai day. Balances must not be added across days.';
COMMENT ON TABLE core.buyer_voice_daily IS
    'One row per buyer voice snapshot row per Shanghai day.';

COMMIT;
