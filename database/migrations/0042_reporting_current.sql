-- R5 storage step: current-version ad/sales facts, scope state and the sales option dictionary,
-- plus the per-scope refresh the projector and the backfill call and the two candidate read views.
-- Additive and short: no mart view definition, raw/history table, privilege or core.schema_version row
-- changes here; production readers keep serving from the 0036/0008 mart views until 0043 switches them.
-- Public objects added: core.reporting_current_refresh(text,text,text), core.reporting_current_expected,
-- core.reporting_current_drift, mart.reporting_ad_current_candidate,
-- mart.reporting_sales_current_candidate, mart.reporting_sales_option_members.
BEGIN;
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '120s';

-- Effective ad rows of one scope's chosen batch. The scope identity is stored on every row so a scope's
-- rows can be replaced as a set; column types follow core.reporting_ad_daily.
CREATE TABLE core.reporting_ad_current (
    dataset text NOT NULL,
    source_account text NOT NULL,
    scope_key text NOT NULL,
    batch_id bigint NOT NULL,
    page_no integer NOT NULL,
    row_no integer NOT NULL,
    raw_path text[] NOT NULL,
    interface_code text NOT NULL,
    ad_type text NOT NULL CHECK (ad_type IN ('SP','SB','SD')),
    report_kind text NOT NULL CHECK (report_kind IN ('campaign','product','keyword','target','placement','search_keyword','search_target')),
    business_date date NOT NULL,
    market_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text,
    group_id text,
    group_name text,
    source_id text,
    portfolio_id text,
    portfolio_name text,
    currency text,
    currency_source text NOT NULL,
    state text,
    serving_status text,
    targeting_type text,
    target_id text,
    keyword_id text,
    keyword_text text,
    match_type text,
    expression text,
    search_term text,
    placement text,
    asin text,
    msku text,
    title text,
    image_url text,
    daily_budget numeric,
    bid numeric,
    impressions numeric,
    clicks numeric,
    cost numeric,
    ad_orders numeric,
    ad_sales numeric,
    PRIMARY KEY (dataset, source_account, scope_key, page_no, row_no)
);
CREATE INDEX reporting_ad_current_market ON core.reporting_ad_current (market_id, report_kind, business_date, campaign_id);
CREATE INDEX reporting_ad_current_batch ON core.reporting_ad_current (batch_id);

-- Effective sales rows of one scope's live batch; column types follow core.reporting_sales_daily (0008).
CREATE TABLE core.reporting_sales_current (
    dataset text NOT NULL,
    source_account text NOT NULL,
    scope_key text NOT NULL,
    batch_id bigint NOT NULL,
    page_no integer NOT NULL,
    row_no integer NOT NULL,
    raw_path text[] NOT NULL,
    interface_code text NOT NULL,
    source_key text NOT NULL CHECK (source_key IN ('salesAnalysis','productAnalyzeMultiIndex')),
    dimension text NOT NULL,
    business_date date NOT NULL,
    market_id text,
    asin text,
    parent_asin text,
    sku text,
    msku text,
    owner text,
    currency text,
    orders numeric,
    units numeric,
    sales numeric,
    actual_sales numeric,
    net_profit numeric,
    ad_orders numeric,
    ad_sales numeric,
    impressions numeric,
    clicks numeric,
    ad_spend numeric,
    refunds numeric,
    refund_amount numeric,
    returns numeric,
    category text,
    PRIMARY KEY (dataset, source_account, scope_key, page_no, row_no)
);
CREATE INDEX reporting_sales_current_market ON core.reporting_sales_current (source_key, dimension, business_date, market_id);
CREATE INDEX reporting_sales_current_batch ON core.reporting_sales_current (batch_id);

-- One row per live reporting scope: the observed pointer, and the batch/time currently served for it.
-- A row exists for pending and projected-empty scopes too; both batch and time are NULL when nothing
-- is servable yet. The row disappears with the live pointer.
CREATE TABLE core.reporting_current_scope (
    dataset text NOT NULL,
    source_account text NOT NULL,
    scope_key text NOT NULL,
    observed_batch_id bigint,
    effective_batch_id bigint,
    published_at timestamptz,
    PRIMARY KEY (dataset, source_account, scope_key)
);
COMMENT ON TABLE core.reporting_current_scope IS
    'Observed live pointer and the effective batch/time served from it for one reporting scope; NULL effective values mean nothing is servable.';

