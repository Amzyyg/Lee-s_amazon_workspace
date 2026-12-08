-- Attach the category published with each sales row to the sales fact, so a category filter describes the
-- business date instead of today's listing snapshot. Additive only: no data rewrite, no source request.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';
ALTER TABLE core.reporting_sales_daily ADD COLUMN category text;
-- mart.reporting_sales_daily selects f.*, so replacing it picks the new column up at the end. Existing
-- privileges and the column order of the earlier columns are preserved.
CREATE OR REPLACE VIEW mart.reporting_sales_daily AS
 SELECT p.source_account,p.scope_key,p.published_at,f.* FROM core.reporting_sales_daily f
 JOIN raw.current_batch p USING(batch_id) JOIN core.reporting_batch b USING(batch_id);
COMMENT ON COLUMN core.reporting_sales_daily.category IS
 'Category string as published on the source row for that business date; NULL when the row carried none or a non-string shape.';
COMMIT;
