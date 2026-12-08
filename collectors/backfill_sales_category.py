"""Backfill the published 072 category onto existing sales facts, page by page.

Runs as a bounded Qinglong maintenance task and never makes an ERP request. It is deliberately narrow: it
writes only core.reporting_sales_daily.category, only for facts of a batch that is currently published, and
only when that batch's own raw page carries a non-blank string category for that very record. Nothing is
deleted, no amount or metric is written, and re-running is a no-op.

Why page-wise: the first attempt joined every fact to its raw payload row by row, so 75,305 current facts
over 496 batches meant one JSON path lookup per fact over the whole 072 raw volume; that timed out. Here
each page payload is expanded once with WITH ORDINALITY into (batch_id, page_no, row_no, asin, category)
and joined to the fact primary key, so the work is proportional to pages, not to facts multiplied by pages.

Row alignment: project_one() enumerates the records with start=1 and stores that value as row_no, so the
fact row_no is the 1-based position, i.e. WITH ORDINALITY itself (raw_path uses the 0-based array index).
The update therefore matches on r.ordinality and additionally requires the ASIN to be equal with a
null-safe comparison, so a row-number mistake could only leave a row unset, never mislabel it.

Eligibility, not "NULL category": a batch is a candidate only when at least one of its facts is still NULL
AND the raw record at that position carries a usable non-blank string category. A batch whose raw pages
simply have no category is therefore finished, not pending - otherwise the backlog counter could never
reach zero. Because a batch with work may sit far behind a run of finished batches, the scan is bounded
by --scan and driven by a small persisted cursor that walks forward and wraps, like the projector's.
"""
import argparse
import io
import json
import sys
from pathlib import Path

STATEMENT_NAME = '0001_sales_category_072.sql'
# The statement lives in one file only: next to the task scripts on the server, or in database/backfills/ here.
STATEMENT_CANDIDATES = (Path(__file__).resolve().with_name(STATEMENT_NAME),
                        Path(__file__).resolve().parent.parent / 'database' / 'backfills' / STATEMENT_NAME)
MARK_START = '-- >>> backfill-statement'
MARK_END = '-- <<< backfill-statement'
PLACEHOLDER = '__BATCH__'
# The projector's lock key: while a projection pass runs, a backfill refuses to start and vice versa.
LOCK_KEY = 'yfn-reporting-project'
DEFAULT_LIMIT = 20
DEFAULT_SCAN = 600
PROGRESS_FILE = 'backfill_sales_category_progress.json'

# Candidate eligibility. A batch counts only with at least one NULL fact whose own raw record holds a
# non-blank string category: the page is expanded once per scanned batch and the fact is probed by its
# primary key, so a batch with nothing to fill costs one page expansion and is then skipped for good.
ELIGIBLE_SQL = (
    'WITH window_batch AS ('
    '  SELECT c.batch_id FROM raw.current_batch c '
    '    JOIN raw.collection_batch b ON b.batch_id=c.batch_id '
    '    JOIN raw.interface_catalog i ON i.dataset=b.dataset '
    "   WHERE i.interface_code='072' AND b.status='published' AND c.batch_id>%s "
    '   ORDER BY c.batch_id LIMIT %s), '
    'eligible AS ('
    '  SELECT window_batch.batch_id FROM window_batch '
    '    JOIN raw.api_072_salesanalysis_page p ON p.batch_id=window_batch.batch_id '
    "    CROSS JOIN LATERAL jsonb_array_elements(coalesce(p.payload #> '{data,rows}','[]'::jsonb)) "
    '      WITH ORDINALITY AS r(value,ordinality) '
    "   WHERE jsonb_typeof(r.value->'category')='string' "
    "     AND btrim(coalesce(r.value->>'category',''))<>'' "
    '     AND EXISTS (SELECT 1 FROM core.reporting_sales_daily f '
    '                  WHERE f.batch_id=window_batch.batch_id AND f.page_no=p.page_no '
    '                    AND f.row_no=r.ordinality::int AND f.category IS NULL)) '
    'SELECT DISTINCT batch_id FROM eligible ORDER BY batch_id LIMIT %s')
