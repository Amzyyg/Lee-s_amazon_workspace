BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL ROLE yfn_admin;
-- Acquire the complete writer lock set before installing any object. Retry the whole
-- transaction when a range collector already owns its source row or pointer.
LOCK TABLE raw.collection_batch, raw.current_batch, core.reporting_batch IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE raw.interface_catalog, core.reporting_ad_daily IN ACCESS SHARE MODE NOWAIT;

CREATE TABLE core.reporting_ad_effective_batch (
    dataset text NOT NULL,
    source_account text NOT NULL,
    scope_key text NOT NULL,
    batch_id bigint NOT NULL UNIQUE,
    published_at timestamptz NOT NULL,
    PRIMARY KEY (dataset, source_account, scope_key)
);

-- The independent setwise rule is shared by the initial load, TRUNCATE and drift checks.
CREATE VIEW core.reporting_ad_expected_batch AS
WITH current_pointers AS MATERIALIZED (
    SELECT p.*, cp.batch_id AS projected_batch_id
    FROM raw.current_batch p
    JOIN raw.interface_catalog c USING (dataset)
    LEFT JOIN core.reporting_batch cp ON cp.batch_id = p.batch_id AND cp.row_count > 0
    WHERE c.interface_code IN ('035','037','038','039','040','041','042','043','048','049','050','051','052','053')
), latest_fallback AS MATERIALIZED (
    SELECT DISTINCT ON (h.dataset, h.source_account, h.scope_key)
           h.dataset, h.source_account, h.scope_key, h.batch_id, h.finished_at
    FROM current_pointers p
    JOIN raw.collection_batch h USING (dataset, source_account, scope_key)
    JOIN core.reporting_batch r ON r.batch_id = h.batch_id AND r.row_count > 0
    WHERE p.projected_batch_id IS NULL AND h.status = 'published'
    ORDER BY h.dataset, h.source_account, h.scope_key, h.batch_id DESC
)
SELECT p.dataset, p.source_account, p.scope_key, p.projected_batch_id AS batch_id, p.published_at
FROM current_pointers p WHERE p.projected_batch_id IS NOT NULL
UNION ALL
SELECT p.dataset, p.source_account, p.scope_key, h.batch_id, COALESCE(h.finished_at, p.published_at)
FROM current_pointers p JOIN latest_fallback h USING (dataset, source_account, scope_key)
WHERE p.projected_batch_id IS NULL;

CREATE FUNCTION core.reporting_ad_effective_refresh(p_dataset text, p_account text, p_scope text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    chosen_batch bigint;
    chosen_time timestamptz;
BEGIN
    -- Keep the lock and the source read in separate statements for a fresh READ COMMITTED snapshot.
    PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_dataset, p_account, p_scope)::text, 37));
    IF NOT EXISTS (SELECT FROM raw.interface_catalog WHERE dataset = p_dataset AND interface_code IN
        ('035','037','038','039','040','041','042','043','048','049','050','051','052','053')) THEN
        RETURN;
    END IF;

    SELECT COALESCE(r.batch_id, fallback.batch_id), COALESCE(fallback.finished_at, p.published_at)
    INTO chosen_batch, chosen_time
    FROM raw.current_batch p
    LEFT JOIN core.reporting_batch r ON r.batch_id = p.batch_id AND r.row_count > 0
    LEFT JOIN LATERAL (
        SELECT h.batch_id, h.finished_at FROM raw.collection_batch h
        JOIN core.reporting_batch projected ON projected.batch_id = h.batch_id AND projected.row_count > 0
        WHERE r.batch_id IS NULL AND h.status = 'published'
          AND (h.dataset,h.source_account,h.scope_key) = (p_dataset,p_account,p_scope)
        ORDER BY h.batch_id DESC LIMIT 1
    ) fallback ON true
    WHERE (p.dataset,p.source_account,p.scope_key) = (p_dataset,p_account,p_scope);

    IF chosen_batch IS NULL THEN
        DELETE FROM core.reporting_ad_effective_batch
        WHERE (dataset,source_account,scope_key) = (p_dataset,p_account,p_scope);
    ELSE
        INSERT INTO core.reporting_ad_effective_batch AS e VALUES (p_dataset,p_account,p_scope,chosen_batch,chosen_time)
        ON CONFLICT (dataset,source_account,scope_key) DO UPDATE
        SET batch_id = EXCLUDED.batch_id, published_at = EXCLUDED.published_at
        WHERE (e.batch_id,e.published_at) IS DISTINCT FROM (EXCLUDED.batch_id,EXCLUDED.published_at);
    END IF;
END;
$$;

CREATE FUNCTION core.reporting_ad_effective_scope_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM core.reporting_ad_effective_refresh(OLD.dataset, OLD.source_account, OLD.scope_key);
    ELSE
        IF TG_OP = 'UPDATE' AND (OLD.dataset,OLD.source_account,OLD.scope_key)
                    IS DISTINCT FROM (NEW.dataset,NEW.source_account,NEW.scope_key) THEN
            PERFORM core.reporting_ad_effective_refresh(OLD.dataset, OLD.source_account, OLD.scope_key);
        END IF;
        PERFORM core.reporting_ad_effective_refresh(NEW.dataset, NEW.source_account, NEW.scope_key);
    END IF;
    RETURN NULL;