-- Distinct option members contributed by one scope's batch. Contributions stay per scope, so removing
-- one scope leaves another scope's identical member value in place.
CREATE TABLE core.reporting_sales_option_current (
    dataset text NOT NULL,
    source_account text NOT NULL,
    scope_key text NOT NULL,
    batch_id bigint NOT NULL,
    part text NOT NULL CHECK (part IN ('owner','category')),
    value text NOT NULL,
    PRIMARY KEY (dataset, source_account, scope_key, part, value)
);
CREATE INDEX reporting_sales_option_value ON core.reporting_sales_option_current (part, value);
COMMENT ON TABLE core.reporting_sales_option_current IS
    'Per-scope sales option members: owner values verbatim except null, category members split on both comma forms, trimmed, blanks excluded.';

-- Live expectation per reporting scope, derived independently from the 0036 ads rule and the 0008 sales rule.
-- Ads: a positive pointer projection wins; otherwise the highest published batch in the same scope with a
-- positive projected row count, published at COALESCE(fallback.finished_at, pointer.published_at). Sales: the
-- pointer batch whenever a core.reporting_batch row exists, whatever its row_count. Scopes of any other
-- interface are not maintained here. The historical ads probe runs only for a missing or nonpositive
-- pointer projection.
CREATE VIEW core.reporting_current_expected AS
WITH ad_pointers AS MATERIALIZED (
    SELECT p.dataset, p.source_account, p.scope_key, p.batch_id AS observed_batch_id, p.published_at,
           projected.batch_id AS projected_batch_id
    FROM raw.current_batch p
    JOIN raw.interface_catalog c ON c.dataset = p.dataset
    LEFT JOIN core.reporting_batch projected ON projected.batch_id = p.batch_id AND projected.row_count > 0
    WHERE c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053')
), ad_fallback AS MATERIALIZED (
    SELECT DISTINCT ON (h.dataset, h.source_account, h.scope_key)
           h.dataset, h.source_account, h.scope_key, h.batch_id, h.finished_at
    FROM ad_pointers p
    JOIN raw.collection_batch h USING (dataset, source_account, scope_key)
    JOIN core.reporting_batch projected ON projected.batch_id = h.batch_id AND projected.row_count > 0
    WHERE p.projected_batch_id IS NULL AND h.status = 'published'
    ORDER BY h.dataset, h.source_account, h.scope_key, h.batch_id DESC
), sales_pointers AS MATERIALIZED (
    SELECT p.dataset, p.source_account, p.scope_key, p.batch_id AS observed_batch_id, p.published_at,
           ledger.batch_id AS effective_batch_id
    FROM raw.current_batch p
    JOIN raw.interface_catalog c ON c.dataset = p.dataset
    LEFT JOIN core.reporting_batch ledger ON ledger.batch_id = p.batch_id
    WHERE c.interface_code IN ('070','072')
)
SELECT p.dataset, p.source_account, p.scope_key, p.observed_batch_id,
       COALESCE(p.projected_batch_id, f.batch_id) AS effective_batch_id,
       CASE WHEN COALESCE(p.projected_batch_id, f.batch_id) IS NULL THEN NULL
            ELSE COALESCE(f.finished_at, p.published_at) END AS published_at
FROM ad_pointers p LEFT JOIN ad_fallback f USING (dataset, source_account, scope_key)
UNION ALL
SELECT dataset, source_account, scope_key, observed_batch_id, effective_batch_id,
       CASE WHEN effective_batch_id IS NULL THEN NULL ELSE published_at END
FROM sales_pointers;
COMMENT ON VIEW core.reporting_current_expected IS
    'Live scope, pointer and servable batch/time from the 0036 ads and 0008 sales rules: the state the current tables must hold.';