# Informational only: how many current 072 facts still have no category, including the ones whose raw page
# carries none. That number may legitimately never reach zero, which is why eligibility drives the backlog.
FACTS_WITHOUT_CATEGORY_SQL = (
    'SELECT count(*) FROM core.reporting_sales_daily f '
    'JOIN raw.current_batch c ON c.batch_id=f.batch_id '
    'JOIN raw.collection_batch b ON b.batch_id=f.batch_id '
    'JOIN raw.interface_catalog i ON i.dataset=b.dataset '
    "WHERE i.interface_code='072' AND b.status='published' AND f.category IS NULL")
# One pass over one batch's pages; the same expansion and the same join key as the update, so the
# preflight predicts the update exactly. row_no is r.ordinality (1-based), because project_one stores the
# 1-based position of the record, not the 0-based array index that raw_path carries.
PREFLIGHT_SQL = (
    'WITH page AS (SELECT p.batch_id,p.page_no,p.payload FROM raw.api_072_salesanalysis_page p '
    '              WHERE p.batch_id=%s), '
    'expanded AS (SELECT page.page_no,r.ordinality::int AS row_no, '
    "                    jsonb_typeof(r.value->'category') AS category_type, "
    "                    btrim(coalesce(r.value->>'category','')) AS category_text, "
    "                    r.value->>'asin' AS asin "
    '               FROM page CROSS JOIN LATERAL jsonb_array_elements('
    "                    coalesce(page.payload #> '{data,rows}','[]'::jsonb)) WITH ORDINALITY AS r(value,ordinality)), "
    'fact AS (SELECT page_no,row_no,asin,category FROM core.reporting_sales_daily WHERE batch_id=%s), '
    'joined AS (SELECT expanded.page_no AS raw_page,expanded.row_no AS raw_row,expanded.asin AS raw_asin, '
    '                   expanded.category_type,expanded.category_text, '
    '                   fact.page_no AS fact_page,fact.asin AS fact_asin,fact.category AS fact_category '
    '              FROM expanded FULL JOIN fact '
    '                ON fact.page_no=expanded.page_no AND fact.row_no=expanded.row_no) '
    'SELECT (SELECT count(DISTINCT page_no) FROM page) AS pages, '
    '       (SELECT count(*) FROM expanded) AS raw_rows, '
    '       (SELECT count(*) FROM fact) AS facts, '
    '       count(*) FILTER (WHERE raw_page IS NOT NULL AND fact_page IS NULL) AS raw_rows_without_fact, '
    '       count(*) FILTER (WHERE fact_page IS NOT NULL AND raw_page IS NULL) AS facts_without_raw_row, '
    '       count(*) FILTER (WHERE fact_page IS NOT NULL AND fact_category IS NOT NULL) AS facts_already_set, '
    '       count(*) FILTER (WHERE fact_page IS NOT NULL AND fact_category IS NULL '
    "                          AND category_type='string' AND category_text<>'' "
    '                          AND raw_asin IS NOT DISTINCT FROM fact_asin) AS would_update, '
    '       count(*) FILTER (WHERE fact_page IS NOT NULL AND fact_category IS NULL '
    "                          AND NOT (category_type='string' AND category_text<>'')) AS facts_without_raw_category, "
    '       count(*) FILTER (WHERE fact_page IS NOT NULL AND raw_page IS NOT NULL '
    '                          AND raw_asin IS DISTINCT FROM fact_asin) AS path_mismatches '
    '  FROM joined')


class BackfillError(Exception):
    pass


def statement_path():
    """The deployed copy next to the scripts, else the repository copy; never a silent fallback."""
    for candidate in STATEMENT_CANDIDATES:
        if candidate.is_file():
            return candidate
    raise BackfillError('STATEMENT_FILE_MISSING')


def statement_text(path=None):
    """The single UPDATE from the backfill SQL file, without the surrounding manual transaction."""
    text = io.open(str(path or statement_path()), encoding='utf-8').read()
    start = text.find(MARK_START)
    end = text.find(MARK_END)
    if start < 0 or end < 0 or end < start:
        raise BackfillError('STATEMENT_MARKERS_MISSING')
    return text[start + len(MARK_START):end].strip().rstrip(';').rstrip()


