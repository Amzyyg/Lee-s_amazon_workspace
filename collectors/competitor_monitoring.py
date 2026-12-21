"""Competitor snapshot of one project+site watchlist. Qinglong owns all provider calls and raw/core writes.

The SAME collector serves the daily 09:10 entry and the manual entry, distinguished by one flag:
  * `run(manual=False)` (daily) creates the snapshot work of every enabled watchlist and then collects it;
  * `run(manual=True)` only consumes the pending channel=manual requests of the scopes an operator explicitly
    submitted and never creates scheduled work, so a one-off refresh can never collect another scope.
"""
import json
import time
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import quote

import sellersprite_v2
from market_traffic import extract_payload, PlanError, mark_credential_invalid, send

CHINA = timezone(timedelta(hours=8))
TUNNEL_PORT = 16977
ADVISORY_LOCK = (16977, 23)
# One entry at a time owns this module: the daily and the manual pass share the single lock and the single tunnel
# port. A manual pass waits briefly so an already accepted request is not lost to a daily pass that is just finishing.
MANUAL_LOCK_WAIT_SECONDS = 180
MANUAL_LOCK_POLL_SECONDS = 3
PROVIDER_SITE = {
    'sellersprite': {'UK': 'UK', 'DE': 'DE', 'FR': 'FR', 'IT': 'IT', 'ES': 'ES'},
    'sorftime-legacy': {'UK': 'GB', 'DE': 'DE', 'FR': 'FR', 'IT': 'IT', 'ES': 'ES'},
}
UNITS = {'sellersprite': 'request', 'sorftime-legacy': 'callConsumption'}
SITE_CURRENCY = {'UK': 'GBP', 'DE': 'EUR', 'FR': 'EUR', 'IT': 'EUR', 'ES': 'EUR'}
TOOLS = {'sellersprite': 'asin_detail', 'sorftime-legacy': 'product_detail'}
SELLERSPRITE_TIMEOUT_SECONDS = 45


class ProviderFailure(Exception):
    pass


def interface_of(provider):
    return provider + ':' + TOOLS[provider]


def arguments(provider, site, asin):
    """The documented request of one detail call; SellerSprite selects exactly the fields the snapshot uses."""
    if provider == 'sellersprite':
        return {
            'marketplace': PROVIDER_SITE[provider][site],
            'asins': [asin],
            'includeFields': ['asin', 'marketplace', 'title', 'imageUrl', 'zoomImageUrl', 'price', 'currency',
                              'coupon', 'subcategories', 'recordUpdatedAt'],
        }
    return {'asin': asin, 'amz_site': PROVIDER_SITE[provider][site]}


def decimal_text(value):
    """Numeric provider value -> plain decimal string. None/refusal stays None: an unknown amount is never 0."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        try:
            number = Decimal(text)
        except InvalidOperation:
            return None
    elif isinstance(value, (int, float, Decimal)):
        number = Decimal(str(value))
    else:
        return None
    if not number.is_finite():
        return None
    return format(number.normalize(), 'f')


def text_value(value):
    """A string field kept verbatim (trimmed). An absent or non-string value is unknown, never ''."""
    if not isinstance(value, str):
        return None
    return value.strip()


def coupon_text(value):
    """Coupon as reported. '' (reported but empty) stays distinguishable from None (not reported)."""
    if value is None:
        return None
    if isinstance(value, str):
        return value.strip()
    return decimal_text(value)


def rank_number(value):
    """Positive integer rank, otherwise None: a missing rank is never 0."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str) and value.strip().isdigit():
        number = int(value.strip())
        return number if number > 0 else None
    return None


def rank_entry(name, code, rank):
    return {
        'name': name if isinstance(name, str) else '',
        'code': code if isinstance(code, str) and code else None,
        'rank': rank_number(rank),
    }


def sellersprite_ranks(value):
    """`subcategories` is documented as one object {rank, code, label}; a list of them is accepted as well."""
    entries = value if isinstance(value, list) else [value]
    ranks = []
    for entry in entries:
        if isinstance(entry, dict):
            ranks.append(rank_entry(entry.get('label'), entry.get('code'), entry.get('rank')))
    return ranks


