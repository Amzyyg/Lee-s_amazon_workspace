-- Operations dashboard: API-managed configuration and an append-only consumption ledger in a dedicated
-- `ops` schema, plus the three business layers for weekly market traffic (ABA weekly search volume).
--
-- Scope of this migration
--   ops.project / ops.project_site / ops.traffic_keyword / ops.provider_credential / ops.refresh_request /
--   ops.usage_ledger                       configuration, run state and consumption attribution
--   raw.market_traffic_response             complete provider business response, saved before transformation
--   core.market_traffic_week                typed weekly rows (provider + keyword + exact source period)
--   mart.market_traffic_publication         published availability per scope + provider
--   mart.market_traffic_week                read view for the API (never a raw projection at query time)
--
-- The API is the only writer of the ops configuration tables and it does so through a dedicated login role
-- (`yfn_ops_app`), never through yfn_reader and never through yfn_collector. The collector role is the only
-- reader of the stored provider secrets and the only writer of raw/core rows, of the publication pointer and
-- of the ledger.
--
-- Nothing here is executed by the API or by a collection pass: apply this file once with yfn_admin during an
-- authorized deployment step.
--
-- core.schema_version is deliberately NOT changed: the existing projection passes refuse to run unless the
-- maximum version is 3, and this migration only adds module objects. No existing object is altered or dropped.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('mart.shops') IS NULL THEN
        RAISE EXCEPTION 'Expected the raw/core/mart schemas to exist before 0016';
    END IF;
    IF to_regclass('ops.project') IS NOT NULL THEN
        RAISE EXCEPTION '0016 was already applied';
    END IF;
END $$;

-- The configuration writer role exists only as a NOLOGIN role here. The deployment step attaches LOGIN with a
-- private password (never stored in this file) and records the connection string as
-- ConnectionStrings:OperationsConfig in the private backend configuration.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yfn_ops_app') THEN
        CREATE ROLE yfn_ops_app NOLOGIN;
    END IF;
END $$;

CREATE SCHEMA ops;

-- One entity for a project and its category-project: a name plus the selected sites. A project without a site
-- cannot exist, and a site exists only inside its project, which is what makes project+site the isolation unit.
CREATE TABLE ops.project (
    project_id  text PRIMARY KEY,
    name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120 AND name = btrim(name)),
    created_at  timestamptz NOT NULL,
    updated_at  timestamptz NOT NULL,
    removed_at  timestamptz
);

COMMENT ON TABLE ops.project IS
 'Operations project (one entity with its category-project); projects are listed in created_at order.';
COMMENT ON COLUMN ops.project.name IS
 'Trimmed display name, unique among projects that were not removed.';

CREATE UNIQUE INDEX ux_ops_project_name ON ops.project (name) WHERE removed_at IS NULL;

-- The scope row. Keywords, provider choice, keys, runs, data and consumption are all attributed to exactly
-- this pair, so no configuration can be inherited from another project or another site.
-- The five site codes are the user's selection vocabulary; they are not derived from mart.shops.market_id.
CREATE TABLE ops.project_site (
    project_id          text NOT NULL REFERENCES ops.project (project_id),
    site_code           text NOT NULL CHECK (site_code IN ('UK', 'DE', 'FR', 'IT', 'ES')),
    primary_provider_id text CHECK (primary_provider_id IN ('xydc', 'sellersprite', 'sorftime-legacy')),
    created_at          timestamptz NOT NULL,
    updated_at          timestamptz NOT NULL,
    removed_at          timestamptz,
    PRIMARY KEY (project_id, site_code)
);

COMMENT ON TABLE ops.project_site IS
 'The isolation unit. A site belongs to exactly one project; removing a site is a soft removal so its history stays addressable.';
COMMENT ON COLUMN ops.project_site.primary_provider_id IS
 'The single ABA provider of this scope; NULL means no provider was selected yet. Other providers are never called implicitly.';

-- Keyword identity inside one scope is the exact literal text. Nothing is normalized, merged, lower-cased or
-- shared with another scope, so 'A/DE', 'A/FR' and 'B/DE' hold three independent keyword rows.
CREATE TABLE ops.traffic_keyword (
    keyword_id  text PRIMARY KEY,
    project_id  text NOT NULL,
    site_code   text NOT NULL,
    keyword     text NOT NULL CHECK (length(btrim(keyword)) BETWEEN 1 AND 200 AND keyword = btrim(keyword)),
    created_at  timestamptz NOT NULL,
    updated_at  timestamptz NOT NULL,
    removed_at  timestamptz,
    FOREIGN KEY (project_id, site_code) REFERENCES ops.project_site (project_id, site_code)
);

