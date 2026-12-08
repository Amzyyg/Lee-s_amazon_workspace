-- Keyword monitoring: per-ASIN/per-keyword enabled selection inside the existing project+site lists.
--
-- Only ops.keyword_monitor_configuration gains one column. Nothing else in 0022 changes: the daily run index, the
-- raw/core/mart objects, the schedule (09:00 Asia/Shanghai), the rolling five-day window, the provider fallback
-- policy and the existing table-level grants (which cover new columns) all stay as they are.
BEGIN;
SET LOCAL lock_timeout = '10s';

-- The enabled combinations of the current lists. It is a JSON array of {"asin","keyword"} objects; a combination
-- that is absent is OFF. The lists (asins/keywords) stay the source of which identities exist, so this column only
-- carries selection state and never removes stored history.
ALTER TABLE ops.keyword_monitor_configuration
    ADD COLUMN enabled_pairs jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD CONSTRAINT keyword_monitor_enabled_pairs_is_array CHECK (jsonb_typeof(enabled_pairs) = 'array');
COMMENT ON COLUMN ops.keyword_monitor_configuration.enabled_pairs IS
 'Enabled {"asin","keyword"} combinations of this scope, in list order. A missing combination is off. New combinations are off unless the API user selects them; effective collection is enabled = true AND the combination listed here.';

-- Legacy behaviour preservation: before 0024 every existing combination of a saved scope was collected, so every
-- preexisting Cartesian combination is backfilled as enabled. This applies to paused scopes too (their saved
-- selection is what the operator intended), and it never enables combinations introduced after this migration.
UPDATE ops.keyword_monitor_configuration AS c
SET enabled_pairs = COALESCE((
    SELECT jsonb_agg(jsonb_build_object('asin', a.asin, 'keyword', k.keyword) ORDER BY a.ord, k.ord)
    FROM unnest(c.asins) WITH ORDINALITY AS a(asin, ord)
    CROSS JOIN unnest(c.keywords) WITH ORDINALITY AS k(keyword, ord)
), '[]'::jsonb);

COMMIT;
