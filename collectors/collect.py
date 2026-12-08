"""Qinglong-only collector: capture full JSON pages, then atomically publish typed rows."""
import argparse
import hashlib
import json
import os
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb
import simplejson

from contracts import ContractError, ENDPOINTS, TABLES, normalize, pagination_count, required_id, rows_at
from tunnel import postgres_tunnel

SECRET_KEYS = {'accesstoken', 'refreshtoken', 'publictoken', 'appkey', 'clientsecret',
               'password', 'passwd', 'secret', 'authorization', 'privatekey', 'token', 'sign', 'signature'}


def redact(value, path=()):
    paths = []
    if isinstance(value, dict):
        result = {}
        for key, item in value.items():
            current = path + (key,)
            if key.lower().replace('_', '').replace('-', '') in SECRET_KEYS:
                result[key] = '[redacted]' if item is not None else None
                paths.append('/' + '/'.join(current))
            else:
                result[key], nested = redact(item, current)
                paths.extend(nested)
        return result, paths
    if isinstance(value, list):
        result = []
        for index, item in enumerate(value):
            clean, nested = redact(item, path + (str(index),))
            result.append(clean)
            paths.extend(nested)
        return result, paths
    return value, paths


def dumps(value):
    return simplejson.dumps(value, ensure_ascii=False, use_decimal=True, allow_nan=False,
                            separators=(',', ':'))


def jsonb(value):
    return Jsonb(value, dumps=dumps)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Api:
    def __init__(self, config, state_dir):
        self.config = config
        self.state_dir = state_dir
        self.opener = build_opener(NoRedirect())
        self.token = None
        self.expires = 0

    def request(self, endpoint, body, authenticated):
        encoded = dumps(body).encode('utf-8')
        headers = {'Content-Type': 'application/json', 'User-Agent': 'YFN-Collector/1.0'}
        if authenticated:
            headers['accessToken'] = self.token
            # MD5 is the upstream request-signing protocol, not a file checksum.
            headers['sign'] = hashlib.md5(encoded + self.config['app_key'].encode('utf-8')).hexdigest()
        request = Request(self.config['base_url'].rstrip('/') + endpoint, data=encoded, headers=headers, method='POST')
        try:
            with self.opener.open(request, timeout=45) as response:
                status, content = response.status, response.read()
        except HTTPError as exc:
            status, content = exc.code, exc.read()
        try:
            payload = simplejson.loads(content, use_decimal=True)
        except (ValueError, UnicodeError):
            raise ContractError('NON_JSON_RESPONSE') from None
        if not isinstance(payload, dict):
            raise ContractError('RESPONSE_NOT_OBJECT')
        return status, payload

    def page(self, dataset, body):
        if time.time() >= self.expires:
            status, auth = self.request('/api_token', {'appId': self.config['app_id'], 'appKey': self.config['app_key']}, False)
            data = auth.get('data')
            if status != 200 or auth.get('code') != 200 or not isinstance(data, dict) or not data.get('accessToken'):
                raise ContractError('AUTH_FAILED')
            self.token = data['accessToken']
            self.expires = time.time() + max(0, int(data.get('expiresOut', 0)) - 60)
        interval = 60 if dataset == 'product_performance' else 5
        marker = self.state_dir / (dataset + '.last-request')
        previous = float(marker.read_text()) if marker.exists() else 0
        time.sleep(max(0, interval - (time.time() - previous)))
        marker.write_text(str(time.time()))
        return self.request(ENDPOINTS[dataset], body, True)


def page_request(dataset, business_day, market, markets, page_no, cursor):
    if dataset.startswith('sp_'):
        if cursor is not None and (type(cursor) is not int or cursor < 0):
            raise ContractError('INVALID_CURSOR')
        body = {'marketId': int(market), 'count': 100,
                'startDataDate': business_day.isoformat(), 'endDataDate': business_day.isoformat()}
        if cursor:
            body['nextId'] = cursor
        return body
    body = {'page': page_no, 'pagesize': 100}
    if dataset == 'shops':
        body['condition'] = {'marketIds': [int(m) for m in markets]}
    elif dataset == 'listings':
        body['marketIdList'] = [int(market)]
    else:
        body.update(beginDate=business_day.isoformat(), endDate=business_day.isoformat(), showCurrencyType='YUAN')
    return body


