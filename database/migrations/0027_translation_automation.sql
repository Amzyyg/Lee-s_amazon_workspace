-- Translation automation: nonsecret desired/applied revision gate, worker run ledger and bounded attempt cooldown.
--
-- This migration only adds auxiliary application state in the `ops` schema. It does not touch raw/core/mart data, does
-- not write any business metric, does not change core.schema_version, and does not modify any earlier migration. The
-- web-managed translation settings stay in the project-private JSON file; this database row holds ONLY the nonsecret
-- revision/readiness that both the API and the Qinglong worker compare before a provider request.
--
-- Readiness rule (enforced by the API and re-checked by the worker BEFORE every provider request):
--   enabled AND sync_state='synced' AND desired_revision IS NOT NULL AND applied_revision=desired_revision
-- A revision is bumped to `pending` before the local settings file is changed, so a crashed or failed synchronization
-- leaves the worker paused on a stale revision instead of using an older, possibly deleted credential.
--
-- Access:
--   yfn_ops_app  (API settings sync)   SELECT, UPDATE on ops.translation_automation
--                                      SELECT on ops.translation_automation_run and ops.translation_automation_attempt
--   yfn_collector (Qinglong worker)    SELECT on ops.translation_automation
--                                      SELECT, INSERT on ops.search_term_translation (cache insert only; existing row wins)
--                                      SELECT, INSERT, UPDATE on ops.translation_automation_attempt
--                                      SELECT, INSERT, UPDATE on ops.translation_automation_run
--   yfn_reader                         nothing (no new read, no write)
-- No role receives UPDATE or DELETE on the cache: a stored translation is never rewritten.
-- Apply once with yfn_admin during the coordinated activation step; it is not executed by the API or by a collection.

BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('ops.translation_automation') IS NOT NULL THEN
        RAISE EXCEPTION '0027 was already applied';
    END IF;
END $$;

CREATE SEQUENCE ops.translation_automation_revision_seq AS bigint START WITH 1 INCREMENT BY 1;

CREATE TABLE ops.translation_automation (
    singleton         boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    enabled           boolean NOT NULL DEFAULT false,
    desired_revision  text CHECK (desired_revision IS NULL OR desired_revision ~ '^rev_[0-9]{1,12}$'),
    applied_revision  text CHECK (applied_revision IS NULL OR applied_revision ~ '^rev_[0-9]{1,12}$'),
    sync_state        text NOT NULL DEFAULT 'notConfigured'
                      CHECK (sync_state IN ('notConfigured', 'pending', 'synced', 'failed')),
    key_count         integer,
    last_synced_at    timestamptz,
    error_code        text,
    updated_at        timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ops.translation_automation IS
 'Singleton gate for the search-term translation automation: nonsecret desired/applied configuration revision and readiness. The API bumps desired_revision BEFORE changing the private settings file and marks synced only after the Qinglong helper acknowledged the exact revision; the worker re-checks this row before every provider request.';

-- One row per worker pass. Written by the Qinglong worker only; read by GET /api/translations/automation.
CREATE TABLE ops.translation_automation_run (
    run_id       text PRIMARY KEY,
    started_at   timestamptz NOT NULL,
    finished_at  timestamptz,
    status       text NOT NULL CHECK (status IN ('running', 'completed', 'partial', 'failed')),
    translated   integer NOT NULL DEFAULT 0 CHECK (translated >= 0),
    failed       integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
    channels     jsonb NOT NULL DEFAULT '[]'::jsonb,
    updated_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ops.translation_automation_run IS
 'Bounded run ledger of the translation worker: one row per pass with per-channel counts only. Contains no source text, no provider response and no credential.';

-- Durable bounded attempt/cooldown per term, so the same failing term is not charged again every 10 minutes.
CREATE TABLE ops.translation_automation_attempt (
    source_text text PRIMARY KEY CHECK (length(source_text) BETWEEN 1 AND 500),
    attempts    integer NOT NULL DEFAULT 1 CHECK (attempts >= 1),
    failed_at   timestamptz NOT NULL DEFAULT now(),
    error_code  text
);
COMMENT ON TABLE ops.translation_automation_attempt IS
 'Bounded retry record of a source text that a provider attempt did not translate. The worker delays the next attempt by attempts*1h (capped at 24h); the API reports these rows as the failed subset of uncached terms.';

INSERT INTO ops.translation_automation (singleton) VALUES (true);

GRANT SELECT, UPDATE ON ops.translation_automation TO yfn_ops_app;
GRANT SELECT ON ops.translation_automation_run TO yfn_ops_app;
GRANT SELECT ON ops.translation_automation_attempt TO yfn_ops_app;
GRANT USAGE ON SEQUENCE ops.translation_automation_revision_seq TO yfn_ops_app;

GRANT SELECT ON ops.translation_automation TO yfn_collector;
GRANT SELECT, INSERT ON ops.search_term_translation TO yfn_collector;
GRANT SELECT, INSERT, UPDATE ON ops.translation_automation_attempt TO yfn_collector;
GRANT SELECT, INSERT, UPDATE ON ops.translation_automation_run TO yfn_collector;

COMMIT;
