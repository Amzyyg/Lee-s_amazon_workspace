-- VOC tag library and completed per-text analyses for own-product feedback.
--
-- The API uses the dedicated operations role. The workbench reader receives no
-- privileges on these tables. Apply once during coordinated activation.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('ops.voc_tag') IS NOT NULL OR to_regclass('ops.voc_text_analysis') IS NOT NULL THEN
        RAISE EXCEPTION '0054 was already applied';
    END IF;
END $$;

CREATE TABLE ops.voc_tag (
    tag_id           uuid PRIMARY KEY,
    kind             text NOT NULL CHECK (kind IN ('part', 'issue', 'praise', 'theme')),
    name             text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
    normalized_name  text NOT NULL,
    synonyms         text[] NOT NULL DEFAULT '{}',
    definition       text NOT NULL CHECK (length(definition) BETWEEN 1 AND 300),
    issue_category   text,
    status           text NOT NULL CHECK (status IN ('active', 'merged')),
    merged_into      uuid REFERENCES ops.voc_tag (tag_id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (kind, normalized_name),
    CHECK ((kind = 'issue') = (issue_category IS NOT NULL)),
    CHECK (issue_category IN ('function', 'durability', 'fit', 'usability',
                              'specification', 'instructions', 'completeness', 'packaging_delivery')),
    CHECK ((status = 'merged') = (merged_into IS NOT NULL)),
    CHECK (merged_into <> tag_id)
);

CREATE INDEX voc_tag_merged_into ON ops.voc_tag (merged_into);

CREATE TABLE ops.voc_text_analysis (
    source         text NOT NULL CHECK (source IN ('review', 'return_comment')),
    source_key     text NOT NULL CHECK (source_key ~ '^[0-9a-f]{64}$'),
    text_hash      text NOT NULL CHECK (text_hash ~ '^[0-9a-f]{64}$'),
    market         text NOT NULL,
    asin           text NOT NULL,
    sku            text NOT NULL,
    source_day     date,
    star           smallint CHECK (star BETWEEN 1 AND 5),
    reason_code    text,
    product_title  text,
    masked_text    text NOT NULL,
    analysis       jsonb NOT NULL,
    model          text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (source, source_key, text_hash)
);

CREATE INDEX voc_text_analysis_scope ON ops.voc_text_analysis (asin, sku, market, source_day);
CREATE INDEX voc_text_analysis_mentions ON ops.voc_text_analysis USING gin (analysis jsonb_path_ops);

COMMENT ON TABLE ops.voc_tag IS
 'Shared VOC tag library. Historical tag IDs resolve to the current tag by following merged_into.';
COMMENT ON TABLE ops.voc_text_analysis IS
 'Completed VOC analyses keyed by source identity and decoded text digests. Source text is stored masked.';

GRANT SELECT, INSERT, UPDATE ON ops.voc_tag TO yfn_ops_app;
GRANT SELECT, INSERT ON ops.voc_text_analysis TO yfn_ops_app;

COMMIT;
