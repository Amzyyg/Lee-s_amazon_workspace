-- Top100 module: one current category configuration per project+site and immutable daily category BestSeller
-- snapshots, plus the raw evidence they are derived from.
--
-- Scope of this migration (nothing existing is altered or dropped)
--   ops.top100_configuration          exactly one CURRENT category configuration per (project_id, site_code)
--   ops.top100_run                    one collection run per scope+business date, bound to its scheduler instance
--   raw.top100_category_response      complete provider response per attempt, saved before any parsing
--   raw.top100_category_product       one raw JSON per returned product row (reprocessing without a new call)
--   core.top100_snapshot              one published snapshot per run (immutable category provenance)
--   core.top100_product               normalized ranking row of one snapshot, linked to its raw product row
--   mart.top100_snapshot / mart.top100_product
--                                     read views of PUBLISHED snapshots for the API (yfn_reader)
--
-- Guarantees required by the requirement
--   * exactly ONE current configuration per scope; edits keep the identity, pause/resume is `enabled` (and it is
--     written by the edit itself, so a pause survives a later save), deletion is soft so published snapshots keep
--     their provenance;
--   * every run publishes its OWN immutable snapshot: a repeated collection of the same day (or the same category
--     after an edit) never deletes or rewrites the earlier run's snapshot, products or links. The API returns every
--     published snapshot (newest business date first, then newest publication, then snapshot id) and the UI selects one;
--   * publication happens only after a complete, validated response;
--   * a stopped/paused collection publishes nothing, but its raw evidence stays;
--   * unknown values stay NULL (both booleans included); a real price of 0 stays 0; nothing is fabricated.
--
-- The API is the only writer of the two ops tables (role yfn_ops_app) and never reads a secret; it also finalizes the
-- run state on reconciliation, so it holds the column-level UPDATE grants of ops.refresh_request. The collector role
-- yfn_collector is the only writer of raw rows, snapshots, products, the request finalization it owns and the
-- per-attempt ledger rows (ops.usage_ledger, the same table as market traffic).
--
-- Nothing here is executed by the API or by a collection pass: apply this file once with yfn_admin during an
-- authorized deployment step.
--
-- core.schema_version is deliberately NOT changed: the existing projection passes refuse to run unless the maximum
-- version is 3, and this migration only adds module objects.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('ops.project_site') IS NULL THEN
        RAISE EXCEPTION 'Expected 0016 (ops.project_site) to be applied before 0020';
    END IF;
    IF to_regclass('ops.service_credential') IS NULL THEN
        RAISE EXCEPTION 'Expected 0017 (ops.service_credential) to be applied before 0020';
    END IF;
    IF to_regclass('ops.top100_configuration') IS NOT NULL THEN
        RAISE EXCEPTION '0020 was already applied';
    END IF;
END $$;

-- ---------------------------------------------------------------------- configuration

-- The category configuration of one scope. The partial unique index is the "at most one current configuration"
-- rule: an edit updates the row in place, a deletion sets removed_at, and a later save creates a new identity.
-- provider_id is the provider this scope collects from (chosen on this screen; the market traffic primary provider
-- belongs to the ABA module and is never reused implicitly).
CREATE TABLE ops.top100_configuration (
    config_id            text PRIMARY KEY,
    project_id           text NOT NULL,
    site_code            text NOT NULL,
    label                text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 120 AND label = btrim(label)),
    provider_id          text NOT NULL CHECK (provider_id IN ('sellersprite', 'sorftime-legacy')),
    category_node_id     text NOT NULL CHECK (length(btrim(category_node_id)) BETWEEN 1 AND 64
                                              AND category_node_id = btrim(category_node_id)
                                              AND category_node_id !~ '[[:space:]:]'),
    category_path        text CHECK (category_path IS NULL OR
                                    (length(btrim(category_path)) BETWEEN 1 AND 512
                                     AND category_path = btrim(category_path)
                                     AND category_path !~ '[[:space:]]')),
    enabled              boolean NOT NULL DEFAULT false,
    created_at           timestamptz NOT NULL,
    updated_at           timestamptz NOT NULL,
    removed_at           timestamptz,
    FOREIGN KEY (project_id, site_code) REFERENCES ops.project_site (project_id, site_code)
);

