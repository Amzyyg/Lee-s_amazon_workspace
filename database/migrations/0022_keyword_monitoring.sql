-- Keyword monitoring: one daily request per scope, complete raw evidence, append-only ranks, preferred-source read model.
BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE ops.refresh_request DROP CONSTRAINT refresh_request_module_key_check;
ALTER TABLE ops.refresh_request ADD CONSTRAINT refresh_request_module_key_check
    CHECK (module_key IN ('marketTraffic', 'top100', 'competitorMonitoring', 'ownedAsin', 'keywordMonitoring'));

CREATE TABLE ops.keyword_monitor_configuration (
    project_id text NOT NULL,
    site_code text NOT NULL,
    asins text[] NOT NULL DEFAULT '{}',
    keywords text[] NOT NULL DEFAULT '{}',
    enabled boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, site_code),
    FOREIGN KEY (project_id, site_code) REFERENCES ops.project_site (project_id, site_code)
);
COMMENT ON TABLE ops.keyword_monitor_configuration IS
 'Current project+site monitoring lists. Editing/removing a target never deletes raw/core history. Daily at 09:00 Asia/Shanghai.';

CREATE UNIQUE INDEX ux_keyword_monitor_daily_run
 ON ops.refresh_request (project_id, site_code, business_date)
 WHERE module_key = 'keywordMonitoring' AND channel = 'schedule';

CREATE TABLE raw.keyword_rank_response (
    response_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id text NOT NULL REFERENCES ops.refresh_request (request_id),
    attempt_no integer NOT NULL,
    project_id text NOT NULL,
    site_code text NOT NULL,
    asin text NOT NULL,
    keyword text NOT NULL,
    provider_id text NOT NULL,
    interface_id text NOT NULL,
    request_arguments jsonb NOT NULL,
    window_from date NOT NULL,
    window_to date NOT NULL,
    http_status integer,
    started_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL,
    payload jsonb,
    response_text text,
    error_code text,
    UNIQUE (request_id, attempt_no),
    CHECK (payload IS NOT NULL OR error_code IS NOT NULL)
);
COMMENT ON TABLE raw.keyword_rank_response IS
 'Full MCP response including nested fields and errors, before normalization. No tokens/headers/credential-bearing URLs. Sorftime requests only page 1 (latest 20 observations), not a full history crawl.';

CREATE TABLE core.keyword_rank_observation (
    source_response_id bigint NOT NULL REFERENCES raw.keyword_rank_response (response_id),
    project_id text NOT NULL,
    site_code text NOT NULL,
    asin text NOT NULL,
    keyword text NOT NULL,
    source_date date NOT NULL,
    position_type text NOT NULL,
    provider_id text NOT NULL CHECK (provider_id IN ('xydc', 'sorftime-legacy')),
    total_rank integer CHECK (total_rank > 0),
    page integer CHECK (page > 0),
    page_rank integer CHECK (page_rank > 0),
    observed_time text,
    collected_at timestamptz NOT NULL,
    PRIMARY KEY (source_response_id, source_date, position_type)
);
COMMENT ON TABLE core.keyword_rank_observation IS
 'One provider response/date/position per monitored ASIN+keyword. Sorftime uses latest returned observation of each source date/type; date is never replaced by collection date. Unknown total rank stays NULL.';
CREATE INDEX ix_keyword_rank_scope_date ON core.keyword_rank_observation
 (project_id, site_code, keyword, source_date, asin, position_type);

CREATE VIEW mart.keyword_rank_daily AS
 SELECT DISTINCT ON (project_id, site_code, asin, keyword, source_date, position_type)
    project_id, site_code, asin, keyword, source_date, position_type, total_rank, page, page_rank,
    observed_time, provider_id, collected_at, source_response_id
 FROM core.keyword_rank_observation
 ORDER BY project_id, site_code, asin, keyword, source_date, position_type,
          CASE provider_id WHEN 'xydc' THEN 0 ELSE 1 END,
          observed_time DESC NULLS LAST, collected_at DESC, source_response_id DESC;
COMMENT ON VIEW mart.keyword_rank_daily IS
 'Daily display: prefer Xiyou when both sources have data; otherwise Sorftime. Rolling corrections append in core, raw never overwritten. UI window <=30 days; storage is not truncated.';

GRANT SELECT, INSERT, UPDATE ON ops.keyword_monitor_configuration TO yfn_ops_app;
GRANT SELECT ON ops.keyword_monitor_configuration TO yfn_collector;
GRANT INSERT ON raw.keyword_rank_response TO yfn_collector;
GRANT USAGE ON SEQUENCE raw.keyword_rank_response_response_id_seq TO yfn_collector;
GRANT SELECT, INSERT ON core.keyword_rank_observation TO yfn_collector;
GRANT SELECT ON mart.keyword_rank_daily TO yfn_reader;
COMMIT;