def sorftime_ranks(value):
    """`sub_category` is documented as a positional array [name, node_id, rank, date] and as {name, node_id, rank}."""
    entries = value if isinstance(value, list) else [value]
    ranks = []
    for entry in entries:
        if isinstance(entry, (list, tuple)):
            name = entry[0] if len(entry) > 0 else None
            code = entry[1] if len(entry) > 1 else None
            rank = entry[2] if len(entry) > 2 else None
        elif isinstance(entry, dict):
            name, code, rank = entry.get('name'), entry.get('node_id'), entry.get('rank')
        else:
            continue
        ranks.append(rank_entry(name, code, rank))
    return ranks


def source_moment(value):
    """`recordUpdatedAt` is provider-local 'yyyy-MM-dd HH:mm:ss' with no offset; only its calendar date is used."""
    if not isinstance(value, str):
        return None
    try:
        return datetime.strptime(value.strip(), '%Y-%m-%d %H:%M:%S')
    except ValueError:
        return None


def marketplace_matches(reported, site, provider):
    """The tool echoes the marketplace it answered for. An absent/empty echo is not a mismatch and is never invented;
    any other value must be the marketplace this site asked for, with UK as GB for sorftime."""
    if not isinstance(reported, str) or not reported.strip():
        return True
    return reported.strip().upper() == PROVIDER_SITE[provider][site]


def sorftime_coupon(value, currency):
    """Display text of the Sorftime coupon, whose sign carries the documented meaning.

    Negative = percentage discount ('20%'), positive = currency amount ('EUR 5'), 0 = no coupon at all (''), and an
    absent or unparseable value stays None (unknown). Only the unit marker is added: no decimal is re-interpreted as a
    percentage, and the signed value plus the after-coupon price stay untouched in the raw evidence.
    """
    text = decimal_text(value)
    if text is None:
        return None
    amount = Decimal(text)
    if amount == 0:
        return ''
    if amount < 0:
        return format(-amount.normalize(), 'f') + '%'
    return currency + ' ' + format(amount.normalize(), 'f')


def parse_sellersprite(business, asin, site, business_day):
    """Listing price, coupon text, image and the sub-category rank of the matching V2 items[] row."""
    if not isinstance(business, dict):
        raise ProviderFailure('INVALID_SELLERSPRITE_RESPONSE')
    items = business.get('items')
    if not isinstance(items, list):
        raise ProviderFailure('INVALID_SELLERSPRITE_RESPONSE')
    if not items:
        return None  # A successful empty items[] is empty, not a failure: no fallback, no core row.
    matched = [item for item in items if isinstance(item, dict)
               and str(item.get('asin') or '').strip().upper() == asin]
    if not matched:
        raise ProviderFailure('SCOPE_MISMATCH')
    detail = None
    for item in matched:
        if marketplace_matches(item.get('marketplace'), site, 'sellersprite'):
            detail = item
            break
    if detail is None:
        raise ProviderFailure('MARKETPLACE_MISMATCH')
    status = detail.get('resultStatus')
    if status == 'no_data':
        return None  # A no_data placeholder is equally empty and must not spend a fallback call.
    if status != 'success':
        raise ProviderFailure('INVALID_SELLERSPRITE_RESPONSE')
    moment = source_moment(detail.get('recordUpdatedAt'))
    return {
        'provider_id': 'sellersprite',
        'title': text_value(detail.get('title')) or None,
        'image_url': text_value(detail.get('imageUrl')) or text_value(detail.get('zoomImageUrl')) or None,
        # This tool reports the listing price; the coupon is kept next to it and is never subtracted here.
        'price': decimal_text(detail.get('price')),
        'price_basis': 'listed',
        'coupon': coupon_text(detail.get('coupon')),
        'subcategory_ranks': sellersprite_ranks(detail.get('subcategories')),
        'data_date': moment.date() if moment else business_day,
        # recordUpdatedAt has no time zone offset, so no instant is stored until one is established.
        'source_updated_at': None,
    }