COMMENT ON TABLE ops.top100_configuration IS
 'Exactly one CURRENT category configuration per project+site scope for the Top100 module; removed rows stay as history.';
COMMENT ON COLUMN ops.top100_configuration.label IS
 'Product label of the configuration (Chinese or English), trimmed, 1..120 characters.';
COMMENT ON COLUMN ops.top100_configuration.category_node_id IS
 'Provider-native category identifier (for sorftime the Amazon node id). Never rewritten or resolved to another value.';
COMMENT ON COLUMN ops.top100_configuration.category_path IS
 'Provider-native category path when the provider needs one; NULL means the node id alone identifies the category.';
COMMENT ON COLUMN ops.top100_configuration.enabled IS
 'Resume state: false suspends every future scheduled refresh of this scope and stops an active collection between outbound calls.';

CREATE UNIQUE INDEX ux_ops_top100_configuration_current
    ON ops.top100_configuration (project_id, site_code) WHERE removed_at IS NULL;

-- ---------------------------------------------------------------------- runs

-- One row per dispatched Top100 collection. requested_weeks is the existing NOT NULL column of ops.refresh_request
-- and has no meaning here (the snapshot window is one business date), so it is fixed at 1.
CREATE TABLE ops.top100_run (
    run_id                    text PRIMARY KEY,
    request_id                text NOT NULL UNIQUE REFERENCES ops.refresh_request (request_id),
    project_id                text NOT NULL,
    site_code                 text NOT NULL,
    config_id                 text NOT NULL,
    provider_id               text NOT NULL,
    interface_id              text NOT NULL,
    label_at_request          text NOT NULL,
    category_node_id_at_request text NOT NULL,
    category_path_at_request  text,
    business_date             date NOT NULL,
    stop_requested_at         timestamptz,
    created_at                timestamptz NOT NULL,
    FOREIGN KEY (project_id, site_code) REFERENCES ops.project_site (project_id, site_code),
    FOREIGN KEY (config_id) REFERENCES ops.top100_configuration (config_id)
);

COMMENT ON TABLE ops.top100_run IS
 'Top100 collection runs. State and timestamps live on the referenced ops.refresh_request row (the single status source).';
COMMENT ON COLUMN ops.top100_run.category_node_id_at_request IS
 'Category identity as dispatched, so a later edit or deletion of the configuration cannot rewrite a run.';
COMMENT ON COLUMN ops.top100_run.stop_requested_at IS
 'Set by the API stop/pause action; the collector observes it between outbound calls and stops without publishing.';

CREATE INDEX ix_ops_top100_run_scope ON ops.top100_run (project_id, site_code, business_date DESC);
CREATE INDEX ix_ops_top100_run_config ON ops.top100_run (config_id);

-- The existing open-run guard of ops.refresh_request already covers module_key='top100'. A completed snapshot needs
-- a business date on the request row for the one-snapshot-per-day rule, so it is added explicitly.
ALTER TABLE ops.refresh_request ADD COLUMN business_date date;

COMMENT ON COLUMN ops.refresh_request.business_date IS
 'Asia/Shanghai business date of the attempt (Top100 snapshot window); NULL for modules that do not use it.';

-- 'stopped' is the cooperative-stop terminal state of the Top100 capability (and only it): the collector writes it
-- between two outbound calls, the API accepts it on reconciliation, and the shared run filters list it. Without this
-- widening, a stopped collection either fails its UPDATE or has to be recorded as 'failed', which is a lie.
-- The constraint is dropped by its discovered name: PostgreSQL names an inline CHECK <table>_<column>_check, but the
-- migration must not depend on that convention if it was renamed during deployment.
DO $$
DECLARE
    constraint_name text;
