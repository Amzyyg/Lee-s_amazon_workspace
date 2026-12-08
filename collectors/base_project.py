"""Project complete shops/listings raw snapshots into existing core/mart. No ERP request.

The periodic projector dispatches interface codes 009/028 here because their raw tables are
per-interface snapshots while core.shop/core.listing still reference raw.response_page and
mart.shops/mart.listings read core.published_batch.
"""
from contracts import TABLES, normalize, rows_at
from raw_plan import PlanError

BASE_INTERFACES = {'009': 'shops', '028': 'listings'}
RESPONSE_PAGE_COLUMNS = ('batch_id,page_no,request_parameters,payload,fetched_at,http_status,'
                         'response_code,source_row_count,next_cursor,redacted_paths')
ATTRIBUTE_COLUMNS = ('batch_id,market_id,listing_id,fee,fee_currency,fee_source,length,width,height,'
                     'dimension_unit,weight,weight_unit')


def base_row(dataset, row, markets):
    """One normalized core row; a market outside the configured scope is fatal, never skipped."""
    values = normalize(dataset, row, None, None)
    if values['market_id'] not in markets:
        raise PlanError('BASE_ROW_OUTSIDE_SELECTED_MARKETS')
    return values


def identity(dataset, values):
    """Snapshot identity already enforced by the core unique keys; duplicates would double count."""
    if dataset == 'shops':
        return (values['market_id'],)
    return (values['market_id'], values['listing_id'])


def project_base(conn, spec, batch, account, markets):
    """Replace the core/mart snapshot for one dataset+account with a single complete raw batch.

    Every step runs in one transaction: the copied compatibility pages, the normalized rows and
    their listing attributes disappear again if the snapshot is rejected, and the old
    core.published_batch pointers are only removed once every normalized row is valid.
    """
    import simplejson
    from psycopg import sql

    from listing_attributes_project import attributes  # the existing mapper, never a copy

    dataset = spec['dataset']
    if BASE_INTERFACES.get(spec['id']) != dataset:
        raise PlanError('BASE_SOURCE_UNSUPPORTED')
    if not markets:
        raise PlanError('BASE_MARKET_SCOPE_REQUIRED')
    with conn.transaction():
        current = conn.execute(
            'SELECT b.scope_key FROM raw.current_batch p '
            'JOIN raw.collection_batch b ON b.batch_id=p.batch_id AND b.scope_key=p.scope_key '
            'WHERE p.batch_id=%s AND p.dataset=%s AND p.source_account=%s '
            "AND b.status='published' FOR SHARE OF p",
            (batch, dataset, account)).fetchone()
        if not current or conn.execute('SELECT 1 FROM core.reporting_batch WHERE batch_id=%s',
                                       (batch,)).fetchone():
            return None
        scope_key = current[0]
        # Only a published capture has pages; without them an empty replacement would be a loss.
        if not conn.execute(sql.SQL('SELECT count(*) FROM raw.{} WHERE batch_id=%s')
                            .format(sql.Identifier(spec['table'])), (batch,)).fetchone()[0]:
            raise PlanError('BASE_RAW_PAGES_MISSING')
        # core.shop/core.listing reference raw.response_page, so the complete validated pages are
        # copied verbatim under the same batch identity. Same batch, same page number, same payload.
        conn.execute(sql.SQL('INSERT INTO raw.response_page ({}) SELECT {} FROM raw.{} '
                             'WHERE batch_id=%s ON CONFLICT DO NOTHING')
                     .format(sql.SQL(RESPONSE_PAGE_COLUMNS), sql.SQL(RESPONSE_PAGE_COLUMNS),
                             sql.Identifier(spec['table'])), (batch,))
        row_no = 0
        seen = set()
        with conn.cursor(name='base_projection_pages') as pages:
            pages.itersize = 1
            pages.execute(sql.SQL('SELECT page_no,payload::text FROM raw.{} WHERE batch_id=%s ORDER BY page_no')
                          .format(sql.Identifier(spec['table'])), (batch,))
            for page_no, payload_json in pages:
                payload = simplejson.loads(payload_json, use_decimal=True)
                page_rows = []
                attribute_rows = []
                for row, raw_path in rows_at(dataset, payload):
                    values = base_row(dataset, row, markets)
                    marker = identity(dataset, values)
                    if marker in seen:
                        raise PlanError('BASE_IDENTITY_DUPLICATE')
                    seen.add(marker)
                    row_no += 1
                    page_rows.append({'batch_id': batch, 'page_no': page_no, 'row_no': row_no,
                                      'raw_path': raw_path, **values})
                    if dataset == 'listings':
                        attribute_rows.append([batch, values['market_id'], values['listing_id'],
                                               *attributes(row, values['currency'])])
                if not page_rows:
                    continue
                columns = list(page_rows[0])
                statement = sql.SQL('INSERT INTO core.{} ({}) VALUES ({})').format(
                    sql.Identifier(TABLES[dataset]),
                    sql.SQL(',').join(map(sql.Identifier, columns)),
                    sql.SQL(',').join(sql.Placeholder() for _ in columns))
                with conn.cursor() as writer:
                    writer.executemany(statement, [list(values.values()) for values in page_rows])
                    if attribute_rows:
                        writer.executemany(
                            sql.SQL('INSERT INTO core.listing_attributes ({}) VALUES ({})').format(
                                sql.SQL(ATTRIBUTE_COLUMNS),
                                sql.SQL(',').join(sql.Placeholder() for _ in range(12))),
                            attribute_rows)
        # A full snapshot replaces every older core pointer for this dataset+account; older raw and
        # core rows stay, so nothing historical is deleted and nothing double counts.
        conn.execute('DELETE FROM core.published_batch WHERE dataset=%s AND source_account=%s',
                     (dataset, account))
        pointer = conn.execute(
            'INSERT INTO core.published_batch (dataset,source_account,scope_key,batch_id,published_at) '
            'SELECT %s,%s,%s,b.batch_id,b.finished_at FROM raw.collection_batch b '
            'WHERE b.batch_id=%s AND b.scope_key=%s AND b.dataset=%s AND b.source_account=%s '
            "AND b.status='published'",
            (dataset, account, scope_key, batch, scope_key, dataset, account))
        if pointer.rowcount != 1:
            raise PlanError('BASE_PUBLICATION_POINTER_REJECTED')
        conn.execute('INSERT INTO core.reporting_batch(batch_id,interface_code,row_count,warnings) '
                     'VALUES(%s,%s,%s,%s)', (batch, spec['id'], row_no, []))
    return row_no