def capture(conn, api, dataset, business_day, market, markets, account):
    scope = 'all' if dataset == 'shops' else f'market:{market}' if dataset == 'listings' else (
        f'day:{business_day}:currency:YUAN' if dataset == 'product_performance' else f'market:{market}:day:{business_day}')
    batch_id = conn.execute(
        'INSERT INTO raw.collection_batch(dataset,source_account,scope_key,endpoint,market_id,business_date,currency_mode,scope) '
        'VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING batch_id',
        (dataset, account, scope, ENDPOINTS[dataset], market, business_day,
         'YUAN' if dataset == 'product_performance' else None, jsonb({'market_ids': markets})),
    ).fetchone()[0]
    page_no, cursor, total_rows, expected_total = 1, 0, 0, None
    try:
        while True:
            request = page_request(dataset, business_day, market, markets, page_no, cursor)
            status, payload = api.page(dataset, request)
            clean, redacted_paths = redact(payload)
            data = clean.get('data')
            rows = data if dataset.startswith('sp_') else data.get('rows') if isinstance(data, dict) else None
            count = len(rows) if isinstance(rows, list) else None
            conn.execute(
                'INSERT INTO raw.response_page(batch_id,page_no,request_parameters,payload,http_status,response_code,source_row_count,next_cursor,redacted_paths) '
                'VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)',
                (batch_id, page_no, jsonb(request), jsonb(clean), status, str(clean.get('code')), count,
                 str(clean['extObj']) if clean.get('extObj') is not None else None, redacted_paths),
            )
            if status != 200 or clean.get('code') != 200:
                raise ContractError('UPSTREAM_ERROR')
            if not isinstance(rows, list):
                raise ContractError('ROWS_NOT_ARRAY')
            count = pagination_count(dataset, rows)
            total_rows += count
            if dataset.startswith('sp_'):
                if count == 0:
                    break
                next_cursor = clean.get('extObj')
                if not isinstance(next_cursor, int) or next_cursor <= cursor:
                    raise ContractError('CURSOR_NOT_ADVANCING')
                cursor = next_cursor
            else:
                total = data.get('total')
                if not isinstance(total, int) or total < 0:
                    raise ContractError('TOTAL_INVALID')
                if expected_total is None:
                    expected_total = total
                if total != expected_total or total_rows > total:
                    raise ContractError('TOTAL_CHANGED')
                if total_rows == total:
                    break
                if count == 0:
                    raise ContractError('INCOMPLETE_PAGINATION')
            page_no += 1
        conn.execute("UPDATE raw.collection_batch SET status='captured',page_count=%s,row_count=%s WHERE batch_id=%s",
                     (page_no, total_rows, batch_id))
        publish(conn, dataset, business_day, market, markets, account, scope, batch_id)
        print(json.dumps({'dataset': dataset, 'batch_id': batch_id, 'status': 'published', 'pages': page_no, 'source_rows': total_rows}))
    except Exception as exc:
        code = str(exc) if isinstance(exc, ContractError) else type(exc).__name__
        conn.execute("UPDATE raw.collection_batch SET status='failed',finished_at=now(),error_code=%s WHERE batch_id=%s AND status IN ('running','captured')", (code, batch_id))
        raise


