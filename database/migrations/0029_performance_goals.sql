-- Performance / revenue goals: monthly CNY target cells per stable internal person, period-specific membership,
-- explicit historical sales identity claims, explicit future-target transfers and an append-only audit.
--
-- This migration only adds application configuration/history tables in the `ops` schema. It does not touch
-- raw/core/mart data, does not create or rewrite a business fact, does not change core.schema_version and does not
-- modify any earlier migration. Actuals are read from the existing mart.reporting_sales_daily / mart.exchange_rates /
-- mart.reporting_coverage views through the reader role; nothing is copied into these tables.
--
-- Storage rules:
--   * The monthly cell (year, month, person) is the ONLY stored numeric truth. Quarter/year totals are derived on read.
--   * sales_target / profit_target NULL means "not filled yet"; numeric 0 is a real zero target. Both are nonnegative
--     CNY with at most 2 decimals. Negative actual profit is a fact of mart.reporting_sales_daily, never a target.
--   * A person row is never deleted. A year plan row is never deleted: removing someone from a year empties
--     `months`, which keeps the row (and its revision history) readable.
--   * A target row is never deleted. A transfer marks the source row state='transferred' (original amounts stay as
--     evidence) and writes the same amounts to the destination; reads only use active rows of participating months.
--   * Source identity claims are person + (source_account, historical owner name) + inclusive month window. Two
--     people claiming the same identity in the same month is rejected by the API, which serializes every claim write of
--     one exact (source_account, owner_name) with a transaction-scoped PostgreSQL advisory lock before its overlap
--     read (see backend/Modules/PerformanceGoalStore.cs). The unique index below only stops the same person from
--     starting the same identity twice at the same month: it is NOT a cross-person overlap safeguard.
--
-- Access (least privilege, following the existing ops writer/reader split):
--   yfn_ops_app  SELECT, INSERT, UPDATE on person / source_identity / plan / target
--                SELECT, INSERT on transfer and audit (no UPDATE/DELETE on either: transfers and audit are immutable)
--                USAGE on the audit identity sequence
--   yfn_collector  nothing (no collection path reads or writes goals)
--   yfn_reader     nothing (the reader stays a pure mart reader; no new reader write and no ops read)
-- Apply once with yfn_admin during a coordinated activation step. It is NOT executed by the API, by a collection or
-- by the repository build; the endpoints answer 503 with a reason while these tables are absent.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('ops.performance_goal_person') IS NOT NULL THEN
        RAISE EXCEPTION '0029 was already applied';
    END IF;
END $$;

CREATE TABLE ops.performance_goal_person (
    person_id    text PRIMARY KEY CHECK (person_id ~ '^pgp_[0-9a-f]{32}$'),
    display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 80),
    state        text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'inactive')),
    revision     bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ops.performance_goal_person IS
 'Stable internal goal person identity. The display name is a label only (renaming never re-attributes a historical fact); state=inactive only removes the person from the add-picker and never deletes or reassigns any goal, membership or audit row.';
COMMENT ON COLUMN ops.performance_goal_person.revision IS
 'Directory revision: bumped by rename, state change and source-identity add/end. Sent back on the next directory write and checked for lost updates (409 staleRevision).';

CREATE TABLE ops.performance_goal_source_identity (
    mapping_id     text PRIMARY KEY CHECK (mapping_id ~ '^pgi_[0-9a-f]{32}$'),
    person_id      text NOT NULL REFERENCES ops.performance_goal_person (person_id),
    source_account text NOT NULL CHECK (length(btrim(source_account)) BETWEEN 1 AND 200),
    owner_name     text NOT NULL CHECK (length(btrim(owner_name)) BETWEEN 1 AND 200),
    from_month     date NOT NULL CHECK (from_month = date_trunc('month', from_month)::date),
    to_month       date CHECK (to_month IS NULL
                               OR (to_month = date_trunc('month', to_month)::date AND to_month >= from_month)),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ops.performance_goal_source_identity IS
 'Explicit, exact claim of one historical sales identity (source account + published owner name on the business-day sales fact) for one stable person over an inclusive business-month window. This is not a display-name match: no fuzzy, case-insensitive or current-Listing substitution happens anywhere, and ending a claim is an inclusive to_month update, never a delete.';
CREATE INDEX performance_goal_source_identity_claim
    ON ops.performance_goal_source_identity (source_account, owner_name, from_month);
CREATE UNIQUE INDEX performance_goal_source_identity_person_start
    ON ops.performance_goal_source_identity (person_id, source_account, owner_name, from_month);
COMMENT ON INDEX ops.performance_goal_source_identity_person_start IS
 'Per-person duplicate guard only: it prevents one person from starting the same identity twice at the same month. Cross-person overlap of one (source_account, owner_name) month window is rejected by the API under a transaction-scoped advisory lock keyed by that exact identity, not by this index.';

CREATE TABLE ops.performance_goal_plan (
    year       integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
    person_id  text NOT NULL REFERENCES ops.performance_goal_person (person_id),
    months     smallint[] NOT NULL DEFAULT '{}'::smallint[]
               CHECK (months <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]),
    revision   bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (year, person_id)
);
COMMENT ON TABLE ops.performance_goal_plan IS
 'One row per (year, person): the participating business months of that year and the plan revision. Empty months means the person is not a member of that year; the row is kept so historical revisions and the monthly target rows of earlier periods remain readable and are never deleted or reassigned.';
