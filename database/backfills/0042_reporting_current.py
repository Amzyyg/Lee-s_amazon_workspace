"""Repair the 0042 current-version tables scope by scope, chunk by chunk, resumably.

Keys come from core.reporting_current_expected together with the held core.reporting_current_scope rows, so a
scope whose live pointer vanished - a deleted head - is visited and cleared instead of being skipped. They are
paged by keyset in dataset/account/scope order, which is both deterministic and stable while the tables change
under us.

Each scope is handed to core.reporting_current_refresh in its own short READ COMMITTED transaction with a local
1s lock_timeout, and only the key is passed: the function re-reads the live pointer under the common scope lock
and re-derives the servable batch itself, so a scope that already matches writes nothing and a re-point the
minute projector committed before we reached the scope is respected. The transaction is committed per scope, so
a lock timeout or any other failure keeps every earlier scope, and the resume key printed on failure is always
the last committed one: a retry can never move a scope back over newer projector work.

One invocation visits at most --limit scopes starting at the resume key. A key inserted behind a resume position
is not revisited by a resumed chunk, but the remaining count printed here comes from
core.reporting_current_drift_fast, which compares every scope's live pointer with the held state in one cheap
pass over the tables, so it does show such a key; replaying from the beginning repairs it, because a matching
scope writes nothing.

The full core.reporting_current_drift is never read per page or per scope: on production its ad fallback alone
costs 20-35 s. It runs once after the chunk, and only when --full-check is given. It additionally catches facts
carrying a batch other than the held effective batch, which the fast view does not look at.
"""
import argparse
import json
import sys

import psycopg

DEFAULT_LIMIT = 500
PAGE_SIZE = 200

# Keyset page over the expectation and the held state. The composite comparison uses the database collation on
# both sides, so the order the page is returned in is the order the resume key is compared in.
KEYS_SQL = (
    'WITH scope_keys AS ('
    '  SELECT dataset, source_account, scope_key FROM core.reporting_current_expected'
    '  UNION'
    '  SELECT dataset, source_account, scope_key FROM core.reporting_current_scope) '
    'SELECT dataset, source_account, scope_key FROM scope_keys '
    'WHERE %(resumed)s::boolean IS NOT TRUE '
    '   OR (dataset, source_account, scope_key) '
    '      > (%(dataset)s::text, %(source_account)s::text, %(scope_key)s::text) '
    'ORDER BY dataset, source_account, scope_key LIMIT %(limit)s')

# The scopes this page will touch that already disagree at pointer level, read before the page is processed: what a
# repair fixed. The fast view is the cheap one; the full drift costs 20-35 s on production and is never read here.
DRIFT_SQL = (
    'SELECT dataset, source_account, scope_key FROM core.reporting_current_drift_fast '
    'WHERE (dataset, source_account, scope_key) '
    '      BETWEEN (%(first_dataset)s::text, %(first_account)s::text, %(first_scope)s::text) '
    '          AND (%(last_dataset)s::text, %(last_account)s::text, %(last_scope)s::text)')

REFRESH_SQL = 'SELECT core.reporting_current_refresh(%s, %s, %s)'
REMAINING_SQL = 'SELECT count(*) FROM core.reporting_current_drift_fast'
FULL_CHECK_SQL = 'SELECT count(*) FROM core.reporting_current_drift'


def parse_args(argv=None):
    parser = argparse.ArgumentParser(prog='0042_reporting_current.py',
        description='Repair core.reporting_current_* scope by scope from the authoritative history. No ERP request.')
    parser.add_argument('--dsn', help='libpq connection string (default: the PG* environment variables)')
    parser.add_argument('--limit', type=int, default=DEFAULT_LIMIT, help='scopes visited by this invocation')
    parser.add_argument('--resume', help='last committed key from a previous chunk, as a JSON array of three strings')
    parser.add_argument('--full-check', action='store_true',
        help='count the full core.reporting_current_drift once after the chunk (20-35 s on production)')
    return parser.parse_args(argv)


def page_keys(conn, after, limit):
    return conn.execute(KEYS_SQL, {'resumed': after is not None,
        'dataset': after[0] if after else None,
        'source_account': after[1] if after else None,
        'scope_key': after[2] if after else None, 'limit': limit}).fetchall()


def drifting_keys(conn, first, last):
    rows = conn.execute(DRIFT_SQL, {'first_dataset': first[0], 'first_account': first[1], 'first_scope': first[2],
        'last_dataset': last[0], 'last_account': last[1], 'last_scope': last[2]})
    return {(row[0], row[1], row[2]) for row in rows}


def repair(conn, key):
    """One scope, one short transaction: the refresh and its commit are the whole unit of visibility."""
    with conn.transaction():
        conn.execute("SET LOCAL lock_timeout = '1s'")
        conn.execute(REFRESH_SQL, key)


def backfill(conn, limit, after, full_check):
    visited = 0
    repaired = 0
    last = after
    while visited < limit:
        want = min(PAGE_SIZE, limit - visited)
        page = page_keys(conn, last, want)
        if not page:
            break
        drifting = drifting_keys(conn, page[0], page[-1])
        for key in page:
            repair(conn, key)
            visited += 1
            last = key
            if key in drifting:
                repaired += 1
        if len(page) < want:
            break
    remaining = conn.execute(REMAINING_SQL).fetchone()[0]
    full = conn.execute(FULL_CHECK_SQL).fetchone()[0] if full_check else None
    return {'visited': visited, 'repaired': repaired, 'remaining': remaining, 'full_remaining': full,
        'resume_after': list(last) if last else None}


def main(argv=None):
    args = parse_args(argv)
    after = tuple(json.loads(args.resume)) if args.resume else None
    with psycopg.connect(args.dsn or '', autocommit=True) as conn:
        try:
            summary = backfill(conn, args.limit, after, args.full_check)
        except psycopg.Error as exc:
            # Committed scopes stay committed; the resume key is the last one that reached a commit.
            print(json.dumps({'status': 'backfill_stopped', 'error': type(exc).__name__, 'detail': str(exc),
                'limit': args.limit, 'resume_from': list(after) if after else None, 'erp_requests': 0}))
            return 1
        print(json.dumps({'status': 'backfill_chunk_complete', 'limit': args.limit,
            'resume_from': list(after) if after else None, **summary, 'erp_requests': 0}))
        return 0


if __name__ == '__main__':
    sys.exit(main())
