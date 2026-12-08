-- FBA shipment transit processed layer: persistent typed core rows, one persistent mart table for the
-- read-only endpoint, and this module's own publication metadata.
--
-- collectors/fba_transit_project.py reads the current published entity heads of api_151 (FBA shipment)
-- and api_142 (shipment delivery), derives one business observation per FBA shipment and replaces only
-- this module's rows of one source account inside one transaction. The endpoint reads only the two mart
-- tables below; no request path of this module reads raw pages, raw.entity_head or raw.current_batch at
-- request time.
--
-- A business observation is one FBA shipment. Source records are never multiplied by SKU, product or
-- quantity, and a delivery is never counted as an observation of its own.
--
-- core.schema_version is deliberately NOT changed here: the existing projection task refuses to run
-- unless the maximum version is 3, and this migration only adds module tables.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$ BEGIN
    IF to_regclass('raw.collection_batch') IS NULL THEN
        RAISE EXCEPTION 'Expected the raw collection schema to exist before 0015';
    END IF;
END $$;

-- One row per source entity head this module currently reads: the raw head identity
-- (source_account, entity_key) plus the exact page/JSON path the record came from. A head that moves to
-- a newer batch updates its own row in place, so the current batch of every head stays addressable
-- without re-reading an older batch. api_151 and api_142 share the same column shape where the source
-- fields are the same, and each table keeps only its own dataset fields.
--
-- received_date is the source receivingAt/confirmShipmentDate calendar date, derived once from the first
-- ten characters of a strict ISO date; a source value that does not parse stays NULL and is reported as
-- an exclusion by the projector, never as an invented date.
--
-- source_updated_at is the source record update timestamp (api_151 updatedAt, api_142 updateTime) and
-- stays NULL when the source value is missing or unparsable. The source states no time zone, so the
-- column is timestamp without time zone and must not be compared with the timestamptz columns below.
--
-- source_published_at stays NULL: this raw family records no publication timestamp per entity batch
-- (an entity dataset has no per-scope pointer), and collection completion is not substituted for it.
CREATE TABLE core.fba_transit_shipment (
    source_account      text NOT NULL,
    entity_key          text NOT NULL,
    batch_id            bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    page_no             integer NOT NULL,
    scope_base          text NOT NULL,
    raw_path            text[] NOT NULL,
    id                  text,
    shipment_id         text,
    shipment_name       text,
    status              text,
    country             text,
    received_date       date,
    delivery_codes      text[] NOT NULL,
    source_updated_at   timestamp,
    source_published_at timestamptz,
    PRIMARY KEY (source_account, entity_key)
);

COMMENT ON TABLE core.fba_transit_shipment IS
 'api_151 FBA shipment entities, one row per current published entity head; received_date is the source receivingAt date, derived once.';
COMMENT ON COLUMN core.fba_transit_shipment.delivery_codes IS
 'Source dlCodeList order with exact duplicate strings collapsed; no delivery is joined or counted here.';

CREATE INDEX ix_fba_transit_shipment_id ON core.fba_transit_shipment (source_account, shipment_id);

CREATE TABLE core.fba_transit_delivery (
    source_account      text NOT NULL,
    entity_key          text NOT NULL,
    batch_id            bigint NOT NULL REFERENCES raw.collection_batch(batch_id),
    page_no             integer NOT NULL,
    scope_base          text NOT NULL,
    raw_path            text[] NOT NULL,
    id                  text,
    delivery_code       text,
    shipped_date        date,
    transport_name      text,
    from_warehouse_type text,
    warehouse_type      text,
    source_updated_at   timestamp,
    source_published_at timestamptz,
    PRIMARY KEY (source_account, entity_key)
);

COMMENT ON TABLE core.fba_transit_delivery IS
 'api_142 delivery entities, one row per current published entity head; shipped_date is the source confirmShipmentDate date, derived once.';
COMMENT ON COLUMN core.fba_transit_delivery.transport_name IS
 'Raw source transportName description; the transport mode is classified from its literal fragments, never from the numeric shipment transport id.';

