-- Credential deletion clears the secret while preserving identity for historical usage.
BEGIN;
SET LOCAL lock_timeout = '10s';
ALTER TABLE ops.service_credential
    ADD COLUMN removed_at timestamptz,
    ALTER COLUMN secret DROP NOT NULL,
    ADD CONSTRAINT ck_service_credential_removal CHECK (
        (removed_at IS NULL AND secret IS NOT NULL) OR
        (removed_at IS NOT NULL AND secret IS NULL AND state = 'disabled')
    );
GRANT SELECT (removed_at) ON ops.service_credential TO yfn_ops_app;
COMMIT;