END;
$$;

CREATE FUNCTION core.reporting_ad_effective_projection_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    affected record;
BEGIN
    FOR affected IN
        SELECT DISTINCT dataset, source_account, scope_key FROM raw.collection_batch
        WHERE batch_id IN (OLD.batch_id, NEW.batch_id)
        ORDER BY dataset, source_account, scope_key
    LOOP
        PERFORM core.reporting_ad_effective_refresh(affected.dataset, affected.source_account, affected.scope_key);
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE FUNCTION core.reporting_ad_effective_rebuild()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    -- Maintenance requiring immediate admission (including TRUNCATE) should first
    -- LOCK these three tables IN ACCESS EXCLUSIVE MODE NOWAIT in this order in its transaction.
    -- A direct TRUNCATE already owns its target. Never wait here for a competing writer.
    LOCK TABLE raw.collection_batch, raw.current_batch, core.reporting_batch IN SHARE ROW EXCLUSIVE MODE NOWAIT;
    DELETE FROM core.reporting_ad_effective_batch;
    INSERT INTO core.reporting_ad_effective_batch SELECT * FROM core.reporting_ad_expected_batch;
END;
$$;

CREATE FUNCTION core.reporting_ad_effective_truncate_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM core.reporting_ad_effective_rebuild();
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION core.reporting_ad_effective_refresh(text,text,text),
    core.reporting_ad_effective_scope_event(), core.reporting_ad_effective_projection_event(),
    core.reporting_ad_effective_rebuild(), core.reporting_ad_effective_truncate_event() FROM PUBLIC;

CREATE TRIGGER reporting_ad_effective_change AFTER INSERT OR UPDATE OR DELETE ON raw.current_batch
FOR EACH ROW EXECUTE FUNCTION core.reporting_ad_effective_scope_event();
CREATE TRIGGER reporting_ad_effective_change AFTER INSERT OR UPDATE OF batch_id, row_count OR DELETE ON core.reporting_batch
FOR EACH ROW EXECUTE FUNCTION core.reporting_ad_effective_projection_event();
-- Ordinary progress updates do not change eligibility, identity or the fallback timestamp.
CREATE TRIGGER reporting_ad_effective_change AFTER UPDATE ON raw.collection_batch
FOR EACH ROW WHEN ((OLD.status = 'published' OR NEW.status = 'published') AND
    (OLD.status,OLD.dataset,OLD.source_account,OLD.scope_key,OLD.batch_id,OLD.finished_at) IS DISTINCT FROM
    (NEW.status,NEW.dataset,NEW.source_account,NEW.scope_key,NEW.batch_id,NEW.finished_at))
EXECUTE FUNCTION core.reporting_ad_effective_scope_event();
CREATE TRIGGER reporting_ad_effective_delete AFTER DELETE ON raw.collection_batch
FOR EACH ROW WHEN (OLD.status = 'published') EXECUTE FUNCTION core.reporting_ad_effective_scope_event();

CREATE TRIGGER reporting_ad_effective_truncate AFTER TRUNCATE ON raw.current_batch
FOR EACH STATEMENT EXECUTE FUNCTION core.reporting_ad_effective_truncate_event();
CREATE TRIGGER reporting_ad_effective_truncate AFTER TRUNCATE ON core.reporting_batch
FOR EACH STATEMENT EXECUTE FUNCTION core.reporting_ad_effective_truncate_event();
CREATE TRIGGER reporting_ad_effective_truncate AFTER TRUNCATE ON raw.collection_batch
FOR EACH STATEMENT EXECUTE FUNCTION core.reporting_ad_effective_truncate_event();

SELECT core.reporting_ad_effective_rebuild();

CREATE VIEW mart.reporting_ad_daily_v2 AS
SELECT e.source_account, e.scope_key, e.published_at, f.*
FROM core.reporting_ad_effective_batch e JOIN core.reporting_ad_daily f USING (batch_id);

CREATE VIEW mart.reporting_ad_effective_drift AS
SELECT count(*) AS drift_count
FROM core.reporting_ad_expected_batch x
FULL JOIN core.reporting_ad_effective_batch e USING (dataset, source_account, scope_key)
WHERE (e.batch_id,e.published_at) IS DISTINCT FROM (x.batch_id,x.published_at);

-- Default privileges can vary between installations. Only expose the two mart views.
REVOKE ALL ON core.reporting_ad_effective_batch, core.reporting_ad_expected_batch,
    mart.reporting_ad_daily_v2, mart.reporting_ad_effective_drift FROM PUBLIC;
DO $$
DECLARE
    grantee name;
BEGIN
    FOR grantee IN SELECT rolname FROM pg_catalog.pg_roles
        WHERE rolname IN ('yfn_collector','yfn_reader','yfn_data_viewer','hermes_reader')
    LOOP
        EXECUTE format('REVOKE ALL ON core.reporting_ad_effective_batch, core.reporting_ad_expected_batch,
            mart.reporting_ad_daily_v2, mart.reporting_ad_effective_drift FROM %I', grantee);
        IF grantee <> 'yfn_collector' THEN
            EXECUTE format('GRANT SELECT ON mart.reporting_ad_daily_v2, mart.reporting_ad_effective_drift TO %I', grantee);
        END IF;
    END LOOP;
END;
$$;
COMMIT;
