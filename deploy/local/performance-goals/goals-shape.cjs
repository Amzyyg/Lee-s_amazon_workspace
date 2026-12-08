'use strict';

// Expected shape of the six ops.performance_goal_* objects created by database/migrations/0029_performance_goals.sql,
// and the checks that compare a real database reading against it. Nothing here connects to anything: it is imported by
// the step scripts, which the parent runs one at a time.

const TABLES = ['person', 'source_identity', 'plan', 'target', 'transfer', 'audit'];
const TABLE_NAMES = {
    person: 'performance_goal_person',
    source_identity: 'performance_goal_source_identity',
    plan: 'performance_goal_plan',
    target: 'performance_goal_target',
    transfer: 'performance_goal_transfer',
    audit: 'performance_goal_audit',
};
const SEQUENCE_NAME = 'performance_goal_audit_audit_id_seq';

// name, information_schema data_type, udt_name, nullable
const COLUMNS = {
    person: [
        ['person_id', 'text', 'text', 'NO'],
        ['display_name', 'text', 'text', 'NO'],
        ['state', 'text', 'text', 'NO'],
        ['revision', 'bigint', 'int8', 'NO'],
        ['created_at', 'timestamp with time zone', 'timestamptz', 'NO'],
        ['updated_at', 'timestamp with time zone', 'timestamptz', 'NO'],
    ],
    source_identity: [
        ['mapping_id', 'text', 'text', 'NO'],
        ['person_id', 'text', 'text', 'NO'],
        ['source_account', 'text', 'text', 'NO'],
        ['owner_name', 'text', 'text', 'NO'],
        ['from_month', 'date', 'date', 'NO'],
        ['to_month', 'date', 'date', 'YES'],
        ['created_at', 'timestamp with time zone', 'timestamptz', 'NO'],
        ['updated_at', 'timestamp with time zone', 'timestamptz', 'NO'],
    ],
    plan: [
        ['year', 'integer', 'int4', 'NO'],
        ['person_id', 'text', 'text', 'NO'],
        ['months', 'ARRAY', '_int2', 'NO'],
        ['revision', 'bigint', 'int8', 'NO'],
        ['created_at', 'timestamp with time zone', 'timestamptz', 'NO'],
        ['updated_at', 'timestamp with time zone', 'timestamptz', 'NO'],
    ],
    target: [
        ['target_id', 'text', 'text', 'NO'],
        ['year', 'integer', 'int4', 'NO'],
        ['month', 'smallint', 'int2', 'NO'],
        ['person_id', 'text', 'text', 'NO'],
        ['sales_target', 'numeric', 'numeric', 'YES'],
        ['profit_target', 'numeric', 'numeric', 'YES'],
        ['state', 'text', 'text', 'NO'],
        ['transfer_id', 'text', 'text', 'YES'],
        ['transferred_to_person_id', 'text', 'text', 'YES'],
        ['created_at', 'timestamp with time zone', 'timestamptz', 'NO'],
        ['updated_at', 'timestamp with time zone', 'timestamptz', 'NO'],
    ],
    transfer: [
        ['transfer_id', 'text', 'text', 'NO'],
        ['year', 'integer', 'int4', 'NO'],
        ['from_person_id', 'text', 'text', 'NO'],
        ['to_person_id', 'text', 'text', 'NO'],
        ['from_month', 'date', 'date', 'NO'],
        ['through_month', 'date', 'date', 'NO'],
        ['reason', 'text', 'text', 'NO'],
        ['actor', 'text', 'text', 'NO'],
        ['cells', 'jsonb', 'jsonb', 'NO'],
        ['created_at', 'timestamp with time zone', 'timestamptz', 'NO'],
    ],
    audit: [
        ['audit_id', 'bigint', 'int8', 'NO'],
        ['occurred_at', 'timestamp with time zone', 'timestamptz', 'NO'],
        ['actor', 'text', 'text', 'NO'],
        ['action', 'text', 'text', 'NO'],
        ['year', 'integer', 'int4', 'YES'],
        ['month', 'smallint', 'int2', 'YES'],
        ['person_id', 'text', 'text', 'YES'],
        ['related_person_id', 'text', 'text', 'YES'],
        ['revision', 'bigint', 'int8', 'YES'],
        ['reason', 'text', 'text', 'NO'],
        ['before', 'jsonb', 'jsonb', 'YES'],
        ['after', 'jsonb', 'jsonb', 'YES'],
    ],
};