def parse_sorftime(business, asin, site, business_day):
    """Detail object of one ASIN. `price` is already after coupon and the tool returns no image."""
    detail = business
    if isinstance(detail, dict) and 'asin' not in detail and isinstance(detail.get('data'), dict):
        detail = detail['data']
    if isinstance(detail, dict) and detail.get('asin') is None and isinstance(detail.get('data'), dict):
        detail = detail['data']
    if not isinstance(detail, dict):
        raise ProviderFailure('INVALID_SORFTIME_RESPONSE')
    if not detail:
        return None
    if str(detail.get('asin') or '').strip().upper() != asin:
        raise ProviderFailure('SCOPE_MISMATCH')
    if not marketplace_matches(detail.get('marketplace'), site, 'sorftime-legacy'):
        raise ProviderFailure('MARKETPLACE_MISMATCH')
    title = text_value(detail.get('title')) or None
    price = decimal_text(detail.get('price'))
    if title is None and price is None and not detail.get('sub_category'):
        return None  # Successful but empty detail: no fallback, no core row.
    return {
        'provider_id': 'sorftime-legacy',
        'title': title,
        'image_url': None,  # The documented detail excludes images; none is fabricated or fetched separately.
        'price': price,
        'price_basis': 'afterCoupon',
        # Sign semantics of the official excerpt: negative = percent off, positive = amount off in local currency.
        'coupon': sorftime_coupon(detail.get('coupon'), SITE_CURRENCY[site]),
        'subcategory_ranks': sorftime_ranks(detail.get('sub_category')),
        # The detail carries no own update time, so the snapshot is dated with its collection day.
        'data_date': business_day,
        'source_updated_at': None,
    }


def parse_business(provider, payload, asin, site, business_day):
    if provider == 'sellersprite':
        return parse_sellersprite(payload, asin, site, business_day)
    try:
        business = payload.get('result') if isinstance(payload, dict) else None
        if not isinstance(payload, dict) or 'error' in payload or (
                isinstance(business, dict) and business.get('isError')):
            raise ProviderFailure('MCP_TOOL_ERROR')
        data = extract_payload(payload)
    except (PlanError, TypeError, AttributeError, ValueError) as exc:
        raise ProviderFailure('INVALID_PROVIDER_RESPONSE') from exc
    return parse_sorftime(data, asin, site, business_day)


class Client:
    """One provider transport. SellerSprite uses the shared V2 client; Sorftime keeps market_traffic.send().

    The credential travels exactly as each provider documents it: SellerSprite in the `secret-key` request header and
    never in the URL (handled by sellersprite_v2), Sorftime only as the URL-encoded `key` query parameter.
    market_traffic.send appends the URL credential verbatim, so it is encoded here.
    """

    def __init__(self, provider, secret):
        self.provider, self.secret = provider, secret
        self._v2 = sellersprite_v2.SellerSpriteV2(secret) if provider == 'sellersprite' else None

    def credential(self):
        if self.provider == 'sellersprite':
            return {'secret-key': self.secret}, None
        return {}, quote(self.secret, safe='')

    def call(self, args):
        if self.provider == 'sellersprite':
            result = self._v2.call(TOOLS[self.provider], args, SELLERSPRITE_TIMEOUT_SECONDS)
            if result.envelope is not None:
                payload = result.envelope
            elif result.text is not None:
                payload = {'responseText': result.text}
            else:
                payload = None
            return result.status, payload, result.error_code, result.sent, result
        body = {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call',
                'params': {'name': TOOLS[self.provider], 'arguments': args}}
        headers, url_credential = self.credential()
        status, payload, failure = send(self.provider, body, headers, url_credential)
        return status, payload, failure, True, None


def record_raw(conn, request, number, provider, scope, asin, args, business_day, status, began, payload, failure):
    """Save the complete reply before any normalization and return its id.

    No RETURNING clause: the collector role holds INSERT but not SELECT on raw.competitor_snapshot_response, so the
    identity comes from this session's sequence state, which needs only the sequence USAGE it already holds.
    """
    conn.execute(
        'INSERT INTO raw.competitor_snapshot_response (request_id, attempt_no, project_id, site_code, asin, '
        'provider_id, interface_id, request_arguments, business_date, http_status, started_at, received_at, payload, '
        'error_code) VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s, now(), %s::jsonb, %s)',
        (request, number, scope['project'], scope['site'], asin, provider, interface_of(provider),
         json.dumps(args), business_day, status, began,
         json.dumps(payload, default=lambda value: format(value, 'f') if isinstance(value, Decimal) else str(value))
         if payload is not None else None, failure))
    response_id = conn.execute(
        "SELECT currval(pg_get_serial_sequence('raw.competitor_snapshot_response', 'response_id'))").fetchone()[0]
    conn.commit()  # Raw evidence survives any later parse/standardization failure.
    return response_id