def substitute_batch(statement, batch):
    """Only a positive integer batch id is ever substituted, so the statement cannot be injected."""
    if type(batch) is not int or batch < 1:
        raise BackfillError('BATCH_ID_INVALID')
    if statement.count(PLACEHOLDER) != 1:
        raise BackfillError('STATEMENT_PLACEHOLDER_INVALID')
    return statement.replace(PLACEHOLDER, str(batch))


def _count(value, name):
    if type(value) is not int or value < 1:
        raise BackfillError(name)
    return value


def eligible_batches(conn, after_batch, scan, limit):
    """Batches after the cursor that really have something to fill, at most `limit`, scanning `scan` batches."""
    _count(scan, 'SCAN_INVALID')
    _count(limit, 'LIMIT_INVALID')
    if type(after_batch) is not int or after_batch < 0:
        raise BackfillError('CURSOR_INVALID')
    return [row[0] for row in conn.execute(ELIGIBLE_SQL, (after_batch, scan, limit)).fetchall()]


def facts_without_category(conn):
    """Information only: this count includes facts whose raw page never had a category, so it may stay above 0."""
    return conn.execute(FACTS_WITHOUT_CATEGORY_SQL).fetchone()[0]


def load_cursor(path=None):
    path = Path(path or Path(__file__).resolve().with_name(PROGRESS_FILE))
    if not path.is_file():
        return 0
    state = json.loads(io.open(str(path), encoding='utf-8').read())
    value = state.get('last_batch_id', 0) if isinstance(state, dict) else None
    if type(value) is not int or value < 0:
        raise BackfillError('CURSOR_INVALID')
    return value


def save_cursor(value, path=None):
    if type(value) is not int or value < 0:
        raise BackfillError('CURSOR_INVALID')
    path = Path(path or Path(__file__).resolve().with_name(PROGRESS_FILE))
    temp = path.with_name(path.name + '.tmp')
    io.open(str(temp), 'w', encoding='utf-8').write(json.dumps({'last_batch_id': value}))
    temp.replace(path)
    return value


def preflight(conn, batch):
    """Read-only counts for one batch, from a single pass over that batch's pages."""
    if type(batch) is not int or batch < 1:
        raise BackfillError('BATCH_ID_INVALID')
    row = conn.execute(PREFLIGHT_SQL, (batch, batch)).fetchone()
    names = ('pages', 'raw_rows', 'facts', 'raw_rows_without_fact', 'facts_without_raw_row',
             'facts_already_set', 'would_update', 'facts_without_raw_category', 'path_mismatches')
    report = {'batch': batch, 'status': 'preflight'}
    for name, value in zip(names, row):
        report[name] = value
    # A fact with no raw row at its position means the row numbers do not line up, so nothing is written.
    report['safe_to_run'] = row[4] == 0 and row[5] == 0 and row[8] == 0
    # Facts the source itself cannot fill: they stay NULL for ever and are not a backlog.
    report['eligible'] = row[6] > 0
    return report


def apply_batch(conn, statement, batch, dry_run=False):
    """One batch in one transaction: pin the publication pointer, then update category only."""
    if type(batch) is not int or batch < 1:
        raise BackfillError('BATCH_ID_INVALID')
    with conn.transaction():
        current = conn.execute(
            'SELECT 1 FROM raw.current_batch c '
            'JOIN raw.collection_batch b ON b.batch_id=c.batch_id '
            "WHERE c.batch_id=%s AND b.status='published' FOR SHARE OF c", (batch,)).fetchone()
        if not current:
            return {'batch': batch, 'status': 'skipped_not_current'}
        if dry_run:
            pending = conn.execute(
                'SELECT count(*) FROM core.reporting_sales_daily WHERE batch_id=%s AND category IS NULL',
                (batch,)).fetchone()[0]
            return {'batch': batch, 'status': 'dry_run', 'facts_without_category': pending}
        rows = conn.execute(substitute_batch(statement, batch)).rowcount
        return {'batch': batch, 'status': 'updated', 'rows': rows if rows is not None and rows > 0 else 0}


