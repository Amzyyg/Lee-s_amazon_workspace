-- Remove the business analysis objects of 0044–0046 in one short transaction. Only this module reads or writes them,
-- so nothing else depends on them; disable the Qinglong task first so no run holds them.
BEGIN;
SET LOCAL lock_timeout = '10s';

DROP FUNCTION IF EXISTS core.ba_refresh_finance(text, date);
DROP FUNCTION IF EXISTS core.ba_refresh_operations(text);
DROP VIEW IF EXISTS mart.ba_pack;
DROP VIEW IF EXISTS mart.ba_finance_daily;
DROP TABLE IF EXISTS core.ba_pack;
DROP TABLE IF EXISTS core.ba_finance_publication;
DROP TABLE IF EXISTS core.ba_finance_line;

COMMIT;