CREATE INDEX ix_fba_transit_delivery_code ON core.fba_transit_delivery (source_account, delivery_code);

-- One processed business observation per source account and FBA shipment. Column names follow the API
-- row contract so the endpoint projects them without renaming. region is NULL for a source country that
-- is outside the UK/Europe lists: such a row is stored as observed evidence but is never presented as
-- Europe and never counted by the endpoint. mode is NULL when no single recognized mode could be
-- classified (missing, unknown or ambiguous transport description).
--
-- transit_days is the calendar-day difference between the FBA receipt date and the confirmed shipment
-- date of the one associated delivery. It is NULL exactly when exclusion_reason is set: an excluded
-- observation is never given a zero, clamped or expected duration.
CREATE TABLE mart.fba_transit (
    source_account    text NOT NULL,
    shipment_id       text NOT NULL,
    shipment_name     text,
    country           text,
    region            text CHECK (region IN ('UK', 'EU')),
    mode              text CHECK (mode IN ('truck', 'rail', 'sea')),
    delivery_codes    text[] NOT NULL,
    transport_name    text,
    shipped_date      date,
    received_date     date,
    transit_days      integer,
    exclusion_reason  text CHECK (exclusion_reason IN ('cancelled', 'missingDelivery', 'multipleDeliveries',
        'ambiguousMode', 'unknownMode', 'missingShippedDate', 'missingReceivedDate', 'negativeDuration')),
    shipment_batch_id bigint NOT NULL,
    delivery_batch_id bigint,
    processed_at      timestamptz NOT NULL,
    PRIMARY KEY (source_account, shipment_id),
    CONSTRAINT fba_transit_days_only_when_valid CHECK ((exclusion_reason IS NULL) = (transit_days IS NOT NULL))
);

COMMENT ON TABLE mart.fba_transit IS
 'One row per FBA shipment observation from the processed layer; region and mode are NULL when the source does not prove them.';
COMMENT ON COLUMN mart.fba_transit.exclusion_reason IS
 'First applicable business exclusion; a row with a reason has no transit_days and is never counted as a valid observation.';
COMMENT ON COLUMN mart.fba_transit.shipment_batch_id IS
 'Raw collection batch of the shipment head this row was built from, after deterministic head deduplication.';

CREATE INDEX ix_fba_transit_region_mode ON mart.fba_transit (region, mode);
CREATE INDEX ix_fba_transit_received ON mart.fba_transit (received_date DESC);

-- Published state of the processed layer, one row per source account. It is written inside the same
-- transaction as the rows it describes, so a failed rebuild never publishes metadata and the previous
-- publication survives.
--
-- processed_at is when these rows were written. shipment_source_at and delivery_source_at are the newest
-- collection completion time among the published source batches the included heads came from; they are
-- collection completion, not a source business update time, and they prove no full-history coverage.
-- shipment_count counts mart.fba_transit observations and delivery_count counts the core delivery rows
-- that were read for this account.
CREATE TABLE mart.fba_transit_publication (
    source_account     text PRIMARY KEY,
    processed_at       timestamptz NOT NULL,
    shipment_source_at timestamptz,
    delivery_source_at timestamptz,
    shipment_count     bigint NOT NULL CHECK (shipment_count >= 0),
    delivery_count     bigint NOT NULL CHECK (delivery_count >= 0),
    warnings           text[] NOT NULL DEFAULT '{}'
);

COMMENT ON TABLE mart.fba_transit_publication IS
 'Published processed state of the FBA transit module per source account; the source timestamps are collection completion of the contributing published batches.';

-- The projector writes these persistent mart tables directly, so the collector role needs DML on them
-- as well; the reader role keeps SELECT only, exactly like every other mart object of this project.
GRANT SELECT, INSERT, UPDATE, DELETE ON
    core.fba_transit_shipment,
    core.fba_transit_delivery
    TO yfn_collector;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    mart.fba_transit,
    mart.fba_transit_publication
    TO yfn_collector;

GRANT SELECT ON mart.fba_transit, mart.fba_transit_publication TO yfn_reader;

COMMIT;
