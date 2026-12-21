-- Performance goals: frozen legacy roster seed plus per-quarter roster snapshots.
--
-- This migration only adds application configuration/history tables in the `ops` schema. It does not touch
-- raw/core/mart data, creates no business fact, does not change core.schema_version and does not modify any earlier
-- migration. 0029 stays as applied; its audit action CHECK is replaced here with the same list plus the three quarter
-- roster actions.
--
-- Storage rules:
--   * ops.performance_goal_roster_seed is frozen exactly once, under one transaction snapshot, at apply time.
--     seed_year 0 holds the deduplicated primary listing owners of the current listing projection: the same
--     DISTINCT ON winner and the same first split name the API's ListingsSql selects, so a newly published owner is
--     afterwards a candidate, never an implicit roster member reached through a read.
--     Every actual plan year holds that year's planned display names - the QuarterTargets.PlannedNames set: a person
--     with any participating month, or with any active target row, of that year.
--     Exact nonreserved names are preserved as stored, including names current typing validation no longer accepts.
--     The reserved __unassigned__ bucket and empty names are never seeded.
--   * ops.performance_goal_quarter_roster holds one row per (year, quarter) and represents the whole local snapshot,
--     including an empty roster. revision starts at 1 and is bumped once per effective membership change; a target-only
--     save leaves it and every plan revision untouched. Both name arrays are disjoint and stored ordinal-sorted
--     without duplicates, enforced by the predicate below rather than by a write-time rewrite.
--
-- Access (least privilege, following the existing ops writer split):
--   yfn_ops_app  SELECT on the frozen seed (it has no write path at all)
--                SELECT, INSERT, UPDATE on the quarter roster
--   yfn_collector nothing (no collection path reads or writes goals)
--   yfn_reader     nothing (the reader stays a pure mart reader)
-- Apply once with yfn_admin during a coordinated activation step. It is NOT executed by the API, by a collection or by
-- the repository build.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '10s';

DO $preflight$
BEGIN
    IF to_regclass('ops.performance_goal_roster_seed') IS NOT NULL
       OR to_regclass('ops.performance_goal_quarter_roster') IS NOT NULL THEN
        RAISE EXCEPTION '0041 was already applied';
    END IF;
    IF to_regclass('ops.performance_goal_person') IS NULL OR to_regclass('ops.performance_goal_plan') IS NULL
       OR to_regclass('ops.performance_goal_target') IS NULL OR to_regclass('ops.performance_goal_audit') IS NULL
       OR to_regclass('mart.listings') IS NULL THEN
        RAISE EXCEPTION 'Expected the performance goal and listing tables of migrations 0002 and 0029';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                   WHERE conrelid = 'ops.performance_goal_audit'::regclass
                     AND conname = 'performance_goal_audit_action_check') THEN
        RAISE EXCEPTION 'Expected constraint performance_goal_audit_action_check on ops.performance_goal_audit';
    END IF;
END
$preflight$;

-- Whether a name array is already the ordinal-sorted duplicate-free form the roster stores. The API normalizes before
-- writing; this predicate makes an unnormalized row impossible to persist instead of silently rewriting it.
CREATE FUNCTION ops.performance_goal_quarter_names_ordinal(names text[])
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT names = (
        SELECT coalesce(array_agg(name ORDER BY name COLLATE "C"), '{}'::text[])
        FROM (SELECT DISTINCT n.name FROM unnest(names) AS n (name) WHERE n.name IS NOT NULL) AS sorted)
$$;
COMMENT ON FUNCTION ops.performance_goal_quarter_names_ordinal(text[]) IS
 'True when the array is the ordinal (COLLATE "C") sorted, duplicate-free form without NULL elements that a quarter roster always stores.';

CREATE TABLE ops.performance_goal_roster_seed (
    seed_year     integer NOT NULL CHECK (seed_year BETWEEN 0 AND 2100),
    operator_name text NOT NULL CHECK (length(operator_name) > 0),
    PRIMARY KEY (seed_year, operator_name)
);
COMMENT ON TABLE ops.performance_goal_roster_seed IS
 'Frozen legacy performance roster, written once by migration 0041 and never again: seed_year 0 is the deduplicated primary listing owner set, every other seed_year is that plan year''s planned display names. Reads treat these names as the inherited baseline; an owner published after the snapshot is a candidate instead.';