-- Scopes whose held state differs from that expectation in either direction: missing or extra scope rows,
-- changed batch or time, and stored facts carrying a batch other than the held effective batch.
CREATE VIEW core.reporting_current_drift AS
WITH scope_difference AS (
    SELECT COALESCE(x.dataset, s.dataset) AS dataset,
           COALESCE(x.source_account, s.source_account) AS source_account,
           COALESCE(x.scope_key, s.scope_key) AS scope_key
    FROM core.reporting_current_expected x
    FULL JOIN core.reporting_current_scope s USING (dataset, source_account, scope_key)
    WHERE (x.observed_batch_id, x.effective_batch_id, x.published_at)
          IS DISTINCT FROM (s.observed_batch_id, s.effective_batch_id, s.published_at)
), fact_difference AS (
    SELECT f.dataset, f.source_account, f.scope_key
    FROM core.reporting_ad_current f
    JOIN core.reporting_current_scope s USING (dataset, source_account, scope_key)
    WHERE f.batch_id IS DISTINCT FROM s.effective_batch_id
    UNION
    SELECT f.dataset, f.source_account, f.scope_key
    FROM core.reporting_sales_current f
    JOIN core.reporting_current_scope s USING (dataset, source_account, scope_key)
    WHERE f.batch_id IS DISTINCT FROM s.effective_batch_id
)
SELECT dataset, source_account, scope_key FROM scope_difference
UNION
SELECT dataset, source_account, scope_key FROM fact_difference;
COMMENT ON VIEW core.reporting_current_drift IS
    'Scopes whose current tables disagree with core.reporting_current_expected: the keys the projector and the backfill repair.';

-- Cheapest reconciliation tier (decision D5): pointer-level drift only, so it never reads raw.collection_batch or
-- the fact tables and stays affordable every minute. A scope's ads fallback can change only when its pointer moves
-- or history is edited, so the held effective batch is accepted while the pointer and its ledger states agree. What
-- this cannot see: a history edit that changes an existing fallback, a fact row carrying another batch, and a
-- scope's missing facts. The full core.reporting_current_drift remains the gate that catches those.
CREATE VIEW core.reporting_current_drift_fast AS
WITH pointers AS MATERIALIZED (
    SELECT p.dataset, p.source_account, p.scope_key, p.batch_id, p.published_at,
           c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053') AS ads,
           positive.batch_id IS NOT NULL AS pos,
           ledger.batch_id IS NOT NULL AS led
    FROM raw.current_batch p
    JOIN raw.interface_catalog c ON c.dataset = p.dataset
    LEFT JOIN core.reporting_batch positive ON positive.batch_id = p.batch_id AND positive.row_count > 0
    LEFT JOIN core.reporting_batch ledger ON ledger.batch_id = p.batch_id
    WHERE c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053',
                               '070','072')
)
SELECT COALESCE(p.dataset, s.dataset) AS dataset,
       COALESCE(p.source_account, s.source_account) AS source_account,
       COALESCE(p.scope_key, s.scope_key) AS scope_key
FROM pointers p
FULL JOIN core.reporting_current_scope s USING (dataset, source_account, scope_key)
WHERE p.dataset IS NULL
   OR s.dataset IS NULL
   OR s.observed_batch_id IS DISTINCT FROM p.batch_id
   OR (p.ads AND p.pos
       AND (s.effective_batch_id IS DISTINCT FROM p.batch_id OR s.published_at IS DISTINCT FROM p.published_at))
   OR (p.ads AND NOT p.pos AND s.effective_batch_id = p.batch_id)
   OR (NOT p.ads AND p.led
       AND (s.effective_batch_id IS DISTINCT FROM p.batch_id OR s.published_at IS DISTINCT FROM p.published_at))
   OR (NOT p.ads AND NOT p.led AND s.effective_batch_id IS NOT NULL);
COMMENT ON VIEW core.reporting_current_drift_fast IS
    'Pointer-level reconciliation keys for core.reporting_current_scope; reads only raw.current_batch, raw.interface_catalog, core.reporting_batch and the scope table.';

