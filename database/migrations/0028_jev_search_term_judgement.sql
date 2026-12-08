-- JEV search-term judgement result cache (app auxiliary AI evidence, not operational raw/core business data).
--
-- One APPEND-ONLY row per validated decision: (kind, fingerprint) identifies the exact evidence, and the newest row for
-- a fingerprint within the freshness window is reused. Nothing here rewrites core/mart/raw tables: this is only the
-- auxiliary record of what a configured JEV model answered for already published search-term evidence.
--
-- fingerprint = SHA-256 of the canonical decision input: kind, exact original spelling, source scope (source account,
-- market, ad type, campaign, applied drill), ASIN, title evidence, the four window dates with native-currency metrics
-- and coverage, mixed-ASIN attribution counts, requested model/provider/endpoint and the prompt version. It contains no
-- secret, no credential file snapshot and no Key hint; no such value is ever stored in this table.
--
-- Access: the API reads and inserts only, through the dedicated configuration/ledger role yfn_ops_app. The workbench
-- reader role yfn_reader gains nothing (no reader write, no new read of this auxiliary cache). core.schema_version is
-- not touched. Apply once with yfn_admin during a coordinated activation step; it is NOT executed by the API, by a
-- collection or by this repository's build, and the endpoint answers 503 while the table is absent.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('ops.jev_search_term_judgement') IS NOT NULL THEN
        RAISE EXCEPTION '0028 was already applied';
    END IF;
END $$;

CREATE TABLE ops.jev_search_term_judgement (
    result_id       text PRIMARY KEY CHECK (length(result_id) BETWEEN 1 AND 80),
    fingerprint     text NOT NULL CHECK (length(fingerprint) BETWEEN 32 AND 128),
    kind            text NOT NULL CHECK (kind IN ('semantic', 'data')),
    term            text NOT NULL CHECK (length(term) BETWEEN 1 AND 500),
    label           text NOT NULL CHECK (length(label) BETWEEN 1 AND 64),
    confidence      double precision CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    probabilities   jsonb NOT NULL,
    requested_model text NOT NULL CHECK (length(requested_model) BETWEEN 1 AND 200),
    returned_model  text,
    provider        text NOT NULL CHECK (provider IN ('typesafe', 'emrank', 'unsupported')),
    endpoint        text NOT NULL CHECK (length(endpoint) BETWEEN 1 AND 500),
    prompt_version  text NOT NULL CHECK (length(prompt_version) BETWEEN 1 AND 64),
    input_tokens    integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
    output_tokens   integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
    evidence        jsonb,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- Latest fresh decision per fingerprint: an expired decision is inserted again instead of being updated, so the API
-- never needs an UPDATE grant.
CREATE INDEX jev_search_term_judgement_fingerprint ON ops.jev_search_term_judgement (fingerprint, created_at DESC);

COMMENT ON TABLE ops.jev_search_term_judgement IS
 'Auxiliary cache of validated JEV search-term screening decisions (semantic relevance and data-based assessment). Append-only; the newest fresh row per fingerprint wins. Never an operational raw/core/mart rewrite and never a secret store.';
COMMENT ON COLUMN ops.jev_search_term_judgement.fingerprint IS
 'SHA-256 of the canonical current evidence and request provenance; no secret is part of it.';
COMMENT ON COLUMN ops.jev_search_term_judgement.confidence IS
 'Confidence returned by the model for this decision (0..1), not the model accuracy. NULL only for a code-gated decision that was never sent to a model.';
COMMENT ON COLUMN ops.jev_search_term_judgement.probabilities IS
 'Per-label probabilities returned by the model (0..1, approximately summing to 1). Stored as returned; never a substitute confidence.';
COMMENT ON COLUMN ops.jev_search_term_judgement.provider IS
 'Provider inferred from the authoritative Base URL host/path (typesafe official or emrank relay), never from the editable channel label.';
COMMENT ON COLUMN ops.jev_search_term_judgement.evidence IS
 'Small digest of the exact evidence and attribution the decision was made on (dates, coverage, native currency, mixed counts). No secret and no credential snapshot.';

GRANT SELECT, INSERT ON ops.jev_search_term_judgement TO yfn_ops_app;

COMMIT;