COMMENT ON COLUMN ops.performance_goal_roster_seed.operator_name IS
 'Exact operator key: the primary listing owner name or the display name as originally stored. Kept verbatim even when current validation would no longer accept it, so a legacy entry can still be removed by its exact key.';

CREATE TABLE ops.performance_goal_quarter_roster (
    year          integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
    quarter       smallint NOT NULL CHECK (quarter BETWEEN 1 AND 4),
    revision      bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
    active_names  text[] NOT NULL CHECK (ops.performance_goal_quarter_names_ordinal(active_names)),
    removed_names text[] NOT NULL CHECK (ops.performance_goal_quarter_names_ordinal(removed_names)),
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (year, quarter),
    CHECK (NOT (active_names && removed_names))
);
COMMENT ON TABLE ops.performance_goal_quarter_roster IS
 'One saved local quarter roster snapshot: the complete active and removed name set of (year, quarter), including an empty one. A quarter without a row still follows its nearest saved predecessor or the frozen seed; the first effective save pins this quarter to its own row, which later saves to an ancestor cannot change.';
COMMENT ON COLUMN ops.performance_goal_quarter_roster.revision IS
 'Local roster revision of the quarter, starting at 1 for the first materialization and bumped once per effective membership change. A target-only save keeps it, so plan revisions stay the conflict token for targets.';
COMMENT ON COLUMN ops.performance_goal_quarter_roster.active_names IS
 'Active roster members of the quarter, ordinal-sorted and duplicate-free. A member with no listing stays active; the removal set is what excludes a name.';
COMMENT ON COLUMN ops.performance_goal_quarter_roster.removed_names IS
 'Names removed from the quarter, ordinal-sorted and duplicate-free and disjoint from active_names. A removed name keeps its removed entry even after its last listing disappears, and restoring it moves it back to active_names.';

-- Frozen legacy seed, both halves read under the single transaction snapshot declared above.
-- seed_year 0: the ListingsSql winner per (source_account, market_id, listing_id) and its first nonempty split name.
INSERT INTO ops.performance_goal_roster_seed (seed_year, operator_name)
WITH current_listings AS (
    SELECT DISTINCT ON (l.source_account, l.market_id, l.listing_id)
        (SELECT btrim(t.name)
         FROM regexp_split_to_table(coalesce(l.sales_manager, ''), '[,，、;；/]+') WITH ORDINALITY AS t(name, ord)
         WHERE nullif(btrim(t.name), '') IS NOT NULL ORDER BY t.ord LIMIT 1) AS owner_name
    FROM mart.listings l
    ORDER BY l.source_account, l.market_id, l.listing_id, l.published_at DESC NULLS LAST, l.batch_id DESC, l.row_no ASC
)
SELECT DISTINCT 0, owner_name
FROM current_listings
WHERE owner_name IS NOT NULL AND owner_name <> '__unassigned__';

-- Every actual plan year: its QuarterTargets.PlannedNames set, meaning a person row with any participating month or
-- with any active target row of that year. Duplicate display names collapse to one key, and the reserved bucket is out.
INSERT INTO ops.performance_goal_roster_seed (seed_year, operator_name)
SELECT p.year, pe.display_name
FROM ops.performance_goal_plan p
JOIN ops.performance_goal_person pe ON pe.person_id = p.person_id
WHERE pe.display_name <> '__unassigned__'
  AND (cardinality(p.months) > 0
       OR EXISTS (SELECT 1 FROM ops.performance_goal_target t
                  WHERE t.year = p.year AND t.person_id = p.person_id AND t.state = 'active'))
GROUP BY p.year, pe.display_name;

-- Admit the three quarter roster actions while keeping every existing action and action check name.
ALTER TABLE ops.performance_goal_audit DROP CONSTRAINT performance_goal_audit_action_check;
ALTER TABLE ops.performance_goal_audit ADD CONSTRAINT performance_goal_audit_action_check
    CHECK (action IN (
        'personCreated', 'personUpdated', 'sourceIdentityAdded', 'sourceIdentityEnded',
        'rosterChanged', 'targetsSaved', 'transferOut', 'transferIn',
        'quarterRosterAdded', 'quarterRosterRemoved', 'quarterRosterRestored'));

GRANT SELECT ON ops.performance_goal_roster_seed TO yfn_ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_quarter_roster TO yfn_ops_app;
REVOKE ALL ON FUNCTION ops.performance_goal_quarter_names_ordinal(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.performance_goal_quarter_names_ordinal(text[]) TO yfn_ops_app;

COMMIT;