-- Replace exactly one scope from authoritative history. The caller's transaction is the unit of visibility:
-- facts, scope state and option members change together or not at all. The expectation and the held state are
-- read in fresh READ COMMITTED statements after the common scope lock, so a call on matching state writes
-- nothing. A scope whose live pointer vanished is cleared.
CREATE FUNCTION core.reporting_current_refresh(p_dataset text, p_account text, p_scope text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    pointer record;
    chosen_batch bigint;
    chosen_time timestamptz;
    held_matches boolean;
BEGIN
    PERFORM set_config('lock_timeout', '1s', true);
    PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_dataset, p_account, p_scope)::text, 37));

    SELECT p.batch_id AS observed_batch_id, p.published_at, c.interface_code
      INTO pointer
      FROM raw.current_batch p
      JOIN raw.interface_catalog c ON c.dataset = p.dataset
     WHERE (p.dataset, p.source_account, p.scope_key) = (p_dataset, p_account, p_scope);

    IF NOT FOUND THEN
        DELETE FROM core.reporting_ad_current
         WHERE (dataset, source_account, scope_key) = (p_dataset, p_account, p_scope);
        DELETE FROM core.reporting_sales_current
         WHERE (dataset, source_account, scope_key) = (p_dataset, p_account, p_scope);
        DELETE FROM core.reporting_sales_option_current
         WHERE (dataset, source_account, scope_key) = (p_dataset, p_account, p_scope);
        DELETE FROM core.reporting_current_scope
         WHERE (dataset, source_account, scope_key) = (p_dataset, p_account, p_scope);
        RETURN;
    END IF;

    IF pointer.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053') THEN
        SELECT COALESCE(projected.batch_id, fallback.batch_id),
               COALESCE(fallback.finished_at, p.published_at)
          INTO chosen_batch, chosen_time
          FROM raw.current_batch p
          LEFT JOIN core.reporting_batch projected
                 ON projected.batch_id = p.batch_id AND projected.row_count > 0
          LEFT JOIN LATERAL (
              SELECT h.batch_id, h.finished_at
                FROM raw.collection_batch h
                JOIN core.reporting_batch positive
                  ON positive.batch_id = h.batch_id AND positive.row_count > 0
               WHERE projected.batch_id IS NULL AND h.status = 'published'
                 AND (h.dataset, h.source_account, h.scope_key) = (p_dataset, p_account, p_scope)
               ORDER BY h.batch_id DESC
               LIMIT 1
          ) fallback ON true
         WHERE (p.dataset, p.source_account, p.scope_key) = (p_dataset, p_account, p_scope);
    ELSIF pointer.interface_code IN ('070','072') THEN
        SELECT ledger.batch_id, p.published_at
          INTO chosen_batch, chosen_time
          FROM raw.current_batch p
          LEFT JOIN core.reporting_batch ledger ON ledger.batch_id = p.batch_id
         WHERE (p.dataset, p.source_account, p.scope_key) = (p_dataset, p_account, p_scope);
    ELSE
        -- Interface with no current-version facts: base snapshots and module-owned datasets.
        RETURN;
    END IF;

    IF chosen_batch IS NULL THEN
        chosen_time := NULL;
    END IF;

    SELECT (s.observed_batch_id, s.effective_batch_id, s.published_at)
           IS NOT DISTINCT FROM (pointer.observed_batch_id, chosen_batch, chosen_time)
      INTO held_matches
      FROM core.reporting_current_scope s
     WHERE (s.dataset, s.source_account, s.scope_key) = (p_dataset, p_account, p_scope);

    IF held_matches
       AND NOT EXISTS (SELECT 1 FROM core.reporting_ad_current f
                        WHERE (f.dataset, f.source_account, f.scope_key) = (p_dataset, p_account, p_scope)
                          AND f.batch_id IS DISTINCT FROM chosen_batch)
       AND NOT EXISTS (SELECT 1 FROM core.reporting_sales_current f
                        WHERE (f.dataset, f.source_account, f.scope_key) = (p_dataset, p_account, p_scope)
                          AND f.batch_id IS DISTINCT FROM chosen_batch) THEN
        RETURN;
    END IF;

    DELETE FROM core.reporting_ad_current
     WHERE (dataset, source_account, scope_key) = (p_dataset, p_account, p_scope);
    DELETE FROM core.reporting_sales_current
     WHERE (dataset, source_account, scope_key) = (p_dataset, p_account, p_scope);
    DELETE FROM core.reporting_sales_option_current
     WHERE (dataset, source_account, scope_key) = (p_dataset, p_account, p_scope);

    IF chosen_batch IS NOT NULL AND pointer.interface_code IN
        ('035','037','038','039','040','041','042','043','048','049','050','051','052','053') THEN
        INSERT INTO core.reporting_ad_current (dataset, source_account, scope_key, batch_id, page_no, row_no, raw_path, interface_code, ad_type, report_kind, business_date, market_id, campaign_id, campaign_name, group_id, group_name, source_id, portfolio_id, portfolio_name, currency, currency_source, state, serving_status, targeting_type, target_id, keyword_id, keyword_text, match_type, expression, search_term, placement, asin, msku, title, image_url, daily_budget, bid, impressions, clicks, cost, ad_orders, ad_sales)
        SELECT p_dataset, p_account, p_scope, f.batch_id, f.page_no, f.row_no, f.raw_path, f.interface_code, f.ad_type, f.report_kind, f.business_date, f.market_id, f.campaign_id, f.campaign_name, f.group_id, f.group_name, f.source_id, f.portfolio_id, f.portfolio_name, f.currency, f.currency_source, f.state, f.serving_status, f.targeting_type, f.target_id, f.keyword_id, f.keyword_text, f.match_type, f.expression, f.search_term, f.placement, f.asin, f.msku, f.title, f.image_url, f.daily_budget, f.bid, f.impressions, f.clicks, f.cost, f.ad_orders, f.ad_sales
          FROM core.reporting_ad_daily f
         WHERE f.batch_id = chosen_batch;
    ELSIF chosen_batch IS NOT NULL THEN
        INSERT INTO core.reporting_sales_current (dataset, source_account, scope_key, batch_id, page_no, row_no, raw_path, interface_code, source_key, dimension, business_date, market_id, asin, parent_asin, sku, msku, owner, currency, orders, units, sales, actual_sales, net_profit, ad_orders, ad_sales, impressions, clicks, ad_spend, refunds, refund_amount, returns, category)
        SELECT p_dataset, p_account, p_scope, f.batch_id, f.page_no, f.row_no, f.raw_path, f.interface_code, f.source_key, f.dimension, f.business_date, f.market_id, f.asin, f.parent_asin, f.sku, f.msku, f.owner, f.currency, f.orders, f.units, f.sales, f.actual_sales, f.net_profit, f.ad_orders, f.ad_sales, f.impressions, f.clicks, f.ad_spend, f.refunds, f.refund_amount, f.returns, f.category
          FROM core.reporting_sales_daily f
         WHERE f.batch_id = chosen_batch;
        INSERT INTO core.reporting_sales_option_current (dataset, source_account, scope_key, batch_id, part, value)
        SELECT p_dataset, p_account, p_scope, chosen_batch, 'owner', f.owner
          FROM core.reporting_sales_daily f
         WHERE f.batch_id = chosen_batch AND f.owner IS NOT NULL
         GROUP BY f.owner
        UNION
        SELECT p_dataset, p_account, p_scope, chosen_batch, 'category', split.member
          FROM (SELECT DISTINCT btrim(member) AS member
                  FROM core.reporting_sales_daily f
                 CROSS JOIN LATERAL regexp_split_to_table(f.category, U&'[\FF0C,]') member
                 WHERE f.batch_id = chosen_batch AND f.category IS NOT NULL) split
         WHERE NULLIF(split.member, '') IS NOT NULL;
    END IF;

    INSERT INTO core.reporting_current_scope AS s
        (dataset, source_account, scope_key, observed_batch_id, effective_batch_id, published_at)
    VALUES (p_dataset, p_account, p_scope, pointer.observed_batch_id, chosen_batch, chosen_time)
    ON CONFLICT (dataset, source_account, scope_key) DO UPDATE
       SET observed_batch_id = EXCLUDED.observed_batch_id,
           effective_batch_id = EXCLUDED.effective_batch_id,
           published_at = EXCLUDED.published_at
     WHERE (s.observed_batch_id, s.effective_batch_id, s.published_at)
           IS DISTINCT FROM (EXCLUDED.observed_batch_id, EXCLUDED.effective_batch_id, EXCLUDED.published_at);