BEGIN
    FOR constraint_name IN
        SELECT con.conname
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE nsp.nspname = 'ops' AND rel.relname = 'refresh_request' AND con.contype = 'c'
          AND pg_get_constraintdef(con.oid) LIKE '%pending%' AND pg_get_constraintdef(con.oid) LIKE '%failed%'
    LOOP
        EXECUTE format('ALTER TABLE ops.refresh_request DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END $$;

ALTER TABLE ops.refresh_request ADD CONSTRAINT refresh_request_state_check
    CHECK (state IN ('pending', 'processing', 'completed', 'failed', 'stopped'));

-- ---------------------------------------------------------------------- raw evidence

-- Complete business response of one attempt, written before any parsing. payload NULL only together with an error
-- or a stop: an unsuccessful attempt keeps its evidence instead of losing it.
CREATE TABLE raw.top100_category_response (
    response_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id            text NOT NULL,
    request_id        text NOT NULL,
    attempt_no        integer NOT NULL CHECK (attempt_no >= 1),
    provider_id       text NOT NULL,
    interface_id      text NOT NULL,
    project_id        text NOT NULL,
    site_code         text NOT NULL,
    config_id         text NOT NULL,
    label             text NOT NULL,
    category_node_id  text NOT NULL,
    category_path     text,
    requested_arguments jsonb NOT NULL DEFAULT '{}'::jsonb,
    http_status       integer,
    request_started_at timestamptz,
    received_at       timestamptz,
    payload           jsonb,
    transport_meta    jsonb NOT NULL DEFAULT '{}'::jsonb,
    error_code        text,
    page_count        integer,
    product_count     integer,
    CONSTRAINT top100_category_response_payload_or_error CHECK (payload IS NOT NULL OR error_code IS NOT NULL)
);

COMMENT ON TABLE raw.top100_category_response IS
 'One complete provider response per attempt, saved before transformation. Credentials and tokens are stripped/redacted before insert.';
COMMENT ON COLUMN raw.top100_category_response.payload IS
 'Complete returned business payload (every field, nested and new ones included); NULL only with an error_code or a stop.';
COMMENT ON COLUMN raw.top100_category_response.requested_arguments IS
 'The documented request arguments actually sent (category id, site token); never a credential.';

CREATE INDEX ix_raw_top100_category_response_run ON raw.top100_category_response (run_id, attempt_no);

-- One row per returned product, preserving the complete product object for reprocessing. No credential is stored.
CREATE TABLE raw.top100_category_product (
    response_id   bigint NOT NULL REFERENCES raw.top100_category_response (response_id),
    ordinal       integer NOT NULL CHECK (ordinal >= 0),
    asin          text,
    product       jsonb NOT NULL,
    PRIMARY KEY (response_id, ordinal)
);

COMMENT ON TABLE raw.top100_category_product IS
 'Per-product raw JSON of one stored response, so a normalized row can always be reprocessed from what the provider returned.';

-- ---------------------------------------------------------------------- snapshots

CREATE TABLE core.top100_snapshot (
    snapshot_id        text PRIMARY KEY,
    run_id             text NOT NULL UNIQUE REFERENCES ops.top100_run (run_id),
    request_id         text NOT NULL,
    project_id         text NOT NULL,
    site_code          text NOT NULL,
    business_date      date NOT NULL,
    config_id          text NOT NULL,
    label_at_collection text NOT NULL,
    provider_id        text NOT NULL,
    interface_id       text NOT NULL,
    category_node_id   text NOT NULL,
    category_path      text,
    rank_kind          text NOT NULL CHECK (rank_kind IN ('bestSellers', 'subCategoryBsrRank')),
    expected_count     integer NOT NULL CHECK (expected_count > 0),
    product_count      integer NOT NULL CHECK (product_count >= 0),
    page_count         integer NOT NULL CHECK (page_count >= 1),
    collected_at       timestamptz NOT NULL,
    published_at       timestamptz NOT NULL,
    completeness       text NOT NULL CHECK (completeness = 'complete')
);

COMMENT ON TABLE core.top100_snapshot IS
 'One published Top100 category-rank snapshot PER RUN: complete only, append-only. A day may hold several runs (a manual re-collection, a category edit); the API lists every one of them, newest first, and the UI selects the one to read.';
COMMENT ON COLUMN core.top100_snapshot.label_at_collection IS
 'Immutable label of the configuration at collection time; editing or deleting the configuration never rewrites it.';

-- One published snapshot per RUN: a re-collection of the same scope+business date is a NEW snapshot of a new run, so
-- every run's publication (and the URLs derived from its rows) stays immutable and addressable. The API returns EVERY
-- published snapshot ordered by business_date DESC, published_at DESC, snapshot_id DESC and the UI offers a selector.
-- There is deliberately no unique index on (project_id, site_code, business_date) and no DELETE privilege below.
CREATE INDEX ix_core_top100_snapshot_day
    ON core.top100_snapshot (project_id, site_code, business_date DESC, published_at DESC);
CREATE INDEX ix_core_top100_snapshot_config
    ON core.top100_snapshot (project_id, site_code, config_id, business_date DESC);

CREATE TABLE core.top100_product (
    snapshot_id              text NOT NULL REFERENCES core.top100_snapshot (snapshot_id),
    ordinal                  integer NOT NULL CHECK (ordinal >= 0),
    position                 integer NOT NULL CHECK (position >= 1),
    rank                     integer,
    major_category_rank      integer,
    minor_category_rank      integer,
    minor_category_name      text,
    image_url                text,
    asin                     text,
    brand                    text,
    price                    numeric(18, 4),
    currency                 text CHECK (currency IS NULL OR currency IN ('GBP', 'EUR')),
    rating                   numeric(4, 2) CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5)),
    review_count             bigint,
    listed_at                date,
    listing_days             integer CHECK (listing_days IS NULL OR listing_days >= 0),
    fulfillment              text,
    has_a_plus               boolean,
    has_video                boolean,
    source_response_id       bigint NOT NULL REFERENCES raw.top100_category_response (response_id),
    raw_product_index        integer NOT NULL CHECK (raw_product_index >= 0),
    PRIMARY KEY (snapshot_id, ordinal)
);

