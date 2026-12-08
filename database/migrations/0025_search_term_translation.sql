-- Search-term translation cache (app auxiliary data, not operational raw/core business data).
--
-- One row per (exactly trimmed source text, target language). The primary key IS the cache identity: no case folding,
-- no stemming, no punctuation or word-order normalization, so both search-term pages share one value for one written
-- text. zh-CN is the only target the frozen API contract exposes today, but the key keeps room for more languages.
--
-- Access: the API reads and inserts through the dedicated configuration/ledger role yfn_ops_app. The workbench reader
-- role yfn_reader gains nothing (no reader write, no new read of this auxiliary cache). There is no secret column and no
-- secret is ever stored here. core.schema_version is not touched, and no existing migration, table or grant is changed.
-- Apply once with yfn_admin during the coordinated activation step; it is not executed by the API or by a collection.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('ops.search_term_translation') IS NOT NULL THEN
        RAISE EXCEPTION '0025 was already applied';
    END IF;
END $$;

CREATE TABLE ops.search_term_translation (
    source_text     text NOT NULL CHECK (length(source_text) BETWEEN 1 AND 500),
    target_language text NOT NULL CHECK (length(target_language) BETWEEN 2 AND 35),
    translation     text NOT NULL CHECK (length(translation) BETWEEN 1 AND 2000),
    model           text,
    channel         text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (source_text, target_language)
);
COMMENT ON TABLE ops.search_term_translation IS
 'AI translation cache for search terms: exact trimmed source text + target language -> target-language text. Auxiliary application data, global across both search-term pages, never an operational raw/core rewrite.';
COMMENT ON COLUMN ops.search_term_translation.model IS
 'Model id that produced the stored value (provenance only, not a credential and never an API key).';
COMMENT ON COLUMN ops.search_term_translation.channel IS
 'Configured channel label that produced the stored value (provenance only, not a credential).';

-- The API only looks rows up and inserts new ones: an existing row always wins, so the cache is never rewritten.
GRANT SELECT, INSERT ON ops.search_term_translation TO yfn_ops_app;

COMMIT;
