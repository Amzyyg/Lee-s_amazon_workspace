-- Typed attributes from existing published listing raw; no ERP requests, no snapshot migration.
BEGIN;
CREATE TABLE core.listing_attributes (
 batch_id bigint NOT NULL,
 market_id text NOT NULL,
 listing_id text NOT NULL,
 fee numeric,
 fee_currency text,
 fee_source text,
 length numeric,
 width numeric,
 height numeric,
 dimension_unit text,
 weight numeric,
 weight_unit text,
 projected_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(batch_id,market_id,listing_id),
 FOREIGN KEY(batch_id,market_id,listing_id) REFERENCES core.listing(batch_id,market_id,listing_id)
);
CREATE VIEW mart.listings_enriched AS
 SELECT l.*,a.fee,a.fee_currency,a.fee_source,a.length,a.width,a.height,a.dimension_unit,a.weight,a.weight_unit,a.projected_at AS attributes_projected_at
 FROM mart.listings l LEFT JOIN core.listing_attributes a USING(batch_id,market_id,listing_id);
GRANT SELECT,INSERT,UPDATE ON core.listing_attributes TO yfn_collector;
GRANT SELECT ON mart.listings_enriched TO yfn_reader,yfn_collector;
COMMIT;
