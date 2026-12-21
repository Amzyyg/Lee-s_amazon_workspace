-- Business analysis finance lines: 063 daily settlement profit slices plus this module's own publication state.
--
-- api_063 (financial analysis V2) is a date slice: one current published batch per source scope and no stable source
-- row id. A slice replaces the previous published slice of its scope inside one transaction, so the physical key
-- carries the page position and the row position inside that page and never an invented business key: identical
-- source lines stay distinct rows at the ordinals they occupy, and a replaced slice can never show two batches of the
-- same scope at once.
--
-- queryType is a grain of its own (market, category, father_asin, asin, spu, sku, msku): the same settlement day is
-- collected once per grain and the dimension column of one grain is not comparable with another, so query_type and
-- dimension_key sit next to the amounts and every later sum must pick one grain first. Nothing is added across grains.
--
-- Amounts are the source local-currency numbers, signed and unrounded: cost lines keep the source sign (costs
-- negative), and nothing here is converted, rounded or summed across currencies. detail_cogs, detail_refunds and
-- detail_storage repeat the three components the ASIN rankings need, kept apart from the waterfall columns.
--
-- core.schema_version is deliberately NOT changed here: fixed_window.py and raw_collect.py refuse to run unless the
-- maximum version is 3, and this migration only adds module tables and one view.

BEGIN;
SET LOCAL lock_timeout = '10s';

DO $preflight$
BEGIN
    IF (SELECT max(version) FROM core.schema_version) IS DISTINCT FROM 3 THEN
        RAISE EXCEPTION 'Expected core.schema_version 3 before 0044';
    END IF;
    IF to_regclass('raw.collection_batch') IS NULL OR to_regclass('raw.api_063_page_v2') IS NULL THEN
        RAISE EXCEPTION 'Expected the raw page and publication tables of migration 0002';
    END IF;
END
$preflight$;

-- 063 settlement lines of the current published slice of one scope. raw_path names the source row, so a line can be
-- traced back to the exact page payload it was read from.
CREATE TABLE core.ba_finance_line (
    source_account      text NOT NULL,
    scope_key           text NOT NULL,
    page_no             integer NOT NULL CHECK (page_no > 0),
    ordinal             integer NOT NULL CHECK (ordinal > 0),
    batch_id            bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    batch_business_date date,
    raw_path            text[] NOT NULL,
    settlement_day      date,
    query_type          text,
    market_id           text,
    dimension_key       text,
    currency            text,
    sales               numeric,
    purchase            numeric,
    freight             numeric,
    commission          numeric,
    fba_fee             numeric,
    storage             numeric,
    ads                 numeric,
    promo               numeric,
    refunds             numeric,
    tax_net             numeric,
    other               numeric,
    profit              numeric,
    detail_cogs         numeric,
    detail_refunds      numeric,
    detail_storage      numeric,
    PRIMARY KEY (source_account, scope_key, page_no, ordinal)
);

COMMENT ON TABLE core.ba_finance_line IS
 'api_063 settlement lines of the current published slice of one scope; the key is the slice row position, not a source id.';
COMMENT ON COLUMN core.ba_finance_line.query_type IS
 'Source queryType grain (market, category, father_asin, asin, spu, sku, msku); amounts of different grains are never added.';

-- Published state, one row per source scope, written in the same transaction as the rows it describes. A scope whose
-- slice came back empty still gets its row with row_count 0, so an empty day is published state and not a stale
-- previous slice. published_at is the raw collection publication time, never a source update date, and processed_at is
-- when these rows were written.
CREATE TABLE core.ba_finance_publication (
    source_account  text NOT NULL,
    scope_key       text NOT NULL,
    batch_id        bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    settlement_day  date,
    published_at    timestamptz,
    processed_at    timestamptz NOT NULL DEFAULT now(),
    row_count       bigint NOT NULL CHECK (row_count >= 0),
    PRIMARY KEY (source_account, scope_key)
);

COMMENT ON TABLE core.ba_finance_publication IS
 'Published state of the 063 finance lines; an empty slice is recorded with row_count 0, published_at is collection publication time.';

CREATE INDEX ix_ba_finance_line_scope_day ON core.ba_finance_line (source_account, query_type, settlement_day, market_id);

-- The view is the only read surface of this module and names its columns explicitly: a column added to the core table
-- is never exposed by accident.
CREATE VIEW mart.ba_finance_daily AS
SELECT f.source_account, f.scope_key, f.page_no, f.ordinal,
       f.settlement_day, f.query_type, f.market_id, f.dimension_key,
       f.currency, f.sales, f.purchase, f.freight,
       f.commission, f.fba_fee, f.storage, f.ads,
       f.promo, f.refunds, f.tax_net, f.other,
       f.profit, f.detail_cogs, f.detail_refunds, f.detail_storage,
       f.batch_id, f.batch_business_date, f.raw_path,
       p.published_at, p.processed_at
FROM core.ba_finance_line f
JOIN core.ba_finance_publication p
  ON p.source_account = f.source_account
 AND p.scope_key = f.scope_key
 AND p.batch_id = f.batch_id;

COMMENT ON VIEW mart.ba_finance_daily IS
 'api_063 finance lines of the published slice of each scope, joined to its publication for freshness.';

GRANT SELECT, INSERT, UPDATE, DELETE ON
    core.ba_finance_line,
    core.ba_finance_publication
    TO yfn_collector;

GRANT SELECT ON mart.ba_finance_daily TO yfn_reader;

-- yfn_data_viewer is optional on this installation: granted only where the role already exists, and no role is
-- created here. hermes_reader is deliberately not granted anything by this migration.
DO $grants$
DECLARE
    grantee name;
BEGIN
    FOR grantee IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = 'yfn_data_viewer' LOOP
        EXECUTE format('GRANT USAGE ON SCHEMA mart TO %I', grantee);
        EXECUTE format('GRANT SELECT ON mart.ba_finance_daily TO %I', grantee);
    END LOOP;
END
$grants$;

COMMIT;