COMMENT ON TABLE ops.traffic_keyword IS
 'Market traffic keywords of exactly one project+site scope; removal keeps the row so stored weeks stay explainable.';

CREATE UNIQUE INDEX ux_ops_traffic_keyword_active
    ON ops.traffic_keyword (project_id, site_code, keyword) WHERE removed_at IS NULL;
CREATE INDEX ix_ops_traffic_keyword_scope ON ops.traffic_keyword (project_id, site_code);

-- Provider secrets are write-only for the API role: the secret column is not covered by its column SELECT
-- privilege, so no API query can read a stored key back. Only yfn_collector may select the secret.
-- Priority orders same-provider failover inside one scope; a disabled key releases its priority slot.
CREATE TABLE ops.provider_credential (
    key_id         text PRIMARY KEY,
    project_id     text NOT NULL,
    site_code      text NOT NULL,
    provider_id    text NOT NULL CHECK (provider_id IN ('xydc', 'sellersprite', 'sorftime-legacy')),
    secret         text NOT NULL CHECK (length(secret) >= 8),
    masked_hint    text NOT NULL,
    priority       integer NOT NULL CHECK (priority >= 1),
    state          text NOT NULL CHECK (state IN ('active', 'invalid', 'disabled')),
    created_at     timestamptz NOT NULL,
    updated_at     timestamptz NOT NULL,
    last_invalid_at timestamptz,
    FOREIGN KEY (project_id, site_code) REFERENCES ops.project_site (project_id, site_code)
);

COMMENT ON TABLE ops.provider_credential IS
 'Provider keys scoped strictly to one project+site. masked_hint is the only value any read may return.';
COMMENT ON COLUMN ops.provider_credential.secret IS
 'Write-only from the API role (no column SELECT). Read only by yfn_collector for the provider transport.';

CREATE UNIQUE INDEX ux_ops_provider_credential_priority
    ON ops.provider_credential (project_id, site_code, provider_id, priority) WHERE state <> 'disabled';

-- One row per accepted refresh request; the only status source of this feature.
-- The partial unique index is the durable "one open run per scope+module" guard, so a manual and a scheduled
-- request can never overlap for the same scope.
CREATE TABLE ops.refresh_request (
    request_id            text PRIMARY KEY,
    project_id            text NOT NULL,
    site_code             text NOT NULL,
    module_key            text NOT NULL CHECK (module_key IN ('marketTraffic', 'top100', 'competitorMonitoring', 'ownedAsin')),
    channel               text NOT NULL CHECK (channel IN ('manual', 'schedule')),
    provider_id           text,
    interface_id          text,
    state                 text NOT NULL CHECK (state IN ('pending', 'processing', 'completed', 'failed')),
    requested_at          timestamptz NOT NULL,
    started_at            timestamptz,
    finished_at           timestamptz,
    requested_weeks       integer NOT NULL CHECK (requested_weeks BETWEEN 1 AND 52),
    resolved_window_from  date,
    resolved_window_to    date,
    error_code            text,
    error_message         text,
    notes                 text[] NOT NULL DEFAULT '{}',
    missing_weeks         jsonb NOT NULL DEFAULT '[]'::jsonb,
    task_id               text,
    instance_id           bigint,
    baseline_instance_ids bigint[] NOT NULL DEFAULT '{}',
    progress              numeric(6, 4) CHECK (progress IS NULL OR (progress >= 0 AND progress <= 1)),
    FOREIGN KEY (project_id, site_code) REFERENCES ops.project_site (project_id, site_code)
);

COMMENT ON TABLE ops.refresh_request IS
 'Accepted refresh requests per project+site+module; the only run status source of the operations dashboard.';
COMMENT ON COLUMN ops.refresh_request.resolved_window_from IS
 'First source period actually resolved by the collector; NULL until source weeks were resolved, never derived from cron time.';
COMMENT ON COLUMN ops.refresh_request.missing_weeks IS
 'Source periods that were requested but not returned by the provider, as [{"periodFrom","periodTo"}]; an empty array states none were missing.';