// contype counts: p = primary key, u = unique, f = foreign key, c = check. Transfer has no foreign key on purpose
// (its two person ids are evidence of a transfer, not an ownership relation).
const CONSTRAINT_COUNTS = {
    person: { p: 1, c: 4 },
    source_identity: { p: 1, f: 1, c: 5 },
    plan: { p: 1, f: 1, c: 3 },
    target: { p: 1, u: 1, f: 1, c: 6 },
    transfer: { p: 1, c: 9 },
    audit: { p: 1, c: 6 },
};

// Substrings that must appear somewhere in that table's constraint definitions. PostgreSQL reprints expressions, so
// only stable fragments are used: BETWEEN is rewritten into >= / <= comparisons and date_trunc keeps its type casts.
const CONSTRAINT_FRAGMENTS = {
    person: ['^pgp_[0-9a-f]{32}$', 'btrim(display_name)', 'revision >= 1', "'active'::text", "'inactive'::text"],
    source_identity: ['^pgi_[0-9a-f]{32}$', 'btrim(source_account)', 'btrim(owner_name)', 'to_month >= from_month',
        "date_trunc('month'"],
    plan: ['year >= 2000', 'year <= 2100', 'months <@', 'revision >= 1'],
    target: ['^pgt_[0-9a-f]{32}$', 'month >= 1', 'month <= 12',
        "'transferred'::text", 'transfer_id IS NOT NULL', 'UNIQUE (year, month, person_id)'],
    transfer: ['^pgx_[0-9a-f]{32}$', 'btrim(reason)', "actor = 'local-preview'::text",
        'from_person_id <> to_person_id', 'through_month >= from_month', "date_trunc('year'"],
    audit: ["actor = 'local-preview'::text", "'personCreated'::text", "'transferIn'::text", 'btrim(reason)',
        'revision >= 1', 'month >= 1'],
};

// The two numeric target amounts cannot be checked with a plain substring: PostgreSQL reprints a comparison of a numeric
// column against the integer literal 0 with a version-dependent numeric cast, e.g.
//   "sales_target >= (0)::numeric"   (PostgreSQL 16/17)
//   "sales_target >= 0::numeric"     (older servers)
//   "sales_target >= 0"              (oldest rendering)
// Only that cast/parenthesis spelling is normalized away. The column, the single ">=" comparison, the zero threshold
// and the NULL-allowing form are still asserted, so a missing check, ">", "<=", a negative bound, a NOT-wrapped
// comparison or a comparison on another column still fails.
const NUMERIC_ZERO_CHECKS = [
    { table: 'target', column: 'sales_target' },
    { table: 'target', column: 'profit_target' },
];

function comparisonOperatorsOf(definitions, column) {
    const pattern = new RegExp('\\b' + column + '\\s*(<>|!=|<=|>=|=|<|>)', 'g');
    const operators = [];
    let match = pattern.exec(definitions);
    while (match !== null) {
        operators.push(match[1]);
        match = pattern.exec(definitions);
    }
    return operators;
}