def record_usage(conn, request, scope, number, provider, business_day, key_id, sent, failure, empty, result=None):
    """One ledger row per attempt in the provider's own unit; an unobservable charge stays unknown, never 0."""
    if provider == 'sellersprite' and result is not None:
        unit, quantity, state = sellersprite_v2.charge(result, TOOLS[provider])
    elif not sent:
        unit, quantity, state = UNITS[provider], 0, 'notCharged'
    elif failure:
        unit, quantity, state = UNITS[provider], None, 'unknown'
    else:
        unit, quantity, state = UNITS[provider], 1, 'estimated'
    outcome = 'notSent' if not sent else 'failed' if failure else 'empty' if empty else 'succeeded'
    conn.execute(
        'INSERT INTO ops.usage_ledger (request_id, project_id, site_code, provider_id, interface_id, attempt_no, '
        'business_date, sent_at, outcome, error_code, unit, quantity, charge_state, credential_key_id, notes) '
        'VALUES (%s, %s, %s, %s, %s, %s, %s, now(), %s, %s, %s, %s, %s, %s, %s)',
        (request, scope['project'], scope['site'], provider, interface_of(provider), number, business_day,
         outcome, failure, unit, quantity, state, key_id, ['competitorMonitoring', 'dailySnapshot']))
    conn.commit()


def persist_snapshot(conn, response_id, scope, asin, business_day, record):
    conn.execute(
        'INSERT INTO core.competitor_snapshot (source_response_id, project_id, site_code, asin, business_date, '
        'data_date, provider_id, price, price_basis, currency, coupon, image_url, title, subcategory_ranks, '
        'source_updated_at, collected_at) '
        'VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, now())',
        (response_id, scope['project'], scope['site'], asin, business_day, record['data_date'],
         record['provider_id'], Decimal(record['price']) if record['price'] is not None else None,
         record['price_basis'], SITE_CURRENCY[scope['site']],
         record['coupon'], record['image_url'], record['title'], json.dumps(record['subcategory_ranks']),
         record['source_updated_at']))
    conn.commit()


def collect_asin(conn, clients, request, scope, asin, business_day, number):
    """At most one primary and one secondary business attempt for this ASIN. Only a provider failure switches source.

    Returns (number, error, skipped). `skipped` means the watchlist no longer dispatches this ASIN: no further paid
    call is made for it and no snapshot is written, while the rest of the scope keeps collecting.
    """
    failure = None
    for provider in ('sellersprite', 'sorftime-legacy'):
        # Re-read the watchlist before EVERY supplier business call, including the fallback: a target disabled or
        # removed while the primary request was in flight must not cause another paid request.
        if not still_enabled(conn, scope, asin):
            return number, failure, True
        number += 1
        row = conn.execute(
            "SELECT credential_id, secret FROM ops.service_credential "
            "WHERE provider_id=%s AND state='active' AND removed_at IS NULL "
            "ORDER BY priority, created_at, credential_id LIMIT 1", (provider,)).fetchone()
        key_id, secret = row if row else (None, None)
        args = arguments(provider, scope['site'], asin)
        status, payload, failure, sent, charge_result = None, None, 'CREDENTIALS_MISSING', False, None
        began = datetime.now(CHINA)
        client = None
        if row:
            client = clients.setdefault((provider, secret), Client(provider, secret))
            status, payload, failure, sent, charge_result = client.call(args)
        response_id = record_raw(conn, request, number, provider, scope, asin, args, business_day, status, began,
                                 payload, failure)
        record, empty = None, False
        if not failure:
            try:
                parse_payload = charge_result.data if charge_result is not None else payload
                record = parse_business(provider, parse_payload, asin, scope['site'], business_day)
                empty = record is None
            except ProviderFailure as exc:
                failure = str(exc)
            except Exception:
                # Not a provider failure: record this attempt honestly and let the job fail with the real exception.
                # A bug in this collector must never be turned into a second paid request.
                record_usage(conn, request, scope, number, provider, business_day, key_id, sent,
                             'COLLECTOR_ERROR', False, charge_result)
                raise
        record_usage(conn, request, scope, number, provider, business_day, key_id, sent, failure, empty,
                     charge_result)
        if failure:
            if failure == 'CREDENTIAL_REJECTED' and key_id:
                # A confirmed rejection is a fact about the credential itself and is recorded once for every consumer.
                mark_credential_invalid(conn, key_id, 'CREDENTIAL_REJECTED', secret)
                conn.commit()
            # Only a provider failure moves on to the secondary source. A database error is never caught here.
            continue
        if record is not None:
            persist_snapshot(conn, response_id, scope, asin, business_day, record)
        # A successful response, even an empty one, never triggers the fallback.
        return number, None, False
    return number, failure, False