def main(argv=None):
    parser = argparse.ArgumentParser(prog='yfn_backfill_sales_category.py',
                                     description='Fill the published 072 category into existing sales facts. No ERP request.')
    parser.add_argument('--config', help='path to reporting_runtime.json (default: next to this script)')
    parser.add_argument('--batch', type=int, action='append',
                        help='explicit published 072 batch id; repeatable, processed in the given order')
    parser.add_argument('--limit', type=int, default=DEFAULT_LIMIT, help='how many eligible batches this run may fill')
    parser.add_argument('--scan', type=int, default=DEFAULT_SCAN,
                        help='how many current 072 batches this run may inspect while looking for eligible ones')
    parser.add_argument('--reset-cursor', action='store_true', help='start the scan from the oldest batch again')
    parser.add_argument('--dry-run', action='store_true', help='count what would change, write nothing')
    parser.add_argument('--preflight', type=int, help='read-only counts for one batch id')
    args = parser.parse_args(argv)

    import psycopg
    from reporting_project import resolve_authorization
    from tunnel import postgres_tunnel

    runtime = resolve_authorization(args.config)
    config_path = runtime['config_path']
    config = json.loads(io.open(str(config_path), encoding='utf-8-sig').read())
    connect_args = dict(config['postgres'])
    connect_args['port'] = 16990
    statement = statement_text()
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=16990):
        with psycopg.connect(**connect_args) as conn:
            conn.autocommit = True
            if not conn.execute("SELECT 1 FROM information_schema.columns WHERE table_schema='core' "
                                "AND table_name='reporting_sales_daily' AND column_name='category'").fetchone():
                raise BackfillError('REPORTING_SCHEMA_NOT_READY')
            if args.preflight is not None:
                print(json.dumps(preflight(conn, args.preflight)))
                return 0
            if not conn.execute('SELECT pg_try_advisory_lock(hashtextextended(%s,0))',
                                (LOCK_KEY,)).fetchone()[0]:
                raise BackfillError('PROJECTION_ALREADY_RUNNING')
            try:
                if args.batch:
                    batches = [int(batch) for batch in args.batch]
                    cursor = load_cursor()
                else:
                    cursor = 0 if args.reset_cursor else load_cursor()
                    batches = eligible_batches(conn, cursor, args.scan, args.limit)
                    if not batches and cursor > 0:
                        # Wrap: the tail of the range held nothing eligible, so start again from the oldest batch.
                        cursor = 0
                        batches = eligible_batches(conn, 0, args.scan, args.limit)
                done = {'updated_batches': 0, 'skipped_batches': 0, 'rows': 0}
                for batch in batches:
                    outcome = apply_batch(conn, statement, batch, args.dry_run)
                    print(json.dumps(outcome))
                    if outcome['status'] == 'updated':
                        done['updated_batches'] += 1
                        done['rows'] += outcome['rows']
                    elif outcome['status'] == 'skipped_not_current':
                        done['skipped_batches'] += 1
                if batches:
                    cursor = save_cursor(max(batches)) if not args.batch else cursor
                # Backlog = eligible batches still ahead of the cursor (wrapping once), never a raw NULL count.
                ahead = eligible_batches(conn, cursor, args.scan, args.limit)
                if not ahead and cursor > 0:
                    ahead = eligible_batches(conn, 0, args.scan, args.limit)
                print(json.dumps({'status': 'backfill_complete', 'attempted_batches': len(batches),
                                  'updated_batches': done['updated_batches'],
                                  'skipped_batches': done['skipped_batches'], 'rows': done['rows'],
                                  'dry_run': args.dry_run, 'scanned_from_batch': cursor,
                                  'remaining_batches': len(ahead), 'backfill_done': len(ahead) == 0,
                                  'facts_without_category': facts_without_category(conn),
                                  'erp_requests': 0}))
            finally:
                conn.execute('SELECT pg_advisory_unlock(hashtextextended(%s,0))', (LOCK_KEY,))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        print(json.dumps({'status': 'failed',
                          'error': str(exc) if isinstance(exc, BackfillError) else type(exc).__name__}))
        sys.exit(1)
