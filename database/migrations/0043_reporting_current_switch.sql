-- Serve both public reporting views from the R5 current storage. One short transaction replaces the
-- pair together, after the settled parity and speed gates have passed. The candidates return the
-- original 0036 ads and 0008 sales columns, so the public view names, column order, column types,
-- comments, owner, grants and every dependent view stay exactly as they are.
BEGIN;
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '120s';

CREATE OR REPLACE VIEW mart.reporting_ad_daily AS
SELECT * FROM mart.reporting_ad_current_candidate;

CREATE OR REPLACE VIEW mart.reporting_sales_daily AS
SELECT * FROM mart.reporting_sales_current_candidate;

-- CREATE OR REPLACE keeps existing privileges; restate the reader grants the original views carry.
GRANT SELECT ON mart.reporting_ad_daily, mart.reporting_sales_daily TO yfn_reader, yfn_collector;
COMMIT;