def still_enabled(conn, scope, asin):
    """Re-read before every supplier dispatch: a disabled or removed ASIN is never called again."""
    row = conn.execute(
        'SELECT 1 FROM ops.competitor_monitor_configuration c '
        'JOIN ops.project p USING (project_id) JOIN ops.project_site s USING (project_id, site_code) '
        'WHERE c.project_id=%s AND c.site_code=%s AND c.asin=%s AND c.enabled '
        'AND p.removed_at IS NULL AND s.removed_at IS NULL',
        (scope['project'], scope['site'], asin)).fetchone()
    return row is not None


MANUAL_PENDING_SQL = ("SELECT request_id, project_id, site_code FROM ops.refresh_request "
                      "WHERE module_key='competitorMonitoring' AND channel='manual' AND state='pending' "
                      "ORDER BY requested_at, request_id")

# The enabled watchlist of ONE scope, re-read right before its provider calls. A scope removed, paused or emptied after
# its request was accepted yields no target and therefore no paid call.
SCOPE_ASINS_SQL = ('SELECT array_agg(c.asin ORDER BY c.position, c.asin) '
                   'FROM ops.competitor_monitor_configuration c '
                   'JOIN ops.project p USING (project_id) JOIN ops.project_site s USING (project_id, site_code) '
                   'WHERE c.project_id=%s AND c.site_code=%s AND c.enabled '
                   'AND p.removed_at IS NULL AND s.removed_at IS NULL')

DAILY_SCOPES_SQL = ('SELECT c.project_id, c.site_code '
                    'FROM ops.competitor_monitor_configuration c '
                    'JOIN ops.project p USING (project_id) JOIN ops.project_site s USING (project_id, site_code) '
                    'WHERE c.enabled AND p.removed_at IS NULL AND s.removed_at IS NULL '
                    'GROUP BY c.project_id, c.site_code ORDER BY c.project_id, c.site_code')


def acquire_lock(conn, manual):
    """The module's single execution lock; only the holder may claim requests or dispatch provider calls.

    The daily entry keeps its old behaviour (report idle and stop). A manual entry waits for a bounded time instead of
    dropping an accepted request because a daily pass happened to be running.
    """
    if conn.execute('SELECT pg_try_advisory_lock(%s, %s)', ADVISORY_LOCK).fetchone()[0]:
        conn.commit()
        return True
    if not manual:
        return False
    deadline = time.monotonic() + MANUAL_LOCK_WAIT_SECONDS
    while time.monotonic() < deadline:
        time.sleep(MANUAL_LOCK_POLL_SECONDS)
        if conn.execute('SELECT pg_try_advisory_lock(%s, %s)', ADVISORY_LOCK).fetchone()[0]:
            conn.commit()
            return True
        conn.commit()
    return False


def interrupted_requests(conn):
    """Close requests a previous pass left in 'processing'.

    Reaching this point means THIS pass holds the module's single execution lock, so no other competitor collector is
    executing and such a row can only be a crashed pass. Pending rows are deliberately untouched: an accepted manual
    request must keep its chance to be claimed by the next manual entry.
    """
    rows = conn.execute("SELECT request_id FROM ops.refresh_request WHERE module_key='competitorMonitoring' "
                        "AND state='processing' ORDER BY requested_at, request_id").fetchall()
    for (request,) in rows:
        conn.execute("UPDATE ops.refresh_request SET state='failed', finished_at=now(), error_code='INTERRUPTED_RUN', "
                     "error_message='A previous pass stopped before this request finished; no automatic paid replay.', "
                     "notes=%s WHERE request_id=%s AND state='processing'",
                     (['interruptedRun', 'noAutomaticReplay'], request))
    conn.commit()
    return [row[0] for row in rows]


