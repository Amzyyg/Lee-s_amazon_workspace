-- User-uploaded finance allocations only. Apply once with yfn_admin after explicit activation authorization.
-- No ERP/collector changes, no startup DDL, no changes to prior migrations or schema_version.
BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TABLE ops.sales_personnel_settings (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    target_group text NOT NULL CHECK (length(btrim(target_group)) BETWEEN 1 AND 200),
    known_operators text[] NOT NULL DEFAULT '{}',
    selected_operators text[] NOT NULL DEFAULT '{}',
    pending_operators text[] NOT NULL DEFAULT '{}',
    CHECK (selected_operators <@ known_operators AND pending_operators <@ known_operators)
);
INSERT INTO ops.sales_personnel_settings(target_group) VALUES ('旭球三组');

CREATE TABLE raw.sales_personnel_import (
    import_id text PRIMARY KEY,
    file_name text NOT NULL,
    workbook bytea NOT NULL,
    sheet_name text NOT NULL,
    header_row integer NOT NULL CHECK (header_row >= 1),
    columns jsonb NOT NULL CHECK (jsonb_typeof(columns) = 'array'),
    mapping jsonb NOT NULL CHECK (jsonb_typeof(mapping) = 'object'),
    target_group text NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE raw.sales_personnel_import IS 'Immutable original XLSX and selected sheet/mapping; non-target groups remain only in this raw evidence, never in the allocation dataset.';

CREATE TABLE core.sales_personnel_row (
    row_id text PRIMARY KEY,
    import_id text NOT NULL REFERENCES raw.sales_personnel_import(import_id),
    source_row integer CHECK (source_row > 0),
    month date NOT NULL CHECK (extract(day FROM month) = 1),
    sequence_value text NOT NULL,
    sort_sequence numeric,
    sku text NOT NULL,
    asin text NOT NULL,
    parent_asin text NOT NULL,
    shop text NOT NULL,
    site text NOT NULL,
    operator_name text NOT NULL,
    operator_group text NOT NULL,
    cells jsonb NOT NULL CHECK (jsonb_typeof(cells) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(import_id, source_row)
);
CREATE INDEX sales_personnel_month_group ON core.sales_personnel_row(operator_group, month);
CREATE VIEW mart.sales_personnel_row AS
 SELECT row_id, import_id, source_row, month, sequence_value, sort_sequence,
        sku, asin, parent_asin, shop, site, operator_name, operator_group, cells, created_at, updated_at
 FROM core.sales_personnel_row;

CREATE TABLE ops.sales_personnel_audit (
    audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    revision bigint NOT NULL UNIQUE,
    actor text NOT NULL,
    action text NOT NULL,
    before_data jsonb,
    after_data jsonb,
    occurred_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ops.sales_personnel_audit IS 'Append-only evidence committed atomically with each settings/import/edit/delete mutation. Actor denotes preview mode, not a named authenticated person.';

REVOKE ALL ON ops.sales_personnel_settings, raw.sales_personnel_import,
 core.sales_personnel_row, mart.sales_personnel_row, ops.sales_personnel_audit FROM PUBLIC;
GRANT USAGE ON SCHEMA raw, core, mart TO yfn_ops_app;
GRANT SELECT, UPDATE ON ops.sales_personnel_settings TO yfn_ops_app;
GRANT SELECT, INSERT ON raw.sales_personnel_import TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON core.sales_personnel_row TO yfn_ops_app;
GRANT SELECT ON mart.sales_personnel_row TO yfn_ops_app;
GRANT INSERT ON ops.sales_personnel_audit TO yfn_ops_app;
GRANT USAGE ON SEQUENCE ops.sales_personnel_audit_audit_id_seq TO yfn_ops_app;
-- No collector privileges. Reader has no writes or raw/ops access.
GRANT SELECT ON mart.sales_personnel_row TO yfn_reader;
COMMIT;