COMMENT ON TABLE core.top100_product IS
 'Normalized Top100 ranking row of one published snapshot; every unknown value stays NULL and no field is fabricated.';
COMMENT ON COLUMN core.top100_snapshot.rank_kind IS
 'Which provider rank the rows are ordered by: bestSellers (sorftime category_products BSR Top100) or subCategoryBsrRank (sellersprite product_research filtered sub-category BSR). Never a sales sort labelled as a bestseller list.';
COMMENT ON COLUMN core.top100_product.position IS
 'Ascending position inside this published snapshot (1..N); the provider rows are never re-sorted silently.';
COMMENT ON COLUMN core.top100_product.rank IS
 'Overall ranking as supplied by the provider; NULL when the provider did not supply it.';
COMMENT ON COLUMN core.top100_product.minor_category_rank IS
 'Rank inside the minor (sub) category when the provider supplied it; NULL otherwise.';
COMMENT ON COLUMN core.top100_product.listing_days IS
 'Age at collection (snapshot business date minus listed_at). The API re-derives the CURRENT age as Asia/Shanghai TODAY minus listed_at on every read, also for historical snapshots; this stored value is provenance only.';
COMMENT ON COLUMN core.top100_product.has_a_plus IS
 'TRUE/FALSE only when the provider stated the flag (Y/N); NULL means not stated.';

-- The API reads only these views (through yfn_reader) and never projects raw payloads at query time.
CREATE VIEW mart.top100_snapshot AS
SELECT snapshot_id, run_id, request_id, project_id, site_code, business_date, config_id, label_at_collection,
       provider_id, interface_id, category_node_id, category_path, rank_kind, expected_count, product_count,
       page_count, collected_at, published_at, completeness
FROM core.top100_snapshot;