def claim_manual_request(conn, request, day):
    """Atomically take ONE pending manual request: only the pass that wins the transition may spend provider calls.

    The row state is the arbiter, so no request is ever processed twice. RETURNING is not used because the collector
    role has no SELECT on the returned columns; the rowcount decides. The claimed row also records the collection day
    and window this pass will use, exactly like a daily request does.
    """
    cursor = conn.execute(
        "UPDATE ops.refresh_request SET state='processing', started_at=coalesce(started_at, now()), "
        "business_date=coalesce(business_date, %s), resolved_window_from=coalesce(resolved_window_from, %s), "
        "resolved_window_to=coalesce(resolved_window_to, %s) "
        "WHERE request_id=%s AND module_key='competitorMonitoring' AND channel='manual' AND state='pending'",
        (day, day, day, request))
    conn.commit()
    return getattr(cursor, 'rowcount', 0) == 1


def finish_request(conn, request, state, error_code, error_message, notes, day):
    conn.execute(
        'UPDATE ops.refresh_request SET state=%s, finished_at=now(), error_code=%s, error_message=%s, '
        'resolved_window_from=%s, resolved_window_to=%s, notes=%s WHERE request_id=%s',
        (state, error_code, error_message, day, day, notes, request))
    conn.commit()


def process_scope(conn, clients, request, project, site, asins, day, channel):
    """Collect one scope's enabled ASINs and close its request with what actually happened."""
    scope = {'project': project, 'site': site}
    number, completed, error_code, skipped_targets = 0, 0, None, 0
    try:
        for asin in asins:
            number, asin_error, skipped = collect_asin(conn, clients, request, scope, asin, day, number)
            if skipped:
                # This target is no longer monitored: no snapshot and no further paid call for it, but the other
                # enabled ASINs of the scope are still collected.
                skipped_targets += 1
                continue
            error_code = error_code or asin_error
            completed += 1
            conn.execute('UPDATE ops.refresh_request SET progress=%s WHERE request_id=%s',
                         (completed / len(asins), request))
            conn.commit()
    except Exception as exc:  # noqa: BLE001 - a database or collector error is recorded and ends this scope
        conn.rollback()
        error_code = 'COLLECTION_FAILED_' + type(exc).__name__
    state = 'stopped' if skipped_targets else 'failed' if error_code else 'completed'
    notes = ['dailySnapshot', 'fallbackOnlyOnFailure']
    if skipped_targets:
        # The run is never reported as a complete snapshot of the configured watchlist when a target was skipped
        # because it had just been disabled or removed.
        notes.append('skippedDisabledTargets')
    finish_request(conn, request, state, 'CONFIGURATION_CHANGED' if skipped_targets else error_code,
                   'Collection incomplete' if (error_code or skipped_targets) else None, notes, day)
    return {'requestId': request, 'status': state, 'channel': channel, 'businessDate': day.isoformat(),
            'completedAsins': completed, 'skippedAsins': skipped_targets, 'expectedAsins': len(asins),
            'progress': (completed + skipped_targets) / len(asins) if asins else None,
            'error': error_code, 'notes': notes}


def completion_record(receipt, project, site):
    """The single final record of ONE request, written to this instance's own log.

    The API closes a request only with this record read from the exact bound instance. It names the request, the scope,
    the channel and the business time zone, so a record of another request, scope or deployment can never be mistaken
    for it. No free-form provider text, SQL value or credential is ever placed here.
    """
    return {'event': 'competitorMonitoring.complete', 'schemaVersion': 1,
            'capabilityKey': 'competitorMonitoring', 'channel': receipt['channel'],
            'requestId': receipt['requestId'], 'projectId': project, 'siteCode': site,
            'state': receipt['status'], 'progress': receipt['progress'],
            'expectedAsins': receipt['expectedAsins'], 'completedAsins': receipt['completedAsins'],
            'skippedAsins': receipt['skippedAsins'],
            'errorCode': receipt['error'] or ('CONFIGURATION_CHANGED' if receipt['status'] == 'stopped' else None),
            'timezone': 'Asia/Shanghai', 'notes': receipt['notes']}