CREATE UNIQUE INDEX ux_ops_refresh_request_open
    ON ops.refresh_request (project_id, site_code, module_key) WHERE state IN ('pending', 'processing');
CREATE INDEX ix_ops_refresh_request_scope
    ON ops.refresh_request (project_id, site_code, requested_at DESC);

-- Append-only consumption ledger: one row per provider attempt that this feature performed. Native units stay
-- distinct per provider and are never converted into each other. business_date is the Asia/Shanghai date at the
-- moment of the attempt, so history survives every midnight rollover.
CREATE TABLE ops.usage_ledger (
    ledger_id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id        text NOT NULL REFERENCES ops.refresh_request (request_id),
    project_id        text NOT NULL,
    site_code         text NOT NULL,
    provider_id       text NOT NULL,
    interface_id      text NOT NULL,
    attempt_no        integer NOT NULL CHECK (attempt_no >= 1),
    business_date     date NOT NULL,
    sent_at           timestamptz NOT NULL,
    outcome           text NOT NULL CHECK (outcome IN ('succeeded', 'empty', 'failed', 'notSent')),
    error_code        text,
    unit              text NOT NULL CHECK (unit IN ('credits', 'request', 'callConsumption')),
    quantity          numeric(18, 4),
    charge_state      text NOT NULL CHECK (charge_state IN ('estimated', 'confirmed', 'unknown', 'notCharged')),
    credential_key_id text,
    notes             text[] NOT NULL DEFAULT '{}'
);

COMMENT ON TABLE ops.usage_ledger IS
 'Append-only provider attempt ledger; no code path updates or deletes a row. quantity NULL means the charge is unknown, 0 with notCharged means provably unsent.';
COMMENT ON COLUMN ops.usage_ledger.unit IS
 'Native unit of the provider: credits (xydc), request (sellersprite), callConsumption (sorftime-legacy). Never relabelled.';

CREATE INDEX ix_ops_usage_ledger_business_date ON ops.usage_ledger (project_id, site_code, business_date);
CREATE INDEX ix_ops_usage_ledger_request ON ops.usage_ledger (request_id);

-- Complete provider business response, written before any transformation. transport_meta carries endpoint
-- identity, tool name and duration only: no Authorization header, secret-key header, token or credential-bearing
-- query string may be stored, logged or returned.
CREATE TABLE raw.market_traffic_response (
    response_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id         text NOT NULL,
    attempt_no         integer NOT NULL CHECK (attempt_no >= 1),
    provider_id        text NOT NULL,
    interface_id       text NOT NULL,
    project_id         text NOT NULL,
    site_code          text NOT NULL,
    requested_keywords text[] NOT NULL,
    requested_weeks    integer NOT NULL,
    http_status        integer,
    request_started_at timestamptz,
    received_at        timestamptz,
    payload            jsonb,
    transport_meta     jsonb NOT NULL DEFAULT '{}'::jsonb,
    error_code         text,
    CONSTRAINT market_traffic_response_payload_or_error CHECK (payload IS NOT NULL OR error_code IS NOT NULL)
);

COMMENT ON TABLE raw.market_traffic_response IS
 'One complete provider response per HTTP attempt, saved before transformation; payload NULL only together with error_code.';

-- Typed weekly rows. The grain includes the provider, the literal keyword and the exact source period, so no
-- cross-provider stitching and no local week re-labelling is possible. search_volume NULL is unknown; a real
-- zero stays 0. A non-numeric provider value stays NULL in this column and remains visible in raw.
CREATE TABLE core.market_traffic_week (
    project_id         text NOT NULL,
    site_code          text NOT NULL,
    provider_id        text NOT NULL,
    keyword_id         text,
    keyword_text       text NOT NULL,
    period_from        date NOT NULL,
    period_to          date NOT NULL,
    search_volume      numeric(20, 0),
    aba_rank           bigint,
    source_response_id bigint NOT NULL REFERENCES raw.market_traffic_response (response_id),
    collected_at       timestamptz NOT NULL,
    PRIMARY KEY (project_id, site_code, provider_id, keyword_text, period_from, period_to)
);

COMMENT ON TABLE core.market_traffic_week IS
 'ABA weekly search volume per project+site+provider+keyword+exact source period; period_from/period_to come from the provider report period.';