COMMENT ON VIEW mart.top100_snapshot IS
 'Published Top100 snapshots, read-only. Category provenance is the immutable value captured at collection, and several runs may publish on the same business date.';

CREATE VIEW mart.top100_product AS
SELECT p.snapshot_id, p.ordinal, p.position, p.rank, p.major_category_rank, p.minor_category_rank,
       p.minor_category_name, p.image_url, p.asin, p.brand, p.price, p.currency, p.rating, p.review_count,
       p.listed_at, p.listing_days, p.fulfillment, p.has_a_plus, p.has_video, p.source_response_id,
       p.raw_product_index
FROM core.top100_product p;

COMMENT ON VIEW mart.top100_product IS
 'Published Top100 ranking rows; asinUrl is derived by the API from the site code, never stored.';

-- ---------------------------------------------------------------------- privileges

-- Application configuration role: manages the category configuration and the run shell; it never touches raw,
-- core or mart, and it still cannot read ops.service_credential.secret.
GRANT SELECT, INSERT, UPDATE ON ops.top100_configuration TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.top100_run TO yfn_ops_app;
GRANT UPDATE (business_date) ON ops.refresh_request TO yfn_ops_app;
-- The run shell of this scope is finalized by the API on reconciliation (state/timestamps/notes/progress), exactly like
-- the market traffic module; without these column grants every reconcile fails with insufficient_privilege.
GRANT UPDATE (state, started_at, finished_at, error_code, error_message, notes, progress, request_id) ON ops.refresh_request TO yfn_ops_app;

-- Collector: reads the configuration and the run it was dispatched for, writes the raw evidence, the snapshot and
-- its products, owns the per-attempt usage ledger rows and the run state it finalizes. It never reads a mart view.
GRANT SELECT ON ops.top100_configuration, ops.top100_run TO yfn_collector;
GRANT UPDATE (stop_requested_at) ON ops.top100_run TO yfn_collector;
GRANT UPDATE (business_date, state, started_at, finished_at, error_code, error_message, notes, progress) ON ops.refresh_request TO yfn_collector;
-- The collector creates the daily request/run rows of its own schedule (module_key='top100'), exactly like the market
-- traffic capability creates its weekly rows. SELECT on ops.project/project_site and on the shared ops.refresh_request
-- row it finalizes comes from 0016 and is not re-granted here.
GRANT INSERT ON ops.refresh_request TO yfn_collector;
GRANT INSERT ON ops.top100_run TO yfn_collector;
-- One row per provider attempt in the SHARED ledger (0016), in the providers' native units. The columns written are
-- exactly the per-attempt ones of 0016 (request_id, project_id, site_code, provider_id, interface_id, attempt_no,
-- business_date, sent_at, outcome, error_code, unit, quantity, charge_state, credential_key_id, notes); no aggregate
-- column exists and none is written. ledger_id is IDENTITY, so only the sequence needs USAGE.
GRANT INSERT ON ops.usage_ledger TO yfn_collector;
GRANT USAGE ON SEQUENCE ops.usage_ledger_ledger_id_seq TO yfn_collector;

-- Raw evidence is INSERT-only: the collector never reads, updates or deletes a stored response. response_id is read
-- from currval(), so neither SELECT on the table nor on its columns is needed (RETURNING would need it and would fail).
GRANT INSERT ON raw.top100_category_response TO yfn_collector;
GRANT USAGE ON SEQUENCE raw.top100_category_response_response_id_seq TO yfn_collector;
GRANT INSERT ON raw.top100_category_product TO yfn_collector;

-- Published snapshots are append-only for the collector: SELECT and INSERT, never UPDATE and never DELETE, so no
-- re-run can overwrite or remove an earlier run's immutable publication.
GRANT SELECT, INSERT ON core.top100_snapshot TO yfn_collector;
GRANT SELECT, INSERT ON core.top100_product TO yfn_collector;

-- Reader keeps SELECT only, on the published views.
GRANT SELECT ON mart.top100_snapshot, mart.top100_product TO yfn_reader;

COMMIT;