def run(manual=False):
    """One pass. `manual=False` is the daily 09:10 entry; `manual=True` consumes only pending manual requests.

    The two entries share this code, the single execution lock and the single tunnel port, but never each other's
    queue: the daily entry creates the snapshot work of every enabled watchlist, the manual entry collects only the
    scopes an operator explicitly submitted and creates no scheduled work at all.
    """
    if not isinstance(manual, bool):
        raise RuntimeError('INVALID_ENTRY_FLAG')
    import psycopg
    from tunnel import postgres_tunnel
    runtime = json.loads(Path(__file__).with_name('competitor_monitoring_runtime.json').read_text(encoding='utf-8-sig'))
    if runtime.get('execution_enabled') is not True or runtime.get('scope_confirmed') is not True:
        raise RuntimeError('EXECUTION_NOT_AUTHORIZED')
    if runtime.get('timezone') != 'Asia/Shanghai':
        raise RuntimeError('INVALID_TIMEZONE')
    config_path = Path(runtime['config_path'])
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    day = datetime.now(CHINA).date()
    channel = 'manual' if manual else 'schedule'
    clients = {}
    failures = 0
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=TUNNEL_PORT), psycopg.connect(
            **{**config['postgres'], 'host': '127.0.0.1', 'port': TUNNEL_PORT}) as conn:
        if not acquire_lock(conn, manual):
            print(json.dumps({'status': 'idle', 'reason': 'ALREADY_RUNNING', 'channel': channel}))
            return 1 if manual else 0
        interrupted = interrupted_requests(conn)
        if interrupted:
            print(json.dumps({'status': 'interrupted', 'channel': channel, 'requests': interrupted}))
        jobs = []
        if manual:
            for request, project, site in conn.execute(MANUAL_PENDING_SQL).fetchall():
                jobs.append({'request': request, 'project': project, 'site': site, 'claim': True})
        else:
            for project, site in conn.execute(DAILY_SCOPES_SQL).fetchall():
                request = 'cm_' + uuid.uuid4().hex
                created = conn.execute(
                    "INSERT INTO ops.refresh_request (request_id, project_id, site_code, module_key, channel, provider_id, "
                    "interface_id, state, requested_at, started_at, requested_weeks, business_date) "
                    "VALUES (%s, %s, %s, 'competitorMonitoring', 'schedule', 'sellersprite', %s, 'processing', now(), now(), "
                    "1, %s) ON CONFLICT DO NOTHING RETURNING request_id",
                    (request, project, site, interface_of('sellersprite'), day)).fetchone()
                conn.commit()
                if not created:
                    # The daily run of this scope already exists; its paid calls are never repeated.
                    continue
                jobs.append({'request': request, 'project': project, 'site': site, 'claim': False})
        for job in jobs:
            request, project, site = job['request'], job['project'], job['site']
            if job['claim'] and not claim_manual_request(conn, request, day):
                print(json.dumps({'status': 'skipped', 'reason': 'ALREADY_CLAIMED', 'channel': channel,
                                  'requestId': request}))
                continue
            row = conn.execute(SCOPE_ASINS_SQL, (project, site)).fetchone()
            asins = list(row[0]) if row and row[0] else []
            if not asins:
                # The scope was removed, paused or emptied after the request was accepted. Nothing is dispatched and
                # the request is closed explicitly, so it can never stay open and block the next daily run.
                finish_request(conn, request, 'failed', 'NO_ENABLED_TARGETS',
                               'No provider call was made: the scope has no enabled target any more.', ['notSent'], day)
                print(json.dumps({'status': 'failed', 'channel': channel, 'requestId': request,
                                  'projectId': project, 'siteCode': site, 'error': 'NO_ENABLED_TARGETS'}))
                failures += 1
                continue
            receipt = process_scope(conn, clients, request, project, site, asins, day, channel)
            print(json.dumps(receipt))
            print(json.dumps(completion_record(receipt, project, site)))
            failures += int(receipt['status'] == 'failed')
    return 1 if failures else 0
