-- Completed per-pair natural-rank checks. No historical backfill and no supplier calls.
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TABLE ops.keyword_natural_check (
    request_id text NOT NULL REFERENCES ops.refresh_request (request_id),
    asin text NOT NULL,
    keyword text NOT NULL,
    window_from date NOT NULL,
    window_to date NOT NULL,
    missing_dates date[] NOT NULL,
    supplement_attempted boolean NOT NULL,
    primary_error text,
    supplement_error text,
    checked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (request_id, asin, keyword),
    CHECK (window_to = window_from + 4),
    CHECK (array_position(missing_dates, NULL) IS NULL),
    CHECK (missing_dates <@ ARRAY[window_from, window_from+1, window_from+2, window_from+3, window_to]),
    CHECK (supplement_attempted OR supplement_error IS NULL)
);
COMMENT ON TABLE ops.keyword_natural_check IS
 'One completed natural-rank coverage check per accepted request/ASIN/keyword. Window is China execution day D-4..D; missing dates are not zero ranks. No row means not checked, never failure. Policy is captured in refresh_request.notes at acceptance.';

CREATE VIEW mart.keyword_natural_status AS
 SELECT DISTINCT ON (r.project_id, r.site_code, c.asin, c.keyword, c.window_from + d.day_offset)
    r.project_id, r.site_code, c.asin, c.keyword,
    c.window_from + d.day_offset AS source_date,
    c.window_from + d.day_offset = ANY(c.missing_dates) AS missing,
    CASE
      WHEN NOT (c.window_from + d.day_offset = ANY(c.missing_dates)) THEN NULL
      WHEN (CASE WHEN c.supplement_attempted THEN c.supplement_error ELSE c.primary_error END) = 'CREDENTIALS_MISSING' THEN 'notSent'
      WHEN (CASE WHEN c.supplement_attempted THEN c.supplement_error ELSE c.primary_error END) IS NOT NULL THEN 'requestFailed'
      ELSE 'noData'
    END AS reason,
    c.request_id, c.checked_at
 FROM ops.keyword_natural_check c
 JOIN ops.refresh_request r USING (request_id)
 CROSS JOIN generate_series(0, 4) AS d(day_offset)
 WHERE r.module_key = 'keywordMonitoring'
 ORDER BY r.project_id, r.site_code, c.asin, c.keyword, c.window_from + d.day_offset,
          c.checked_at DESC, c.request_id DESC;
COMMENT ON VIEW mart.keyword_natural_status IS
 'Latest completed natural-only check for each scope/pair/source date. Requests that never reached the check have no failure cells. A later real rank overrides a missing marker at display time.';

GRANT INSERT ON ops.keyword_natural_check TO yfn_collector;
GRANT SELECT ON ops.keyword_natural_check TO yfn_ops_app;
GRANT SELECT ON mart.keyword_natural_status TO yfn_reader;
COMMENT ON COLUMN ops.keyword_monitor_configuration.provider_id IS
 'Primary collection source. Under naturalGapXiyouV1, Sorftime may be followed by one Xiyou call for missing natural dates; selecting Xiyou never calls Sorftime. History display is source-independent.';
COMMIT;
