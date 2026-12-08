-- Backfill core.reporting_sales_daily.category for one current published 072 batch, page by page.
--
-- Why this shape: the first version joined every fact to its raw payload row by row (one JSON path lookup
-- per fact). With 75,305 current facts over 496 batches that read the whole 072 raw volume repeatedly and
-- timed out. Here each raw page payload is expanded exactly once with WITH ORDINALITY into
-- (batch_id, page_no, row_no, asin, category) and joined to the fact primary key, so the cost is proportional
-- to the number of pages, not to facts multiplied by pages.
--
-- Row alignment (this is the subtle part, do not "fix" it):
--   raw_plan.records() yields the 0-based array index in raw_path, while reporting_project.project_one()
--   enumerates those same records with start=1 and stores that value as the fact's row_no. WITH ORDINALITY is
--   1-based, so the fact row_no is exactly r.ordinality -- never r.ordinality - 1. Rows that the projection
--   skipped (a market outside the configured scope) still consume their index, which is why a page can have
--   751 raw records and only 338 facts: the row numbers keep their raw positions, so the join stays aligned.
--
-- Safety properties:
--   * the only column written is category, and only where it is currently NULL and the raw value is a
--     non-blank JSON string; amounts, metrics, coverage, pointers and core.reporting_batch are untouched;
--   * the target is restricted to a batch that is in raw.current_batch and status='published', so a
--     superseded snapshot can never be backfilled;
--   * the join requires the ASIN of the raw record to equal the fact's ASIN with a null-safe comparison
--     (IS NOT DISTINCT FROM), so even a row-number mistake can only leave a row unset, never write another
--     row's category. The ASIN is taken exactly as published (no trim, no empty-string collapsing), because
--     contracts.text() stores it untransformed and the guard has to compare the same value;
--   * re-running is a no-op.
--
-- Usage: run this file only inside the transaction shown at the bottom (the pointer pin is what keeps a
-- concurrent publish from retiring the pages mid-read). The Qinglong task
-- collectors/backfill_sales_category.py executes the marked statement per batch with the same pin.

