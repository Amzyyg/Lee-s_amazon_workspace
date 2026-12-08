-- Collection health read model: one metadata-only mart view over the ERP collection catalog and its LATEST attempt
-- per exact (dataset = interface, source_account, scope_key), plus the current publish pointer and the projection
-- state of that latest batch.
--
-- Why a view: the read-only reader role (database/access/hermes_reader.sql) has no raw/core/ops grants, so the ERP
-- collector's own attempt table raw.collection_batch was unreadable and collection health could only report published
-- evidence. This view is owned by the migration role and exposes only non-sensitive attempt metadata, so yfn_reader
-- needs SELECT on this one mart object and NOTHING on raw/core. No raw scope JSON, no response payload, no request
-- fields, no credential column and no error body (only error_code) is exposed.
--
-- Schema evidence (read-only, not modified here):
--   0001_three_layers.sql  raw.collection_batch(batch_id, dataset, source_account, scope_key, market_id,
--                          business_date, status in running/captured/published/failed, started_at, finished_at,
--                          page_count, row_count, error_code)
--   0002_per_interface_raw.sql  raw.interface_catalog(interface_code, interface_name, endpoint, dataset,
--                          raw_table_name, update_policy) and raw.current_batch(the current publish pointer)
--   0003_reporting_projections.sql  core.reporting_batch(batch_id, projected_at, row_count, warnings text[])
--
-- Grain and honesty rules:
--   * one row per catalog interface x published-or-attempted scope; an interface with no attempt at all still yields
--     ONE row with NULL scope columns, so a never-run interface is visible as "unknown" instead of disappearing;
--   * the LATEST attempt per scope is chosen by started_at then batch_id, INDEPENDENT of status, so a newer failure is
--     never hidden behind an older publication (latest_status='failed' next to published_batch_id of an older batch);
--   * 'captured' and 'running' stay distinct from 'published': latest_is_published is true only when the latest batch
--     itself is the published pointer with status 'published';
--   * projection evidence is reported only when core.reporting_batch actually has a row for that batch
--     (projected_at, projected_row_count, projection_warning_count) - a dataset that is not projected has NULLs and is
--     never read as a failed projection;
--   * no completeness, cadence, expected scope or task count is inferred anywhere; those need the scheduler evidence.
--
-- This file is applied once, manually, by an authorised deployment step. It is not executed by the API or a collector,
-- it does not touch core.schema_version (no replay depends on it) and it adds no raw/core privilege.
BEGIN;
SET LOCAL lock_timeout = '10s';
-- The view is a metadata-only read model; a finite statement budget keeps a pathological catalog/bloat case from
-- holding the deployment transaction open indefinitely. It is not an application query setting.
SET LOCAL statement_timeout = '30s';

DO $$
BEGIN
    IF to_regclass('raw.collection_batch') IS NULL OR to_regclass('raw.interface_catalog') IS NULL
       OR to_regclass('raw.current_batch') IS NULL OR to_regclass('core.reporting_batch') IS NULL THEN
        RAISE EXCEPTION 'Expected raw.collection_batch, raw.interface_catalog, raw.current_batch and core.reporting_batch before 0034';
    END IF;
    IF to_regclass('mart.collection_health_interface') IS NOT NULL THEN
        RAISE EXCEPTION '0034 was already applied';
    END IF;
END $$;

CREATE VIEW mart.collection_health_interface AS
WITH latest AS (
    -- Newest attempt per exact scope, whatever its status: the newest failure must stay visible.
    SELECT DISTINCT ON (b.dataset, b.source_account, b.scope_key)
           b.dataset, b.source_account, b.scope_key, b.batch_id, b.market_id, b.business_date, b.status,
           b.started_at, b.finished_at, b.page_count, b.row_count, b.error_code
    FROM raw.collection_batch b
    ORDER BY b.dataset, b.source_account, b.scope_key, b.started_at DESC, b.batch_id DESC
),
pointer AS (
    -- The published pointer per scope; 'published' is enforced by raw.current_batch's own CHECK.
    SELECT p.dataset, p.source_account, p.scope_key, p.batch_id, p.published_at
    FROM raw.current_batch p
    WHERE p.status = 'published'
)
SELECT c.interface_code,
       c.interface_name,
       c.dataset,
       c.update_policy,
       l.source_account,
       l.scope_key,
       l.market_id,
       l.business_date,
       l.batch_id        AS latest_batch_id,
       l.status          AS latest_status,
       l.started_at      AS latest_started_at,
       l.finished_at     AS latest_finished_at,
       l.page_count      AS latest_page_count,
       l.row_count       AS latest_row_count,
       l.error_code      AS latest_error_code,
       p.batch_id        AS published_batch_id,
       p.published_at,
       (l.batch_id IS NOT NULL AND l.status = 'published' AND p.batch_id IS NOT NULL AND p.batch_id = l.batch_id)
                         AS latest_is_published,
       rb.projected_at,
       rb.row_count      AS projected_row_count,
       CASE WHEN rb.batch_id IS NULL THEN NULL
            ELSE COALESCE(array_length(rb.warnings, 1), 0) END AS projection_warning_count
FROM raw.interface_catalog c
LEFT JOIN latest l
       ON l.dataset = c.dataset
LEFT JOIN pointer p
       ON p.dataset = l.dataset
      AND p.source_account = l.source_account
      AND p.scope_key = l.scope_key
LEFT JOIN core.reporting_batch rb
       ON rb.batch_id = l.batch_id;

COMMENT ON VIEW mart.collection_health_interface IS
 'Read-only collection health metadata: one row per catalog interface x scope with the LATEST attempt (any status) of
  that scope, the current publish pointer and the projection state of that latest batch. No payload, request, scope
  JSON, credential or error message is exposed; no completeness, cadence or task count is inferred.';

COMMENT ON COLUMN mart.collection_health_interface.latest_status IS
 'Status of the newest attempt of this scope: running | captured | published | failed. Independent of the pointer, so a
  newer failure is never hidden behind an older publication.';
COMMENT ON COLUMN mart.collection_health_interface.latest_is_published IS
 'True only when the newest attempt of this scope is itself the current published pointer.';
COMMENT ON COLUMN mart.collection_health_interface.projection_warning_count IS
 'Warning count of the projection record of the latest batch. NULL when that batch has no projection record at all, so
  "not projected" can never be misread as "projected without warnings".';

-- The one new privilege: the existing read-only role may read this metadata view. No raw/core grant is added and the
-- reader keeps its explicit 30-object allowlist discipline (this view is granted here, not by a default privilege).
GRANT SELECT ON mart.collection_health_interface TO yfn_reader;

COMMIT;
