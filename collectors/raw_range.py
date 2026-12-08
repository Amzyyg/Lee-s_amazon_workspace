"""Range requests retain their complete raw responses; daily slices publish atomically."""
from datetime import date
from psycopg import sql
import simplejson

from collect import jsonb, redact
from raw_plan import PlanError, get, put, page_request, pagination_step, records, scope_key, validate_request


def dated_rows(spec, payload, days):
    allowed = {day.isoformat() for day in days}
    result = []
    for row, _ in records(spec, payload):
        value = get(row, spec['range_date_field'])
        if not isinstance(value, str) or value not in allowed:
            raise PlanError('RANGE_RECORD_DATE_INVALID')
        result.append((date.fromisoformat(value), row))
    return result


def capture_range(conn, api, spec, base, days, market, account, runtime):
    from raw_collect import publish
    put(base, spec['date_fields'][0], days[0].isoformat())
    put(base, spec['date_fields'][1], days[-1].isoformat())
    validate_request(spec, page_request(spec, base, 1, 0))
    scope_base, _ = scope_key(spec, base, None)
    source_scope = 'range:' + days[0].isoformat() + ':' + days[-1].isoformat() + ':' + scope_base
    table = sql.Identifier('raw', spec['table'])
    source = conn.execute(
        'INSERT INTO raw.collection_batch(dataset,source_account,scope_key,endpoint,market_id,currency_mode,scope) '
        'VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING batch_id',
        (spec['dataset'], account, source_scope, spec['endpoint'], market,
         base.get('currency') or base.get('showCurrencyType'),
         jsonb({'request': base, 'range_start': days[0].isoformat(), 'range_end': days[-1].isoformat(), 'policy': 'D', 'original_range_response': True}))).fetchone()[0]
    page, cursor, received, expected = 1, 0, 0, None
    try:
        while True:
            request = page_request(spec, base, page, cursor)
            status, payload = api.page(spec, request)
            clean, paths = redact(payload)
            conn.execute(sql.SQL('INSERT INTO {}(batch_id,page_no,request_parameters,payload,http_status,response_code,redacted_paths) '
                                 'VALUES (%s,%s,%s,%s,%s,%s,%s)').format(table),
                         (source, page, jsonb(request), jsonb(clean), status, str(clean.get('code')), paths))
            if status != 200 or clean.get('code') != 200:
                raise PlanError('UPSTREAM_ERROR')
            current = records(spec, clean)
            dated_rows(spec, clean, days)
            done, received, expected, cursor = pagination_step(spec, clean, current, received, expected, page, cursor)
            conn.execute(sql.SQL('UPDATE {} SET source_row_count=%s WHERE batch_id=%s AND page_no=%s').format(table),
                         (len(current), source, page))
            if done:
                break
            page += 1
        # Retain original upstream pages; each daily batch explicitly identifies its source.
        # No pointer changes until every page and every record date has passed validation.
        with conn.transaction():
            for day in days:
                day_base = simplejson.loads(simplejson.dumps(base))
                for field in spec['date_fields']:
                    put(day_base, field, day.isoformat())
                _, day_scope = scope_key(spec, day_base, day)
                batch = conn.execute(
                    'INSERT INTO raw.collection_batch(dataset,source_account,scope_key,endpoint,market_id,business_date,currency_mode,scope) '
                    'VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING batch_id',
                    (spec['dataset'], account, day_scope, spec['endpoint'], market, day,
                     base.get('currency') or base.get('showCurrencyType'),
                     jsonb({'request': day_base, 'policy': 'D', 'scope_base': scope_base,
                            'source_range_batch': source, 'derived_daily_slice': True}))).fetchone()[0]
                count, slice_page = 0, 0
                with conn.cursor(name='range_daily_pages') as pages:
                    pages.execute(sql.SQL(
                        "SELECT p.page_no,jsonb_agg(r.row ORDER BY r.n)::text FROM {} p "
                        "CROSS JOIN LATERAL jsonb_array_elements(p.payload #> %s) WITH ORDINALITY r(row,n) "
                        "WHERE p.batch_id=%s AND r.row->>%s=%s GROUP BY p.page_no ORDER BY p.page_no").format(table),
                        (spec['record_path'].split('.'), source, spec['range_date_field'], day.isoformat()))
                    for source_page, rows_text in pages:
                        rows = simplejson.loads(rows_text, use_decimal=True)
                        slice_page += 1
                        count += len(rows)
                        payload = {'code': 200, '_source': {'batch_id': source, 'page_no': source_page, 'date': day.isoformat()}}
                        put(payload, spec['record_path'], rows)
                        conn.execute(sql.SQL('INSERT INTO {}(batch_id,page_no,request_parameters,payload,http_status,response_code,source_row_count) '
                                             "VALUES (%s,%s,%s,%s,200,'200',%s)").format(table),
                                     (batch, slice_page, jsonb(base), jsonb(payload), len(rows)))
                if not slice_page:
                    payload = {'code': 200, '_source': {'batch_id': source, 'date': day.isoformat()}}
                    put(payload, spec['record_path'], [])
                    conn.execute(sql.SQL('INSERT INTO {}(batch_id,page_no,request_parameters,payload,http_status,response_code,source_row_count) '
                                         "VALUES (%s,1,%s,%s,200,'200',0)").format(table),
                                 (batch, jsonb(base), jsonb(payload)))
                    slice_page = 1
                publish(conn, spec, batch, account, scope_base, day_scope, slice_page, count)
            conn.execute("UPDATE raw.collection_batch SET status='captured',finished_at=now(),page_count=%s,row_count=%s WHERE batch_id=%s", (page, received, source))
        print(simplejson.dumps({'interface': spec['id'], 'source_batch': source, 'status': 'published', 'days': len(days), 'pages': page, 'records': received}))
    except Exception as exc:
        error = str(exc) if isinstance(exc, PlanError) else type(exc).__name__
        conn.execute("UPDATE raw.collection_batch SET status='failed',finished_at=now(),error_code=%s WHERE batch_id=%s", (error, source))
        raise
