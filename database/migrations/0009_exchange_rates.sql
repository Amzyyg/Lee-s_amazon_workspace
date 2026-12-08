-- Read-only monthly exchange rates for the reporting API.
--
-- Source: the current published 012 snapshot only (raw.current_batch pointer), so a superseded batch can
-- never leak into a report. The snapshot is per SOURCE ACCOUNT: interface 012 is a rate SETTING that each
-- seller account publishes for itself, so source_account is part of the key and must be carried into every
-- rate lookup. Merging accounts would let one account's custom rate silently convert another account's money.
--
-- Shape proven from the published payload: each row carries `currency` (a code), `monthDate` (a yyyy-MM
-- value) and both `customRate` and `referenceRate`. Direction comes from the vendor documentation: a rate is
-- that currency against CNY (CNY is 1), so a conversion multiplies the source rate and divides the target
-- rate. Priority per (currency, month): the user custom rate when it is a non-zero number, otherwise the
-- official reference rate; when both are zero or blank the rate is NULL here, and the API treats that month
-- as unknown rather than falling back to another month.
--
-- Deployment note: this view already exists in the earlier (account-less) shape, so this file is a plain
-- CREATE OR REPLACE VIEW: re-running it in place appends source_account, keeps the grants, and needs no DROP,
-- no migration bookkeeping and no downtime. Column order changes are not allowed by CREATE OR REPLACE, which is
-- why source_account is last; readers select by name.
--
-- Invalid input is rejected deterministically instead of being coerced: a monthDate that is not a real
-- yyyy-MM (so 2026-99 or 2026-13 cannot become a date) and a rate that is not a plain non-negative decimal
-- are dropped. Exact duplicate rows collapse through DISTINCT; two different values for the same
-- (currency, month) stay as two rows so the API can refuse to pick one.
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE VIEW mart.exchange_rates AS
WITH page AS (
    SELECT c.source_account, p.payload
      FROM raw.api_012_rate_page p
      JOIN raw.current_batch c ON c.batch_id = p.batch_id AND c.dataset = p.dataset
      JOIN raw.interface_catalog i ON i.dataset = p.dataset
     WHERE i.interface_code = '012'
), raw_row AS (
    SELECT page.source_account,
           upper(btrim(coalesce(r ->> 'currency', '')))      AS currency,
           btrim(coalesce(r ->> 'monthDate', ''))            AS month_text,
           btrim(coalesce(r ->> 'customRate', ''))           AS custom_text,
           btrim(coalesce(r ->> 'referenceRate', ''))        AS official_text
      FROM page, LATERAL jsonb_array_elements(coalesce(page.payload #> '{data,rows}', '[]'::jsonb)) r
), parsed AS (
    SELECT source_account,
           currency,
           CASE WHEN month_text ~ '^[0-9]{4}-(0[1-9]|1[0-2])($|-)'
                THEN make_date(substring(month_text from 1 for 4)::int, substring(month_text from 6 for 2)::int, 1)
                END                                          AS rate_month,
           CASE WHEN custom_text ~ '^[0-9]+(\.[0-9]+)?$' THEN custom_text::numeric END   AS custom_rate,
           CASE WHEN official_text ~ '^[0-9]+(\.[0-9]+)?$' THEN official_text::numeric END AS official_rate
      FROM raw_row
     WHERE currency <> ''
)
SELECT DISTINCT
       currency,
       rate_month,
       custom_rate,
       official_rate,
       coalesce(nullif(custom_rate, 0), nullif(official_rate, 0)) AS rate,
       CASE WHEN nullif(custom_rate, 0) IS NOT NULL THEN 'custom'
            WHEN nullif(official_rate, 0) IS NOT NULL THEN 'official'
            END AS rate_field,
       -- Appended LAST on purpose: CREATE OR REPLACE VIEW can only add columns at the end, so this file replaces
       -- the view that is already live without dropping it, without touching data and without reordering anything.
       source_account
  FROM parsed
 WHERE rate_month IS NOT NULL;   -- an unusable month is dropped, never guessed

COMMENT ON VIEW mart.exchange_rates IS
 'Monthly rates from the current published 012 snapshot, per source account: currency-to-CNY direction, custom rate preferred over the official reference rate, NULL when both are zero or blank, invalid month or rate values dropped.';

GRANT SELECT ON mart.exchange_rates TO yfn_reader;
COMMIT;