END;
$$;

REVOKE ALL ON FUNCTION core.reporting_current_refresh(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.reporting_current_refresh(text, text, text) TO yfn_collector;

-- Ads candidate: the 0036 column order and types, from the stored effective rows and their stored effective
-- published_at, while the same scope is still a live pointer of an advertising interface.
CREATE VIEW mart.reporting_ad_current_candidate AS
SELECT p.source_account, p.scope_key, s.published_at,
       f.batch_id, f.page_no, f.row_no, f.raw_path, f.interface_code, f.ad_type, f.report_kind,
       f.business_date, f.market_id, f.campaign_id, f.campaign_name, f.group_id, f.group_name,
       f.source_id, f.portfolio_id, f.portfolio_name, f.currency, f.currency_source, f.state,
       f.serving_status, f.targeting_type, f.target_id, f.keyword_id, f.keyword_text, f.match_type,
       f.expression, f.search_term, f.placement, f.asin, f.msku, f.title, f.image_url,
       f.daily_budget, f.bid, f.impressions, f.clicks, f.cost, f.ad_orders, f.ad_sales
FROM core.reporting_ad_current f
JOIN core.reporting_current_scope s USING (dataset, source_account, scope_key)
JOIN raw.current_batch p
  ON (p.dataset, p.source_account, p.scope_key) = (f.dataset, f.source_account, f.scope_key)
JOIN raw.interface_catalog c ON c.dataset = p.dataset
WHERE c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053');
COMMENT ON VIEW mart.reporting_ad_current_candidate IS
    'Candidate replacement for mart.reporting_ad_daily: identical column order and types over the current-version storage.';

-- Sales candidate: the 0008 shape and joins over the current-version storage.
CREATE VIEW mart.reporting_sales_current_candidate AS
SELECT p.source_account, p.scope_key, p.published_at,
       f.batch_id, f.page_no, f.row_no, f.raw_path, f.interface_code, f.source_key, f.dimension,
       f.business_date, f.market_id, f.asin, f.parent_asin, f.sku, f.msku, f.owner, f.currency,
       f.orders, f.units, f.sales, f.actual_sales, f.net_profit, f.ad_orders, f.ad_sales,
       f.impressions, f.clicks, f.ad_spend, f.refunds, f.refund_amount, f.returns, f.category
FROM core.reporting_sales_current f
JOIN raw.current_batch p USING (batch_id)
JOIN core.reporting_batch b USING (batch_id);
COMMENT ON VIEW mart.reporting_sales_current_candidate IS
    'Candidate replacement for mart.reporting_sales_daily: the 0008 shape over the current-version rows of the live pointer batch.';

-- Stored option contributions of batches that are the live pointer and carry a reporting batch row: the same
-- visibility the sales facts use.
CREATE VIEW mart.reporting_sales_option_members AS
SELECT DISTINCT o.part, o.value
FROM core.reporting_sales_option_current o
JOIN raw.current_batch p USING (batch_id)
JOIN core.reporting_batch b USING (batch_id);
COMMENT ON VIEW mart.reporting_sales_option_members IS
    'Distinct stored sales option members (owner and category parts) of every batch a reader may see.';

REVOKE ALL ON mart.reporting_ad_current_candidate, mart.reporting_sales_current_candidate,
    mart.reporting_sales_option_members FROM PUBLIC;
GRANT SELECT ON mart.reporting_ad_current_candidate, mart.reporting_sales_current_candidate,
    mart.reporting_sales_option_members TO yfn_reader, yfn_collector;
GRANT SELECT ON core.reporting_current_expected, core.reporting_current_drift,
    core.reporting_current_drift_fast TO yfn_collector;
COMMIT;
