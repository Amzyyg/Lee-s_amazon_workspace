-- Migration 0018: make the duplicate-key rule enforceable without reading the secret.
--
-- Defect this repairs (0017 is already applied and is not edited): POST /api/shared-services/credentials used to decide
-- duplicates with `SELECT 1 FROM ops.service_credential WHERE provider_id = @provider AND secret = @secret`. The API role
-- `yfn_ops_app` deliberately has no SELECT privilege on the `secret` column, and PostgreSQL also requires SELECT on the
-- columns named in a WHERE clause, so every save failed with "permission denied for table service_credential" — before the
-- ring could even be empty.
--
-- Fix: the uniqueness rule moves into the database as a named constraint, and the API relies on the atomic insert to
-- reject duplicates. Nothing is granted to the API role, no fingerprint column is invented, and the collector role is not
-- reused. `secret` stays write-only: an INSERT does not need SELECT on the constrained columns.
--
-- Rules preserved exactly:
--   * identical `(provider_id, secret)` is refused in EVERY state (active, invalid, disabled), so a disabled or invalid
--     value can never be resurrected by re-adding it;
--   * the same value under a different provider is independent;
--   * `priority` keeps its own separate constraint (ux_ops_service_credential_priority, created by 0017), so the API can
--     keep answering `priorityConflict` distinctly from `duplicateSecret`.
--
-- Safety: the constraint can only be created when no duplicate group exists. Migration 0017 already collapsed
-- same-provider duplicate values on backfill, so the expected group count is 0. If a duplicate group nevertheless exists,
-- this migration aborts with a fixed message and changes nothing; it never deletes a row and never prints a value, only
-- counts.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
DECLARE
    duplicate_groups integer;
    duplicate_rows integer;
BEGIN
    IF to_regclass('ops.service_credential') IS NULL THEN
        RAISE EXCEPTION 'ops.service_credential is missing: apply 0017 before 0018';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ux_service_credential_provider_secret'
          AND conrelid = 'ops.service_credential'::regclass
    ) THEN
        RAISE NOTICE '0018 already applied: ux_service_credential_provider_secret exists';
        RETURN;
    END IF;

    SELECT count(*), coalesce(sum(n), 0)
      INTO duplicate_groups, duplicate_rows
      FROM (
          SELECT provider_id, count(*) AS n
            FROM ops.service_credential
           GROUP BY provider_id, secret
          HAVING count(*) > 1
      ) AS duplicates;

    IF duplicate_groups > 0 THEN
        RAISE EXCEPTION
            'Refusing to apply 0018: % provider/secret group(s) hold % duplicate row(s). Resolve them explicitly; nothing was changed.',
            duplicate_groups, duplicate_rows;
    END IF;
END $$;

-- Named so the API can map this conflict to `duplicateSecret` and the priority conflict to `priorityConflict` without
-- ever reading a secret to tell them apart.
ALTER TABLE ops.service_credential
    ADD CONSTRAINT ux_service_credential_provider_secret UNIQUE (provider_id, secret);

COMMENT ON CONSTRAINT ux_service_credential_provider_secret ON ops.service_credential IS
 'One value per provider, in every state: the atomic insert is how the API refuses duplicates, because its role cannot read the secret column.';

COMMIT;