COMMENT ON COLUMN ops.performance_goal_plan.revision IS
 'Plan revision for this person and year: bumped by roster changes, every accepted target save and every transfer that touches this row. A write with a stale revision is rejected with 409 staleRevision and the current revision.';

CREATE TABLE ops.performance_goal_target (
    target_id                text PRIMARY KEY CHECK (target_id ~ '^pgt_[0-9a-f]{32}$'),
    year                     integer NOT NULL,
    month                    smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
    person_id                text NOT NULL,
    sales_target             numeric(18,2) CHECK (sales_target IS NULL OR sales_target >= 0),
    profit_target            numeric(18,2) CHECK (profit_target IS NULL OR profit_target >= 0),
    state                    text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'transferred')),
    transfer_id              text,
    transferred_to_person_id text,
    created_at               timestamptz NOT NULL DEFAULT now(),
    updated_at               timestamptz NOT NULL DEFAULT now(),
    UNIQUE (year, month, person_id),
    FOREIGN KEY (year, person_id) REFERENCES ops.performance_goal_plan (year, person_id),
    CHECK ((state = 'active' AND transfer_id IS NULL AND transferred_to_person_id IS NULL)
        OR (state = 'transferred' AND transfer_id IS NOT NULL AND transferred_to_person_id IS NOT NULL))
);
COMMENT ON TABLE ops.performance_goal_target IS
 'Monthly CNY goal cell: the sole stored numeric truth. NULL means not filled yet, 0 is an explicit zero target. A transferred row keeps the original amounts, state=transferred, the transfer id and the destination person as evidence; every aggregate reads only state=active cells of participating months, so a transferred team target is never counted twice.';
COMMENT ON COLUMN ops.performance_goal_target.sales_target IS
 'Sales revenue goal in CNY for that business month. Nonnegative, 2 decimals. Never a converted or prorated figure: the month boundary is the only proration rule.';
COMMENT ON COLUMN ops.performance_goal_target.profit_target IS
 'Net gross profit goal in CNY for that business month. Nonnegative: a negative actual profit is a fact, not a target.';

CREATE TABLE ops.performance_goal_transfer (
    transfer_id    text PRIMARY KEY CHECK (transfer_id ~ '^pgx_[0-9a-f]{32}$'),
    year           integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
    from_person_id text NOT NULL,
    to_person_id   text NOT NULL,
    from_month     date NOT NULL CHECK (from_month = date_trunc('month', from_month)::date),
    through_month  date NOT NULL CHECK (through_month = date_trunc('month', through_month)::date),
    reason         text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    actor          text NOT NULL CHECK (actor = 'local-preview'),
    cells          jsonb NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    CHECK (from_person_id <> to_person_id),
    CHECK (through_month >= from_month),
    CHECK (date_trunc('year', from_month) = date_trunc('year', through_month))
);
COMMENT ON TABLE ops.performance_goal_transfer IS
 'One explicit transfer of unstarted future monthly targets between two stable people inside one calendar year (annual rosters are independent, so a transfer never spans years). cells keeps the original monthly amounts as evidence; the source target rows are additionally marked transferred and the source membership loses exactly the transferred months.';
COMMENT ON COLUMN ops.performance_goal_transfer.actor IS
 'Always local-preview: this preview API has no authenticated user, so no real person is claimed as the author.';

CREATE TABLE ops.performance_goal_audit (
    audit_id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at       timestamptz NOT NULL DEFAULT now(),
    actor             text NOT NULL CHECK (actor = 'local-preview'),
    action            text NOT NULL CHECK (action IN (
                          'personCreated', 'personUpdated', 'sourceIdentityAdded', 'sourceIdentityEnded',
                          'rosterChanged', 'targetsSaved', 'transferOut', 'transferIn')),
    year              integer CHECK (year IS NULL OR year BETWEEN 2000 AND 2100),
    month             smallint CHECK (month IS NULL OR month BETWEEN 1 AND 12),
    person_id         text,
    related_person_id text,
    revision          bigint CHECK (revision IS NULL OR revision >= 1),
    reason            text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    before            jsonb,
    after             jsonb
);
COMMENT ON TABLE ops.performance_goal_audit IS
 'APPEND-ONLY audit of every goal, membership and transfer change: timestamp, actor=local-preview, action, year/person/month context, the resulting revision, the mandatory reason and the before/after month amounts. The API role has SELECT and INSERT only; there is no UPDATE or DELETE path in the API or the grant. It records target decisions only: published source actuals can change independently of this audit and are never rewritten here.';
CREATE INDEX performance_goal_audit_year_time
    ON ops.performance_goal_audit (year, occurred_at DESC, audit_id DESC);
CREATE INDEX performance_goal_audit_person_time
    ON ops.performance_goal_audit (person_id, occurred_at DESC, audit_id DESC);

GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_person TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_source_identity TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_plan TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_target TO yfn_ops_app;
GRANT SELECT, INSERT ON ops.performance_goal_transfer TO yfn_ops_app;
GRANT SELECT, INSERT ON ops.performance_goal_audit TO yfn_ops_app;
GRANT USAGE ON SEQUENCE ops.performance_goal_audit_audit_id_seq TO yfn_ops_app;

COMMIT;