-- ---------------------------------------------------------------------------
-- 1. Preflight for one batch (read-only, one pass over that batch's pages).
--    Replace 68662 with the batch under inspection. For 68662 the expected shape is
--    pages = 8, raw_rows = 751, facts = 338, facts_without_raw_row = 0, path_mismatches = 0.
-- ---------------------------------------------------------------------------
WITH page AS (
    SELECT p.batch_id, p.page_no, p.payload
      FROM raw.api_072_salesanalysis_page p
     WHERE p.batch_id = 68662
), expanded AS (
    SELECT page.batch_id, page.page_no, r.ordinality::int AS row_no,
           jsonb_typeof(r.value -> 'category')                        AS category_type,
           btrim(coalesce(r.value ->> 'category', ''))                AS category_text,
           r.value ->> 'asin'                                        AS asin
      FROM page
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(page.payload #> '{data,rows}', '[]'::jsonb))
                    WITH ORDINALITY AS r(value, ordinality)
), fact AS (
    SELECT page_no, row_no, asin, category
      FROM core.reporting_sales_daily
     WHERE batch_id = 68662
), joined AS (
    SELECT expanded.page_no AS raw_page, expanded.row_no AS raw_row, expanded.asin AS raw_asin,
           expanded.category_type, expanded.category_text,
           fact.page_no AS fact_page, fact.asin AS fact_asin, fact.category AS fact_category
      FROM expanded
      FULL JOIN fact ON fact.page_no = expanded.page_no AND fact.row_no = expanded.row_no
)
SELECT (SELECT count(DISTINCT page_no) FROM page)                              AS pages,
       (SELECT count(*) FROM expanded)                                         AS raw_rows,
       (SELECT count(*) FROM fact)                                             AS facts,
       count(*) FILTER (WHERE raw_page IS NOT NULL AND fact_page IS NULL)       AS raw_rows_without_fact,
       count(*) FILTER (WHERE fact_page IS NOT NULL AND raw_page IS NULL)       AS facts_without_raw_row,
       count(*) FILTER (WHERE fact_page IS NOT NULL AND fact_category IS NOT NULL) AS facts_already_set,
       count(*) FILTER (WHERE fact_page IS NOT NULL AND fact_category IS NULL
                          AND category_type = 'string' AND category_text <> ''
                          AND raw_asin IS NOT DISTINCT FROM fact_asin)         AS would_update,
       count(*) FILTER (WHERE fact_page IS NOT NULL AND raw_page IS NOT NULL
                          AND raw_asin IS DISTINCT FROM fact_asin)             AS path_mismatches
  FROM joined;

-- ---------------------------------------------------------------------------
-- 2. Publication state of that batch and the number of current 072 batches still missing a category.
-- ---------------------------------------------------------------------------
SELECT b.batch_id, b.business_date, b.status,
       EXISTS (SELECT 1 FROM raw.current_batch c WHERE c.batch_id = b.batch_id) AS is_current
  FROM raw.collection_batch b
 WHERE b.batch_id = 68662;

-- Backlog, and it is NOT the raw NULL count: a batch is pending only when at least one of its facts is
-- still NULL and that fact's own raw record carries a usable non-blank string category. A batch whose raw
-- pages have no category at all is finished, otherwise this number could never reach zero.
WITH pending AS (
    SELECT c.batch_id
      FROM raw.current_batch c
      JOIN raw.collection_batch b ON b.batch_id = c.batch_id
      JOIN raw.interface_catalog i ON i.dataset = b.dataset
     WHERE i.interface_code = '072' AND b.status = 'published'
       AND EXISTS (
           SELECT 1
             FROM core.reporting_sales_daily f
             JOIN raw.api_072_salesanalysis_page p
               ON p.batch_id = f.batch_id AND p.page_no = f.page_no
             CROSS JOIN LATERAL jsonb_array_elements(coalesce(p.payload #> '{data,rows}', '[]'::jsonb))
               WITH ORDINALITY AS r(value, ordinality)
            WHERE f.batch_id = c.batch_id
              AND f.category IS NULL
              AND f.row_no = r.ordinality::int
              AND jsonb_typeof(r.value -> 'category') = 'string'
              AND btrim(r.value ->> 'category') <> '')
)
SELECT (SELECT count(*) FROM pending) AS eligible_072_batches,
       (SELECT count(*) FROM core.reporting_sales_daily f
          JOIN raw.current_batch c ON c.batch_id = f.batch_id
          JOIN raw.collection_batch b ON b.batch_id = f.batch_id
          JOIN raw.interface_catalog i ON i.dataset = b.dataset
         WHERE i.interface_code = '072' AND b.status = 'published'
           AND f.category IS NULL) AS facts_without_category_including_unfillable;

-- ---------------------------------------------------------------------------
-- 3. The backfill for one batch. The marked block is the single statement copy: the Qinglong task extracts
--    it, strips the trailing terminator and substitutes __BATCH__ with a validated integer batch id.
-- ---------------------------------------------------------------------------
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- Pin the publication pointer for this batch: a concurrent publish must wait, so the pages cannot be
-- retired between the pin and the update.
SELECT 1
  FROM raw.current_batch c
  JOIN raw.collection_batch b ON b.batch_id = c.batch_id
 WHERE c.batch_id = 68662 AND b.status = 'published'
   FOR SHARE OF c;

-- >>> backfill-statement
WITH target AS (
    SELECT p.batch_id, p.page_no, p.payload
      FROM raw.api_072_salesanalysis_page p
      JOIN raw.current_batch c ON c.batch_id = p.batch_id AND c.dataset = p.dataset
      JOIN raw.collection_batch b ON b.batch_id = p.batch_id
      JOIN raw.interface_catalog i ON i.dataset = p.dataset
     WHERE i.interface_code = '072' AND b.status = 'published' AND p.batch_id = __BATCH__
), expanded AS (
    SELECT target.batch_id,
           target.page_no,
           r.ordinality::int AS row_no,
           CASE WHEN jsonb_typeof(r.value -> 'category') = 'string'
                THEN btrim(r.value ->> 'category')
                END AS category,
           r.value ->> 'asin' AS asin
      FROM target
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(target.payload #> '{data,rows}', '[]'::jsonb))
                    WITH ORDINALITY AS r(value, ordinality)
)
UPDATE core.reporting_sales_daily f
   SET category = expanded.category
  FROM expanded
 WHERE expanded.category IS NOT NULL
   AND expanded.category <> ''
   AND f.category IS NULL
   AND f.batch_id = expanded.batch_id
   AND f.page_no = expanded.page_no
   AND f.row_no = expanded.row_no
   AND expanded.asin IS NOT DISTINCT FROM f.asin;
-- <<< backfill-statement

COMMIT;

-- ---------------------------------------------------------------------------
-- 4. Verification after the run (read-only). For batch 68662 expect facts = 338 and
--    facts_with_category = 338 (751 raw rows from 8 pages, of which 338 fall inside the configured markets).
--    The amount checksum must be identical to the preflight value: the backfill never writes amounts.
-- ---------------------------------------------------------------------------
SELECT count(*) AS facts,
       count(*) FILTER (WHERE category IS NOT NULL) AS facts_with_category,
       count(*) FILTER (WHERE category IS NULL)     AS facts_without_category
  FROM core.reporting_sales_daily
 WHERE batch_id = 68662;

SELECT category, count(*) AS facts
  FROM core.reporting_sales_daily
 WHERE batch_id = 68662
 GROUP BY category
 ORDER BY facts DESC;

SELECT count(*) AS facts, sum(orders) AS orders, sum(units) AS units, sum(sales) AS sales,
       sum(ad_spend) AS ad_spend, sum(net_profit) AS net_profit
  FROM core.reporting_sales_daily
 WHERE batch_id = 68662;