COMMENT ON COLUMN core.market_traffic_week.search_volume IS
 'Weekly ABA search volume; NULL is unknown (not zero), 0 is a real zero.';
COMMENT ON COLUMN core.market_traffic_week.aba_rank IS
 'ABA report rank when the provider returned one; secondary information, never the demand metric.';

-- Published availability per scope+provider. Written inside the same transaction as the rows it describes, so
-- an aborted collection never publishes metadata. Older weeks are never deleted when upstream stops returning them.
CREATE TABLE mart.market_traffic_publication (
    project_id         text NOT NULL,
    site_code          text NOT NULL,
    provider_id        text NOT NULL,
    latest_period_from date,
    latest_period_to   date,
    week_count         integer NOT NULL CHECK (week_count >= 0),
    updated_at         timestamptz NOT NULL,
    PRIMARY KEY (project_id, site_code, provider_id)
);

COMMENT ON TABLE mart.market_traffic_publication IS
 'Latest available source week per scope+provider and the number of stored weeks; honest latest-availability reporting.';

-- The API reads only this view (through yfn_reader) and never projects raw payloads at query time.
CREATE VIEW mart.market_traffic_week AS
SELECT w.project_id,
       w.site_code,
       w.provider_id,
       w.keyword_id,
       w.keyword_text,
       w.period_from,
       w.period_to,
       w.search_volume,
       w.aba_rank,
       w.source_response_id,
       w.collected_at
FROM core.market_traffic_week w
JOIN mart.market_traffic_publication p
  ON p.project_id = w.project_id
 AND p.site_code = w.site_code
 AND p.provider_id = w.provider_id;

COMMENT ON VIEW mart.market_traffic_week IS
 'Read view of the published weekly market traffic rows; the API never derives these values from raw at query time.';

-- Collector: reads the scope configuration (including the secret it needs for the provider transport), reads
-- the request it was dispatched for, writes the raw response, the typed weeks, the publication pointer and the
-- append-only ledger, and finalizes the request state it owns.
GRANT USAGE ON SCHEMA ops TO yfn_collector;
GRANT SELECT ON ops.project, ops.project_site, ops.traffic_keyword, ops.provider_credential, ops.refresh_request
    TO yfn_collector;
GRANT INSERT ON ops.refresh_request TO yfn_collector;
GRANT UPDATE (state, started_at, finished_at, resolved_window_from, resolved_window_to, error_code,
              error_message, notes, missing_weeks, progress)
    ON ops.refresh_request TO yfn_collector;
GRANT INSERT ON ops.usage_ledger TO yfn_collector;
GRANT USAGE ON SEQUENCE ops.usage_ledger_ledger_id_seq TO yfn_collector;

GRANT INSERT ON raw.market_traffic_response TO yfn_collector;
GRANT USAGE ON SEQUENCE raw.market_traffic_response_response_id_seq TO yfn_collector;

GRANT SELECT, INSERT, UPDATE ON core.market_traffic_week TO yfn_collector;
GRANT SELECT, INSERT, UPDATE ON mart.market_traffic_publication TO yfn_collector;

-- Application configuration role: manages projects, sites, keywords, keys and requests. The secret column is not
-- part of its SELECT privilege (write-only), and it has no access to raw or core.
GRANT USAGE ON SCHEMA ops TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.project TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.project_site TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.traffic_keyword TO yfn_ops_app;
GRANT SELECT (key_id, project_id, site_code, provider_id, masked_hint, priority, state, created_at, updated_at,
              last_invalid_at)
    ON ops.provider_credential TO yfn_ops_app;
GRANT INSERT, UPDATE, DELETE ON ops.provider_credential TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.refresh_request TO yfn_ops_app;
GRANT SELECT ON ops.usage_ledger TO yfn_ops_app;

-- The deployment revokes CONNECT from PUBLIC on yfn_data (only yfn_admin, yfn_collector and yfn_reader hold it), so the
-- configuration role needs it explicitly; without it every operations endpoint would fail while its own grants are
-- correct. This is the only database-level privilege the role receives.
GRANT CONNECT ON DATABASE yfn_data TO yfn_ops_app;

-- Reader keeps SELECT only, exactly like every other mart object of this project.
GRANT SELECT ON mart.market_traffic_week, mart.market_traffic_publication TO yfn_reader;

COMMIT;