// One constraint definition must be exactly "column IS NULL OR column >= <zero literal>" (optional numeric cast): that
// single definition may carry only the ">=" comparison on the column and must not negate it. Definitions are compared
// one by one, so the tolerated cast spelling is the only flexibility; a definition that allows negative values fails.
function isNonnegativeZeroCheck(definitions, column) {
    const comparison = new RegExp('\\b' + column + '\\s*>=\\s*(?:\\(\\s*)?\'?0(?:\\.0+)?\'?(?:\\s*\\))?(?:::\\s*numeric)?'
        + '(?!\\s*[0-9.])');
    const nullAllowed = new RegExp('\\b' + column + '\\s+IS\\s+NULL\\b');
    const negated = new RegExp('NOT\\s*\\(*\\s*' + column + '\\s*>=');
    return String(definitions).split('\n').some((definition) => {
        const operators = comparisonOperatorsOf(definition, column);
        return operators.length === 1 && operators[0] === '>='
            && nullAllowed.test(definition) && comparison.test(definition) && !negated.test(definition);
    });
}

// Exact index-name sets per table, including the primary key index PostgreSQL creates for every table.
const INDEXES = {
    person: ['performance_goal_person_pkey'],
    source_identity: ['performance_goal_source_identity_claim', 'performance_goal_source_identity_person_start',
        'performance_goal_source_identity_pkey'],
    plan: ['performance_goal_plan_pkey'],
    target: ['performance_goal_target_pkey', 'performance_goal_target_year_month_person_id_key'],
    transfer: ['performance_goal_transfer_pkey'],
    audit: ['performance_goal_audit_pkey', 'performance_goal_audit_year_time', 'performance_goal_audit_person_time'],
};

// The least-privilege split of the migration: mutable configuration tables allow UPDATE, the transfer and audit tables
// are append-only (SELECT + INSERT only), and the reader role gets nothing at all.
const GRANTS = {
    person: { appSelect: true, appInsert: true, appUpdate: true, appDelete: false },
    source_identity: { appSelect: true, appInsert: true, appUpdate: true, appDelete: false },
    plan: { appSelect: true, appInsert: true, appUpdate: true, appDelete: false },
    target: { appSelect: true, appInsert: true, appUpdate: true, appDelete: false },
    transfer: { appSelect: true, appInsert: true, appUpdate: false, appDelete: false },
    audit: { appSelect: true, appInsert: true, appUpdate: false, appDelete: false },
};
const READER_FIELDS = ['readerSelect', 'readerInsert', 'readerUpdate', 'readerDelete'];
const COLLECTOR_FIELDS = ['collectorSelect', 'collectorInsert', 'collectorUpdate', 'collectorDelete'];

function asArray(value) {
    return Array.isArray(value) ? value : [];
}

