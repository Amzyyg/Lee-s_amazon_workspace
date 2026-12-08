-- Competitor monitoring: one independent watchlist per project+site, one daily snapshot per watched ASIN,
-- complete raw evidence, append-only normalized snapshots and a preferred-source read model.
--
-- ops.refresh_request.module_key already admits 'competitorMonitoring' (0016, kept by 0022) and business_date
-- already exists (0020), so no constraint is changed here: this migration only adds the module's own objects.
BEGIN;
SET LOCAL lock_timeout = '10s';

-- Current watchlist only. A row is enabled/disabled in place; removing an ASIN deletes this configuration row and
-- nothing else, so the raw response and the normalized snapshot of that ASIN stay readable. Re-adding the same ASIN
-- starts a fresh configuration row and can still read the retained history of the earlier monitoring period.
CREATE TABLE ops.competitor_monitor_configuration (
    project_id text NOT NULL,
    site_code  text NOT NULL,
    asin       text NOT NULL,
    enabled    boolean NOT NULL DEFAULT false,
    position   integer NOT NULL CHECK (position >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, site_code, asin),
    FOREIGN KEY (project_id, site_code) REFERENCES ops.project_site (project_id, site_code),
    CHECK (asin ~ '^[A-Z0-9]{10}$')
);
COMMENT ON TABLE ops.competitor_monitor_configuration IS
 'Current project+site competitor watchlist (ASIN uppercase, display order in position, per-ASIN enabled flag). Removing an entry never deletes raw/core history. Daily at 09:10 Asia/Shanghai; independent of the keyword monitor.';

-- One scheduled collection per scope and business day: a second run of the same day is refused by the database
-- before any paid call, which is the same convention as the keyword monitor (0022).
CREATE UNIQUE INDEX ux_competitor_monitor_daily_run
    ON ops.refresh_request (project_id, site_code, business_date)
    WHERE module_key = 'competitorMonitoring' AND channel = 'schedule';

-- Full MCP response of one provider attempt, stored before any normalization. No token, header or
-- credential-bearing URL is written: the collector only stores the documented request arguments and the
-- redacted/decoded business payload (an undecodable body is kept as {"responseText": ...}).
CREATE TABLE raw.competitor_snapshot_response (
    response_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id        text NOT NULL REFERENCES ops.refresh_request (request_id),
    attempt_no        integer NOT NULL,
    project_id        text NOT NULL,
    site_code         text NOT NULL,
    asin              text NOT NULL,
    provider_id       text NOT NULL,
    interface_id      text NOT NULL,
    request_arguments jsonb NOT NULL,
    business_date     date NOT NULL,
    http_status       integer,
    started_at        timestamptz NOT NULL,
    received_at       timestamptz NOT NULL,
    payload           jsonb,
    error_code        text,
    UNIQUE (request_id, attempt_no),
    CHECK (payload IS NOT NULL OR error_code IS NOT NULL)
);
COMMENT ON TABLE raw.competitor_snapshot_response IS
 'One provider attempt of one watched ASIN: full business JSON, request arguments, provider, interface, scope, attempt number and timestamps. Never read, updated or deleted by the API.';

CREATE INDEX ix_competitor_snapshot_response_scope ON raw.competitor_snapshot_response
    (project_id, site_code, business_date, asin);

-- Normalized daily snapshot, append-only. business_date is the Asia/Shanghai collection day the snapshot belongs to;
-- data_date is the source's own update date (the collection day when the provider reports no update time), so a
-- stored value is never relabelled as a day it was not observed on. price stays a decimal and NULL means unknown.
CREATE TABLE core.competitor_snapshot (
    source_response_id bigint NOT NULL REFERENCES raw.competitor_snapshot_response (response_id),
    project_id         text NOT NULL,
    site_code          text NOT NULL,
    asin               text NOT NULL,
    business_date      date NOT NULL,
    data_date          date NOT NULL,
    provider_id        text NOT NULL CHECK (provider_id IN ('sellersprite', 'sorftime-legacy')),
    price              numeric(12, 2) CHECK (price IS NULL OR price >= 0),
    price_basis        text NOT NULL CHECK (price_basis IN ('listed', 'afterCoupon')),
    currency           text NOT NULL,
    coupon             text,
    image_url          text,
    title              text,
    subcategory_ranks  jsonb NOT NULL DEFAULT '[]'::jsonb,
    source_updated_at  timestamptz,
    collected_at       timestamptz NOT NULL,
    PRIMARY KEY (source_response_id, asin)
);
COMMENT ON TABLE core.competitor_snapshot IS
 'One normalized snapshot per provider response and ASIN. price_basis states whether price is the listing price (SellerSprite) or the price already after coupon (Sorftime); coupon is kept as returned and is never subtracted twice. A successful empty response writes no row, so "no data" is distinguishable from a zero price.';
CREATE INDEX ix_competitor_snapshot_scope_date ON core.competitor_snapshot
    (project_id, site_code, business_date, asin, provider_id);

-- Daily display: one row per scope+ASIN+collection day, SellerSprite preferred over Sorftime, then the latest
-- collected evidence. The view never fills yesterday's price or rank into today, and it never reads the current
-- watchlist: a removed ASIN keeps its stored days readable.
CREATE VIEW mart.competitor_snapshot_daily AS
SELECT DISTINCT ON (project_id, site_code, asin, business_date)
    project_id, site_code, asin, business_date, data_date, provider_id, price, price_basis, currency, coupon,
    image_url, title, subcategory_ranks, source_updated_at, collected_at, source_response_id
FROM core.competitor_snapshot
ORDER BY project_id, site_code, asin, business_date,
         CASE provider_id WHEN 'sellersprite' THEN 0 ELSE 1 END,
         collected_at DESC, source_response_id DESC;
COMMENT ON VIEW mart.competitor_snapshot_daily IS
 'Daily snapshot for one project+site+ASIN+collection day. SellerSprite wins when both sources stored the same day. Raw payloads are never projected here.';

-- ---------------------------------------------------------------------- privileges
--
-- Application configuration role: manages the current watchlist (add/enable/disable/remove) and reads its own
-- snapshot view through the separate reader connection. It never touches raw/core and cannot read a credential.
GRANT SELECT, INSERT, UPDATE, DELETE ON ops.competitor_monitor_configuration TO yfn_ops_app;

-- Collector: reads the watchlist, creates the daily request row of its own schedule, stores the raw evidence and the
-- normalized snapshot, writes the per-attempt ledger rows and finalizes the request state it owns.
GRANT SELECT ON ops.competitor_monitor_configuration TO yfn_collector;
GRANT INSERT ON ops.refresh_request TO yfn_collector;
GRANT UPDATE (business_date, state, started_at, finished_at, error_code, error_message, notes, progress)
    ON ops.refresh_request TO yfn_collector;
GRANT INSERT ON ops.usage_ledger TO yfn_collector;
GRANT USAGE ON SEQUENCE ops.usage_ledger_ledger_id_seq TO yfn_collector;
-- Raw evidence is INSERT-only: the collector never reads or rewrites a stored response. The identity is taken from
-- currval(), so no SELECT on the table or its columns is needed (RETURNING would need it and would fail).
GRANT INSERT ON raw.competitor_snapshot_response TO yfn_collector;
GRANT USAGE ON SEQUENCE raw.competitor_snapshot_response_response_id_seq TO yfn_collector;
GRANT INSERT ON core.competitor_snapshot TO yfn_collector;

-- Reader: the API reads the mart view only.
GRANT SELECT ON mart.competitor_snapshot_daily TO yfn_reader;
COMMIT;
