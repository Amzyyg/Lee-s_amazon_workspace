-- Operations dashboard correction: MCP service credentials become GLOBAL.
--
-- Before: ops.provider_credential held an ordered ring per (project, site, provider).
-- After:  ops.service_credential holds ONE ordered ring per provider, shared by every project, site and module.
--
-- This migration only adds objects and moves values inside the database. It never returns, prints or copies a secret out
-- of PostgreSQL, and it is idempotent by refusing to run twice. Nothing here is executed by the API or by a collection
-- pass: apply it once with yfn_admin during the coordinated activation step.
--
-- Guarantees required by the user correction
--   * existing keys are preserved without re-entry and without disclosure;
--   * exact duplicate secret values of the same provider are collapsed into one global credential, and every collapsed
--     row keeps its identity through ops.service_credential_legacy_link (so old usage ledger references stay resolvable);
--   * distinct keys keep a stable deterministic global order (priority, created_at, key_id);
--   * a previously disabled or invalid key is never re-enabled or dropped: its state is carried over unchanged;
--   * a duplicate whose per-scope rows disagree on state is NOT guessed: the migration aborts with a fixed message and no
--     change, and the operator is asked once with redacted counts;
--   * ops.provider_credential is left untouched as history and becomes read-only for the API role, so no endpoint can
--     silently create a per-scope ring again;
--   * core.schema_version is not touched, and yfn_reader gains nothing.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('ops.provider_credential') IS NULL THEN
        RAISE EXCEPTION 'Expected 0016 (ops.provider_credential) to be applied before 0017';
    END IF;
    IF to_regclass('ops.service_credential') IS NOT NULL THEN
        RAISE EXCEPTION '0017 was already applied';
    END IF;
END $$;

CREATE TABLE ops.service_credential (
    credential_id   text PRIMARY KEY,
    provider_id     text NOT NULL CHECK (provider_id IN ('xydc', 'sellersprite', 'sorftime-legacy')),
    secret          text NOT NULL CHECK (length(secret) >= 8),
    masked_hint     text NOT NULL,
    priority        integer NOT NULL CHECK (priority >= 1),
    state           text NOT NULL CHECK (state IN ('active', 'invalid', 'disabled')),
    created_at      timestamptz NOT NULL,
    updated_at      timestamptz NOT NULL,
    last_invalid_at timestamptz,
    legacy_key_id   text
);

COMMENT ON TABLE ops.service_credential IS
 'Global MCP service credential: one ordered ring per provider, shared by every project, site and module.';
COMMENT ON COLUMN ops.service_credential.secret IS
 'Write-only for the API role (no column SELECT). Read only by yfn_collector for the provider transport.';
COMMENT ON COLUMN ops.service_credential.priority IS
 'Position inside that provider ring; unique per provider among rows whose state is not disabled.';
COMMENT ON COLUMN ops.service_credential.legacy_key_id IS
 'The per-scope key row this credential was first created from in 0017, when there was one.';

CREATE UNIQUE INDEX ux_ops_service_credential_priority
    ON ops.service_credential (provider_id, priority) WHERE state <> 'disabled';
CREATE INDEX ix_ops_service_credential_ring
    ON ops.service_credential (provider_id, state, priority);

-- Identity and history mapping: one row per former per-scope key. A collapsed duplicate is still listed here, so the
-- value is deduplicated but its prior identity, scope and any ops.usage_ledger.credential_key_id stay interpretable.
CREATE TABLE ops.service_credential_legacy_link (
    legacy_key_id text PRIMARY KEY,
    credential_id text NOT NULL REFERENCES ops.service_credential (credential_id),
    project_id    text NOT NULL,
    site_code     text NOT NULL,
    mapped_at     timestamptz NOT NULL
);

COMMENT ON TABLE ops.service_credential_legacy_link IS
 'Maps every former per-scope key (including collapsed duplicates) to the global credential that now represents it.';

-- A duplicate whose rows disagree on state cannot be resolved without guessing.
DO $$
DECLARE
    conflicting integer;
BEGIN
    SELECT count(*) INTO conflicting
      FROM (SELECT provider_id, secret
              FROM ops.provider_credential
             GROUP BY provider_id, secret
            HAVING count(DISTINCT state) > 1) conflict;
    IF conflicting > 0 THEN
        RAISE EXCEPTION
            '0017 not applied: % provider secret value(s) exist in more than one state (active/invalid/disabled) across scopes. Resolve those rows, then apply again. No change was made.',
            conflicting;
    END IF;
END $$;

-- Backfill: the first row of each (provider, secret) in deterministic per-scope order becomes the global credential.
WITH kept AS (
    SELECT provider_id,
           secret,
           (array_agg(key_id          ORDER BY priority, created_at, key_id))[1] AS key_id,
           (array_agg(masked_hint     ORDER BY priority, created_at, key_id))[1] AS masked_hint,
           (array_agg(state           ORDER BY priority, created_at, key_id))[1] AS state,
           (array_agg(created_at      ORDER BY priority, created_at, key_id))[1] AS created_at,
           (array_agg(updated_at      ORDER BY priority, created_at, key_id))[1] AS updated_at,
           (array_agg(last_invalid_at ORDER BY priority, created_at, key_id))[1] AS last_invalid_at,
           min(priority)   AS first_priority,
           min(created_at) AS first_created,
           min(key_id)     AS first_key_id
      FROM ops.provider_credential
     GROUP BY provider_id, secret
), numbered AS (
    SELECT kept.*,
           row_number() OVER (PARTITION BY provider_id
                              ORDER BY first_priority, first_created, first_key_id) AS new_priority
      FROM kept
)
INSERT INTO ops.service_credential (credential_id, provider_id, secret, masked_hint, priority, state, created_at,
                                    updated_at, last_invalid_at, legacy_key_id)
SELECT 'sc_' || replace(gen_random_uuid()::text, '-', ''),
       provider_id, secret, masked_hint, new_priority::integer, state, created_at, updated_at, last_invalid_at, key_id
  FROM numbered;

INSERT INTO ops.service_credential_legacy_link (legacy_key_id, credential_id, project_id, site_code, mapped_at)
SELECT legacy.key_id, credential.credential_id, legacy.project_id, legacy.site_code, now()
  FROM ops.provider_credential legacy
  JOIN ops.service_credential credential
    ON credential.provider_id = legacy.provider_id
   AND credential.secret = legacy.secret;

-- The per-scope table becomes history: the API keeps read access for auditing but can no longer write a scope ring.
REVOKE INSERT, UPDATE, DELETE ON ops.provider_credential FROM yfn_ops_app;

GRANT SELECT (credential_id, provider_id, masked_hint, priority, state, created_at, updated_at, last_invalid_at,
              legacy_key_id)
    ON ops.service_credential TO yfn_ops_app;
GRANT INSERT, UPDATE ON ops.service_credential TO yfn_ops_app;
GRANT SELECT ON ops.service_credential_legacy_link TO yfn_ops_app;

GRANT SELECT ON ops.service_credential TO yfn_collector;
GRANT UPDATE (state, last_invalid_at, updated_at) ON ops.service_credential TO yfn_collector;
GRANT SELECT ON ops.service_credential_legacy_link TO yfn_collector;

COMMIT;