// Compare one real database shape reading (see goals-db.cjs SHAPE_SQL) with the expected structure and permissions.
// Returns { failures, warnings }: failures block the activation, warnings are recorded but do not decide it.
function checkShape(shape, expectedOwner) {
    const failures = [];
    const warnings = [];
    if (!shape) return { failures: ['SHAPE_MISSING'], warnings };

    for (const table of TABLES) {
        const label = TABLE_NAMES[table];
        const expectedColumns = COLUMNS[table];
        const actual = asArray((shape.columns || {})[table]);
        if (actual.length === 0) {
            failures.push('COLUMNS_MISSING:' + table);
        } else {
            const actualNames = actual.map((column) => column.name);
            for (const [name, type, udt, nullable] of expectedColumns) {
                const column = actual.find((item) => item.name === name);
                if (!column) { failures.push('COLUMN_MISSING:' + table + '.' + name); continue; }
                if (column.type !== type) failures.push('COLUMN_TYPE:' + table + '.' + name + ':' + column.type);
                if (udt && column.udt !== udt) failures.push('COLUMN_UDT:' + table + '.' + name + ':' + column.udt);
                if (column.nullable !== nullable) failures.push('COLUMN_NULLABLE:' + table + '.' + name + ':' + column.nullable);
            }
            for (const name of actualNames) {
                if (!expectedColumns.some((column) => column[0] === name)) {
                    failures.push('COLUMN_UNEXPECTED:' + table + '.' + name);
                }
            }
        }

        const constraints = asArray((shape.constraints || {})[table]);
        const counts = {};
        for (const constraint of constraints) counts[constraint.type] = (counts[constraint.type] || 0) + 1;
        const expectedCounts = CONSTRAINT_COUNTS[table];
        for (const [type, count] of Object.entries(expectedCounts)) {
            if ((counts[type] || 0) !== count) {
                failures.push('CONSTRAINT_COUNT:' + table + ':' + type + ':' + (counts[type] || 0) + '/' + count);
            }
        }
        const definitions = constraints.map((constraint) => String(constraint.definition || '')).join('\n');
        for (const fragment of CONSTRAINT_FRAGMENTS[table]) {
            if (!definitions.includes(fragment)) failures.push('CONSTRAINT_FRAGMENT:' + table + ':' + fragment);
        }
        for (const check of NUMERIC_ZERO_CHECKS) {
            if (check.table !== table) continue;
            if (!isNonnegativeZeroCheck(definitions, check.column)) {
                failures.push('CONSTRAINT_FRAGMENT:' + table + ':' + check.column + ' >= 0');
            }
        }

        const indexNames = asArray((shape.indexes || {})[table]).map((index) => index.name).sort();
        const expectedIndexes = INDEXES[table].slice().sort();
        if (indexNames.join('|') !== expectedIndexes.join('|')) {
            failures.push('INDEXES:' + table + ':' + (indexNames.join(',') || 'none'));
        }

        const grants = (shape.grants || {})[table] || {};
        for (const [field, expected] of Object.entries(GRANTS[table])) {
            if (grants[field] !== expected) failures.push('GRANT:' + table + '.' + field + ':' + grants[field]);
        }
        for (const field of READER_FIELDS) {
            if (grants[field] !== false) failures.push('READER_PRIVILEGE:' + table + '.' + field + ':' + grants[field]);
        }
        // yfn_collector is not part of this module; a missing collector role is not a failure, but a granted privilege is.
        const collector = grants.collectorRoleExists === false
            ? null
            : COLLECTOR_FIELDS.filter((field) => grants[field] === true);
        if (collector === null) {
            warnings.push('COLLECTOR_ROLE_ABSENT');
        } else if (collector.length > 0) {
            warnings.push('COLLECTOR_PRIVILEGE:' + table + ':' + collector.join(','));
        }

        if (expectedOwner && (shape.owners || {})[table] !== expectedOwner) {
            failures.push('OWNER:' + table + ':' + (shape.owners || {})[table]);
        }
    }

    // numeric(18,2) CNY amounts, not float, not unconstrained numeric.
    for (const column of ['sales_target', 'profit_target']) {
        const key = 'performance_goal_target.' + column;
        const numeric = (shape.numeric || {})[key];
        if (!numeric) { failures.push('NUMERIC_MISSING:' + key); continue; }
        if (numeric.precision !== 18 || numeric.scale !== 2) {
            failures.push('NUMERIC_PRECISION:' + key + ':' + numeric.precision + ',' + numeric.scale);
        }
    }

    const sequence = shape.sequence || {};
    if (!sequence.name) failures.push('SEQUENCE_MISSING:' + SEQUENCE_NAME);
    if (sequence.appUsage !== true) failures.push('SEQUENCE_USAGE:yfn_ops_app');
    if (sequence.readerUsage !== false) failures.push('SEQUENCE_USAGE:yfn_reader');
    if (sequence.collectorUsage === true) warnings.push('SEQUENCE_USAGE:yfn_collector');
    if (expectedOwner && sequence.owner !== expectedOwner) failures.push('OWNER:sequence:' + sequence.owner);

    return { failures, warnings };
}
module.exports = {
    TABLES, TABLE_NAMES, SEQUENCE_NAME, COLUMNS, CONSTRAINT_COUNTS, CONSTRAINT_FRAGMENTS, INDEXES, GRANTS, checkShape,
    NUMERIC_ZERO_CHECKS, isNonnegativeZeroCheck,
};