def publish(conn, dataset, business_day, market, markets, account, scope, batch_id):
    with conn.transaction():
        row_no = 0
        with conn.cursor(name='raw_pages') as pages:
            pages.itersize = 1
            pages.execute('SELECT page_no,payload::text FROM raw.response_page WHERE batch_id=%s ORDER BY page_no', (batch_id,))
            for page_no, payload_text in pages:
                payload = simplejson.loads(payload_text, use_decimal=True)
                for row, raw_path in rows_at(dataset, payload):
                    source_market = required_id(row, 'marketId')
                    if dataset == 'product_performance' and source_market not in markets:
                        continue
                    if dataset == 'shops' and source_market not in markets:
                        raise ContractError('UNREQUESTED_MARKET')
                    values = normalize(dataset, row, business_day, market)
                    row_no += 1
                    values = {'batch_id': batch_id, 'row_no': row_no, 'page_no': page_no, 'raw_path': raw_path, **values}
                    if dataset == 'sp_target' and values.get('targeting_type') is not None:
                        values['targeting_type'] = jsonb(values['targeting_type'])
                    columns = list(values)
                    statement = sql.SQL('INSERT INTO core.{} ({}) VALUES ({})').format(
                        sql.Identifier(TABLES[dataset]), sql.SQL(',').join(map(sql.Identifier, columns)),
                        sql.SQL(',').join(sql.Placeholder() for _ in columns))
                    conn.execute(statement, list(values.values()))
        conn.execute("UPDATE raw.collection_batch SET status='published',finished_at=now() WHERE batch_id=%s", (batch_id,))
        conn.execute('INSERT INTO core.published_batch(dataset,source_account,scope_key,batch_id) VALUES (%s,%s,%s,%s) '
                     'ON CONFLICT (dataset,source_account,scope_key) DO UPDATE SET batch_id=excluded.batch_id,published_at=now()',
                     (dataset, account, scope, batch_id))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', required=True, type=Path)
    parser.add_argument('--dataset', required=True, choices=ENDPOINTS)
    parser.add_argument('--start', type=date.fromisoformat)
    parser.add_argument('--end', type=date.fromisoformat)
    args = parser.parse_args()
    daily = args.dataset not in ('shops', 'listings')
    if daily and (not args.start or not args.end or args.start > args.end):
        parser.error('Daily reports require explicit --start and --end dates.')
    if not daily and (args.start or args.end):
        parser.error('Current basic data must not use a 30-day filter.')
    config = json.loads(args.config.read_text(encoding='utf-8-sig'))
    if config.get('enabled') is not True:
        raise ContractError('CONFIG_NOT_ENABLED')
    markets = config.get('market_ids')
    if not isinstance(markets, list) or not markets or any(not isinstance(m, str) or not m.isdecimal() for m in markets) or len(markets) != len(set(markets)):
        raise ContractError('EXPLICIT_MARKETS_REQUIRED')
    if not config.get('source_account'):
        raise ContractError('SOURCE_ACCOUNT_REQUIRED')
    api_config = config['erp']
    url = urlsplit(api_config['base_url'])
    if url.scheme != 'https' or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise ContractError('UNSAFE_API_URL')
    if not api_config.get('app_id') or not api_config.get('app_key'):
        raise ContractError('ERP_CREDENTIALS_REQUIRED')
    import fcntl  # Qinglong/Linux only; never start a competing local collector.
    os.umask(0o077)
    state_dir = args.config.resolve().parent / 'collector-state'
    state_dir.mkdir(exist_ok=True, mode=0o700)
    with (state_dir / 'collection.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ContractError('ANOTHER_COLLECTION_RUNNING') from None
        api = Api(api_config, state_dir)
        with postgres_tunnel(args.config.resolve().parent / 'tunnel.json'), psycopg.connect(**config['postgres'], autocommit=True) as conn:
            versions = conn.execute('SELECT version FROM core.schema_version ORDER BY version').fetchall()
            if versions not in ([(1,)], [(1,), (2,)], [(1,), (2,), (3,)]):
                raise ContractError('SCHEMA_VERSION_MISMATCH')
            # Account-level PostgreSQL lock also excludes a second deployed config directory.
            locked = conn.execute('SELECT pg_try_advisory_lock(hashtextextended(%s,0))',
                                  ('yfn-collection:' + config['source_account'],)).fetchone()[0]
            if not locked:
                raise ContractError('ANOTHER_COLLECTION_RUNNING')
            dates = [args.start + timedelta(days=i) for i in range((args.end - args.start).days + 1)] if daily else [None]
            targets = [None] if args.dataset in ('shops', 'product_performance') else markets
            for business_day in dates:
                for market in targets:
                    capture(conn, api, args.dataset, business_day, market, markets, config['source_account'])


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        # Never print upstream payloads, SQL parameters, passwords, or HTTP error bodies.
        error = str(exc) if isinstance(exc, ContractError) else type(exc).__name__
        print(json.dumps({'status': 'failed', 'error': error}), file=sys.stderr)
        sys.exit(1)
