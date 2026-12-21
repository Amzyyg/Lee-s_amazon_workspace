"""Market traffic collection for exactly one project+site scope at a time.

The planner, the adapter contracts, the billing rules and the receipt are pure so they can be checked offline
(`check_market_traffic.py`). Every runtime import (psycopg, the tunnel, the HTTP transport) stays inside
`execute()`, which runs only after the runtime authorization file passes.

Locked rules implemented here
  * one keyword is one provider request; several keywords of one scope never share a request and no request is
    ever batched across scopes, providers or projects;
  * failover is only within the SAME provider and only on a confirmed credential rejection; a timeout, a network
    error, a 5xx or an ambiguous body ends the attempt and stops (no second key, no second provider);
  * the first collection and every later collection request the latest FIVE complete source weeks; the window is
    whatever source periods the provider actually returned, never a cron-derived or local-calendar week;
  * a real zero stays zero, a missing week stays missing, and a previously stored week is never deleted;
  * a complete provider response is written to raw before any transformation, and no credential, token or
    credential-bearing query string reaches raw, a log line or an error message;
  * the completion receipt is the only terminal evidence the API accepts.
"""
import json
import re
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_CEILING
from pathlib import Path
from zoneinfo import ZoneInfo

import sellersprite_v2 as sv

TIMEZONE = 'Asia/Shanghai'
CAPABILITY = 'marketTraffic'
EVENT = 'marketTraffic.complete'
SCHEMA_VERSION = 1
RUNTIME_FILE = 'market_traffic_runtime.json'
TUNNEL_PORT = 16973
COMPLETE_WEEKS = 5
WEEK_LENGTH_DAYS = 6

# Documented catalogued interface per provider. `state` is the contract state of the official evidence:
# schemaUnconfirmed means the MCP request/response shape has not been obtained, so the adapter refuses before any
# billable business call.
INTERFACES = {
    'xydc': {
        'interface_id': 'xydc:get_keyword_aba_trends',
        'unit': 'credits',
        'state': 'schemaUnconfirmed',
        'reason': 'XYDC_MCP_SCHEMA_UNCONFIRMED',
    },
    'sellersprite': {
        'interface_id': 'sellersprite:keyword_aba_trend',
        'unit': 'request',
        'state': 'documented',
        'reason': None,
    },
    'sorftime-legacy': {
        'interface_id': 'sorftime-legacy:keyword_trend',
        'unit': 'callConsumption',
        'state': 'documented',
        'reason': None,
    },
}

# Documented site vocabulary of this feature translated to each provider's own site token. sellersprite keeps the
# literal marketplace token; sorftime documents GB for the United Kingdom.
PROVIDER_SITE = {
    'sellersprite': {'UK': 'UK', 'DE': 'DE', 'FR': 'FR', 'IT': 'IT', 'ES': 'ES'},
    'sorftime-legacy': {'UK': 'GB', 'DE': 'DE', 'FR': 'FR', 'IT': 'IT', 'ES': 'ES'},
}

SITES = ('UK', 'DE', 'FR', 'IT', 'ES')

ERROR_CREDENTIAL_REJECTED = 'CREDENTIAL_REJECTED'
ERROR_TIMEOUT = 'TIMEOUT'
ERROR_HTTP = 'HTTP_ERROR'
ERROR_AMBIGUOUS = 'AMBIGUOUS_RESPONSE'
ERROR_CONTRACT = 'ADAPTER_CONTRACT_UNCONFIRMED'
ERROR_PLAN = 'PLAN_REJECTED'
ERROR_UNEXPECTED = 'RESPONSE_CONTRACT_UNEXPECTED'

# Only a confirmed credential rejection moves to the next key of the same provider. Everything else stops.
FAILOVER_ERRORS = frozenset({ERROR_CREDENTIAL_REJECTED})

SETTLEMENT_NOTE = 'XYDC_SETTLEMENT_DELAY'


class PlanError(Exception):
    """A rejected plan or contract; the message is a stable upper-case code, never upstream content."""


def sanitized_code(exc):
    """Error class or plan code only; upstream bodies and exception messages never reach a log line.

    The database SQLSTATE is appended when the exception carries one: a refusal such as insufficient_privilege is
    otherwise indistinguishable from any other failure once the message itself is withheld.
    """
    if isinstance(exc, PlanError) and re.fullmatch(r'[A-Z0-9_]+', str(exc)):
        return str(exc)
    name = type(exc).__name__
    if not re.fullmatch(r'[A-Za-z0-9_]+', name):
        name = 'EXCEPTION'
    sqlstate = getattr(exc, 'sqlstate', None)
    if isinstance(sqlstate, str) and re.fullmatch(r'[0-9A-Z]{5}', sqlstate):
        return name + ':' + sqlstate
    return name


def parse_iso_date(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def source_week(period_from):
    """The exact source period of one week start: [period_from, period_from + 6 days]."""
    return period_from, period_from + timedelta(days=WEEK_LENGTH_DAYS)


def is_complete_week(period_from, business_date):
    """A week is complete when its source period end is strictly before the business date of the attempt."""
    return source_week(period_from)[1] < business_date


def latest_complete_weeks(week_starts, business_date, count=COMPLETE_WEEKS):
    """Newest `count` complete source weeks on the grid the provider itself reported, ascending.

    The grid is anchored on the newest reported week start, so no local calendar week is invented. A week whose
    period has not ended before the business date is never selected.
    """
    starts = sorted({start for start in week_starts if start is not None and is_complete_week(start, business_date)})
    if not starts:
        return []
    # Anchor on the newest COMPLETE week: a provider that already reports the still-running week must not cost one of
    # the five complete weeks of the window.
    anchor = starts[-1]
    candidates = [anchor - timedelta(days=7 * offset) for offset in range(count)]
    return [start for start in sorted(candidates) if is_complete_week(start, business_date)]


def missing_weeks(expected, returned):
    """Expected source weeks that the provider did not return, ascending. Never zero-filled."""
    returned_starts = {start for start in returned if start is not None}
    return [start for start in expected if start not in returned_starts]


def week_payload(weeks):
    return [{'periodFrom': start.isoformat(), 'periodTo': source_week(start)[1].isoformat()} for start in weeks]


def numeric_or_none(value):
    """Provider numbers are strings; a non-numeric value stays None instead of becoming zero."""
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, Decimal)):
        return Decimal(value)
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, str):
        text = value.strip().replace(',', '')
        if not text or not re.fullmatch(r'-?\d+(\.\d+)?', text):
            return None
        return Decimal(text)
    return None


def integer_or_none(value):
    number = numeric_or_none(value)
    if number is None:
        return None
    try:
        return int(number)
    except (ValueError, OverflowError):
        return None


def billable_quantity(provider_id, keyword_count, weeks):
    """Official counting rule of the provider in its own native unit.

    xydc: ceil(keywordCount * queriedWeeks / 20) Credits per billable request.
    sellersprite: one HTTP request is one quota occurrence, and this adapter sends one request per keyword.
    sorftime-legacy: weekly mode (type=1) costs 10 调用消耗 per call, one call per keyword.
    """
    if keyword_count < 1:
        raise PlanError('NO_KEYWORDS')
    if provider_id == 'xydc':
        # ceil(keywordCount * queriedWeeks / 20) Credits per billable request, as an integer amount of Credits.
        return 'credits', (Decimal(keyword_count * weeks) / Decimal(20)).to_integral_value(rounding=ROUND_CEILING)
    if provider_id == 'sellersprite':
        return 'request', Decimal(keyword_count)
    if provider_id == 'sorftime-legacy':
        return 'callConsumption', Decimal(10 * keyword_count)
    raise PlanError('UNKNOWN_PROVIDER')


def attempt_charge(provider_id, keyword_count, weeks, outcome):
    """(unit, quantity string or None, charge state) for one attempt.

    A sent request that produced a documented response is 'estimated' by the official rule; a sent attempt whose
    outcome is not observable stays 'unknown' with a null quantity; an attempt that was provably never sent is
    'notCharged' with quantity 0.
    """
    unit, quantity = billable_quantity(provider_id, keyword_count, weeks)
    if outcome == 'notSent':
        return unit, '0', 'notCharged'
    if outcome in ('succeeded', 'empty'):
        return unit, format_quantity(quantity), 'estimated'
    return unit, None, 'unknown'


def format_quantity(value):
    quantized = Decimal(value).quantize(Decimal('0.0001'), rounding=ROUND_CEILING)
    return format(quantized.normalize(), 'f')


def advance_key(current_index, key_count, error_code):
    """Index of the next key of the SAME provider, or None when the attempt must stop."""
    if error_code not in FAILOVER_ERRORS:
        return None
    if current_index + 1 >= key_count:
        return None
    return current_index + 1


def scope_identity(request):
    """The strict attribution of one request: project + site + module.

    Identical keyword text in A/DE, A/FR and B/DE stays three independent requests, three independent ledger
    attributions and three independent stored week sets.
    """
    return (request['project_id'], request['site_code'], request.get('module_key', CAPABILITY))


def interface_for(provider_id):
    entry = INTERFACES.get(provider_id)
    if entry is None:
        raise PlanError('UNKNOWN_PROVIDER')
    return entry


def build_request(provider_id, keyword, site_code, secret):
    """The documented request of one provider call. Credentials stay inside this transport description.

    Returns (arguments, headers, url_credential). `url_credential` is the provider-mandated query-string key of
    sorftime; it is never logged, never stored in raw and never echoed in an error.
    """
    if not isinstance(keyword, str) or not keyword.strip():
        raise PlanError('EMPTY_KEYWORD')
    if site_code not in SITES:
        raise PlanError('INVALID_SITE')
    if not isinstance(secret, str) or not secret:
        raise PlanError('MISSING_CREDENTIAL')
    entry = interface_for(provider_id)
    if entry['state'] != 'documented':
        # Fail closed BEFORE any billable business call: no request, no cost, no data.
        raise PlanError(ERROR_CONTRACT)

    if provider_id == 'sellersprite':
        site = PROVIDER_SITE[provider_id][site_code]
        arguments = {'marketplace': site, 'keyword': keyword, 'granularity': 'WEEK',
                     'metrics': ['abaRank', 'abaSearchVolume']}
        return arguments, {'secret-key': secret}, None
    if provider_id == 'sorftime-legacy':
        site = PROVIDER_SITE[provider_id][site_code]
        arguments = {'keyword': keyword, 'keyword_support_site': site, 'type': 1}
        return arguments, {}, secret
    raise PlanError(ERROR_CONTRACT)


def build_mcp_body(provider_id, arguments):
    """MCP tools/call envelope. The transport is standard MCP; the arguments are only the documented ones."""
    entry = interface_for(provider_id)
    tool = entry['interface_id'].split(':', 1)[1]
    return {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call',
            'params': {'name': tool, 'arguments': arguments}}


def redact(text, secret, url_credential=None):
    """Remove any credential value from a message before it can be logged or stored."""
    for value in (secret, url_credential):
        if isinstance(value, str) and value:
            text = text.replace(value, '[REDACTED]')
    return text


def extract_payload(body):
    """Locate the business payload of an MCP reply without inventing fields.

    Only the standard MCP envelope positions are inspected: `result.structuredContent` and JSON text content of
    `result.content[]`. Anything else is a contract mismatch and fails clearly.
    """
    if not isinstance(body, dict):
        raise PlanError(ERROR_UNEXPECTED)
    result = body.get('result')
    if not isinstance(result, dict):
        raise PlanError(ERROR_UNEXPECTED)
    structured = result.get('structuredContent')
    if isinstance(structured, dict):
        return structured
    content = result.get('content')
    if isinstance(content, list):
        for item in content:
            if isinstance(item, dict) and item.get('type') == 'text' and isinstance(item.get('text'), str):
                try:
                    parsed = json.loads(item['text'])
                except json.JSONDecodeError:
                    continue
                if isinstance(parsed, (dict, list)):
                    return parsed
    raise PlanError(ERROR_UNEXPECTED)


def sellersprite_week_start(row):
    """A V2 WEEK point date is the provisional Saturday week end (yyyy-MM-dd)."""
    end = parse_iso_date(row.get('date'))
    if end is None or end.weekday() != 5:
        raise PlanError(ERROR_UNEXPECTED)
    return end - timedelta(days=WEEK_LENGTH_DAYS)


def parse_sellersprite_rows(payload):
    """Documented V2 series.abaRank and series.abaSearchVolume joined on ISO point dates."""
    if not isinstance(payload, dict):
        raise PlanError(ERROR_UNEXPECTED)
    series = payload.get('series')
    if not isinstance(series, dict):
        raise PlanError(ERROR_UNEXPECTED)
    ranks = series.get('abaRank', [])
    volumes = series.get('abaSearchVolume', [])
    if not isinstance(ranks, list) or not isinstance(volumes, list):
        raise PlanError(ERROR_UNEXPECTED)

    values = {}
    for rows, key in ((ranks, 'aba_rank'), (volumes, 'search_volume')):
        series_values = {}
        for point in rows:
            if not isinstance(point, dict):
                raise PlanError(ERROR_UNEXPECTED)
            start = sellersprite_week_start(point)
            if start in series_values:
                raise PlanError(ERROR_UNEXPECTED)
            series_values[start] = point.get('value')
        values[key] = series_values

    points = []
    for start in sorted(set(values['aba_rank']) | set(values['search_volume'])):
        points.append({
            'period_from': start,
            'search_volume': numeric_or_none(values['search_volume'].get(start)),
            'aba_rank': integer_or_none(values['aba_rank'].get(start)),
        })
    return points

def parse_sorftime_flat(flat):
    """A flat [period, value, ...] array of weekly week-start dates (yyyyMMdd), strictly pairwise."""
    if flat is None:
        return {}
    if not isinstance(flat, list) or len(flat) % 2 != 0:
        raise PlanError(ERROR_UNEXPECTED)
    values = {}
    for index in range(0, len(flat), 2):
        period, value = flat[index], flat[index + 1]
        if not isinstance(period, str) or not re.fullmatch(r'\d{8}', period):
            continue
        try:
            start = datetime.strptime(period, '%Y%m%d').date()
        except ValueError:
            continue
        values[start] = value
    return values


def parse_sorftime_payload(payload):
    """Documented fields: keyword, search_volume_trend, rank_trend (weekly mode returns no CPC)."""
    if not isinstance(payload, dict):
        raise PlanError(ERROR_UNEXPECTED)
    volume = parse_sorftime_flat(payload.get('search_volume_trend'))
    rank = parse_sorftime_flat(payload.get('rank_trend'))
    points = []
    for start in sorted(volume):
        points.append({
            'period_from': start,
            'search_volume': numeric_or_none(volume[start]),
            'aba_rank': integer_or_none(rank.get(start)),
        })
    return points


def parse_response(provider_id, payload):
    if provider_id == 'sellersprite':
        return parse_sellersprite_rows(payload)
    if provider_id == 'sorftime-legacy':
        return parse_sorftime_payload(payload)
    raise PlanError(ERROR_CONTRACT)


def select_window(points, business_date, count=COMPLETE_WEEKS):
    """Split the provider points into the stored window and the missing weeks of that window."""
    if not points:
        return [], [], []
    week_starts = [point['period_from'] for point in points if is_complete_week(point['period_from'], business_date)]
    expected = latest_complete_weeks(week_starts, business_date, count)
    kept = []
    for start in expected:
        match = next((point for point in points if point['period_from'] == start), None)
        if match is not None:
            kept.append(match)
    missing = missing_weeks(expected, [point['period_from'] for point in kept])
    return kept, missing, expected


def progress_fraction(done, total):
    if total <= 0:
        return None
    value = Decimal(done) / Decimal(total)
    return format(value.quantize(Decimal('0.0001')), 'f')


def build_receipt(request, provider_id, interface_id, weeks_requested, weeks_persisted, empty_result, errors,
                  missing, window_from, window_to, target_instance, expected_scopes, completed_scopes,
                  notes=None, progress=None):
    """One `marketTraffic.complete` record; the API verifies exactly this record for exactly this request."""
    return {
        'event': EVENT,
        'schemaVersion': SCHEMA_VERSION,
        'targetInstance': target_instance,
        'capabilityKey': CAPABILITY,
        'requestId': request['request_id'],
        'projectId': request['project_id'],
        'siteCode': request['site_code'],
        'timezone': TIMEZONE,
        'providerId': provider_id,
        'interfaceId': interface_id,
        'resolvedWindowFrom': window_from,
        'resolvedWindowTo': window_to,
        'weeksRequested': weeks_requested,
        'weeksPersisted': weeks_persisted,
        'emptyResult': bool(empty_result),
        'expectedScopes': expected_scopes,
        'completedScopes': completed_scopes,
        'missingWeeks': week_payload(missing),
        'notes': list(notes or []),
        'progress': progress if progress is not None else progress_fraction(completed_scopes, expected_scopes),
        'errors': list(errors),
    }


# ---------------------------------------------------------------------- runtime authorization


def read_runtime(folder=None):
    path = Path(folder) if folder is not None else Path(__file__).resolve().parent
    path = path / RUNTIME_FILE
    if not path.is_file():
        raise PlanError('RUNTIME_FILE_MISSING')
    return json.loads(path.read_text(encoding='utf-8-sig'))


def validate_runtime(runtime):
    """One deployment identity, one timezone, one private configuration path; anything else fails closed."""
    if runtime.get('execution_enabled') is not True:
        raise PlanError('EXECUTION_NOT_AUTHORIZED')
    if runtime.get('scope_confirmed') is not True:
        raise PlanError('SCOPE_NOT_CONFIRMED')
    if runtime.get('timezone') != TIMEZONE:
        raise PlanError('TIMEZONE_NOT_VERIFIED')
    if not isinstance(runtime.get('target_instance'), str) or not runtime['target_instance']:
        raise PlanError('TARGET_INSTANCE_REQUIRED')
    if not runtime.get('config_path'):
        raise PlanError('CONFIG_PATH_REQUIRED')
    return runtime


# ---------------------------------------------------------------------- execution


def plan_scope(keywords, keys, provider_id):
    """A scope is collectable only with active keywords, a documented provider and at least one active key."""
    if not keywords:
        raise PlanError('NO_KEYWORDS')
    entry = interface_for(provider_id)
    if entry['state'] != 'documented':
        raise PlanError(ERROR_CONTRACT)
    if not keys:
        raise PlanError('CREDENTIALS_MISSING')
    return {'provider_id': provider_id, 'interface_id': entry['interface_id'],
            'keywords': list(keywords), 'keys': list(keys)}


def execute(task, sink=print):
    """Collect every scope of this instance once. Runtime imports stay inside this function."""
    import psycopg

    from tunnel import postgres_tunnel

    runtime = task['runtime']
    config_path = Path(runtime['config_path'])
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    postgres = {**config['postgres'], 'host': '127.0.0.1', 'port': TUNNEL_PORT}
    state = config_path.parent / 'collector-state'
    state.mkdir(mode=0o700, exist_ok=True)

    receipts = []
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=TUNNEL_PORT), \
            psycopg.connect(**postgres, autocommit=False) as conn:
        requests = open_requests(conn)
        # An instance that finds pending manual work is a manual instance: it must not touch any other scope.
        scopes = requests if requests else create_scheduled_requests(conn)
        expected = len(scopes)
        completed = 0
        for request in scopes:
            receipt = collect_request(conn, runtime, request, sink=sink)
            receipt['expectedScopes'] = expected
            receipt['completedScopes'] = 1 if receipt['weeksPersisted'] > 0 or receipt['emptyResult'] else 0
            receipt['progress'] = progress_fraction(completed + receipt['completedScopes'], expected)
            persist_request(conn, receipt)
            receipts.append(receipt)
            completed += receipt['completedScopes']
            line = dict(receipt)
            line['expectedScopes'] = expected
            line['completedScopes'] = completed
            line['progress'] = progress_fraction(completed, expected)
            sink(json.dumps(line))
        if not scopes:
            sink(json.dumps({'status': 'idle', 'reason': 'NO_CONFIGURED_SCOPE'}))
    return receipts


def open_requests(conn):
    rows = conn.execute(
        "SELECT request_id, project_id, site_code, requested_weeks FROM ops.refresh_request "
        "WHERE module_key = 'marketTraffic' AND state = 'pending' AND channel = 'manual' "
        "ORDER BY requested_at").fetchall()
    return [{'request_id': row[0], 'project_id': row[1], 'site_code': row[2], 'requested_weeks': row[3]}
            for row in rows]


def create_scheduled_requests(conn):
    """Weekly refresh: every configured scope gets its own schedule request row, so consumption and state stay
    attributed to the exact project+site even though one instance does the work."""
    scopes = conn.execute(
        "SELECT s.project_id, s.site_code FROM ops.project_site s "
        "JOIN ops.project p ON p.project_id = s.project_id AND p.removed_at IS NULL "
        "WHERE s.removed_at IS NULL AND s.primary_provider_id IS NOT NULL "
        "AND EXISTS (SELECT 1 FROM ops.traffic_keyword k WHERE k.project_id = s.project_id "
        "            AND k.site_code = s.site_code AND k.removed_at IS NULL) "
        "ORDER BY s.project_id, s.site_code").fetchall()
    requests = []
    for project_id, site_code in scopes:
        open_row = conn.execute(
            "SELECT request_id FROM ops.refresh_request WHERE project_id = %s AND site_code = %s "
            "AND module_key = 'marketTraffic' AND state IN ('pending', 'processing')",
            (project_id, site_code)).fetchone()
        if open_row:
            requests.append({'request_id': open_row[0], 'project_id': project_id, 'site_code': site_code,
                             'requested_weeks': COMPLETE_WEEKS})
            continue
        # request_id is a global primary key, so one batch must never hand two scopes the same id: two projects can
        # share a site and be inserted in the same second, so the id is opaque instead of timestamp+site derived.
        request_id = 'mts_' + uuid.uuid4().hex
        conn.execute(
            "INSERT INTO ops.refresh_request (request_id, project_id, site_code, module_key, channel, provider_id, "
            "interface_id, state, requested_at, requested_weeks) "
            "SELECT %s, %s, %s, 'marketTraffic', 'schedule', s.primary_provider_id, NULL, 'pending', now(), %s "
            "FROM ops.project_site s WHERE s.project_id = %s AND s.site_code = %s",
            (request_id, project_id, site_code, COMPLETE_WEEKS, project_id, site_code))
        requests.append({'request_id': request_id, 'project_id': project_id, 'site_code': site_code,
                         'requested_weeks': COMPLETE_WEEKS})
    conn.commit()
    return requests


def scope_config(conn, request):
    row = conn.execute(
        "SELECT primary_provider_id FROM ops.project_site WHERE project_id = %s AND site_code = %s "
        "AND removed_at IS NULL", (request['project_id'], request['site_code'])).fetchone()
    provider_id = row[0] if row else None
    keywords = [item[0] for item in conn.execute(
        "SELECT keyword FROM ops.traffic_keyword WHERE project_id = %s AND site_code = %s AND removed_at IS NULL "
        "ORDER BY created_at, keyword_id", (request['project_id'], request['site_code'])).fetchall()]
    # The ring is global: one ordered key ring per provider, shared by every project, site and module. The scope only
    # decides WHICH provider is called; it never owns, copies or inherits a key.
    keys = [(item[0], item[1]) for item in conn.execute(
        "SELECT credential_id, secret FROM ops.service_credential "
        "WHERE provider_id = %s AND state = 'active' "
        "ORDER BY priority, created_at, credential_id",
        (provider_id,)).fetchall()] if provider_id else []
    return provider_id, keywords, keys


def collect_request(conn, runtime, request, sink=print):
    """One scope: every keyword once, with same-provider key failover only on a confirmed credential rejection."""
    business_date = datetime.now(ZoneInfo(TIMEZONE)).date()
    provider_id, keywords, keys = scope_config(conn, request)
    errors = []
    notes = []
    persisted = 0
    missing = []
    window_from = None
    window_to = None
    empty_result = False

    if provider_id is None:
        keywords, keys = [], []
    try:
        if provider_id is None:
            raise PlanError('NO_PRIMARY_PROVIDER')
        plan = plan_scope(keywords, keys, provider_id)
    except PlanError as exc:
        code = sanitized_code(exc)
        request['provider_id'] = provider_id or 'unknown'
        request['interface_id'] = interface_of(provider_id) or 'unknown'
        # A provably unsent attempt is recorded honestly: notCharged with quantity 0, in the provider's own unit.
        try:
            unit, quantity = billable_quantity(provider_id or 'sellersprite', max(len(keywords), 1),
                                               request['requested_weeks'])
        except PlanError:
            unit, quantity = 'credits', Decimal(0)
        record_ledger(conn, request, 1, business_date, 'notSent', code, unit, '0', 'notCharged', None, notes)
        conn.commit()
        return build_receipt(request, provider_id, interface_of(provider_id), request['requested_weeks'], 0, False,
                             [code], [], None, None, runtime['target_instance'], 1, 0,
                             notes=['adapterUnconfirmed'] if code == ERROR_CONTRACT else [])
    request['provider_id'] = plan['provider_id']
    request['interface_id'] = plan['interface_id']

    for index, keyword in enumerate(plan['keywords'], start=1):
        outcome = collect_keyword(conn, runtime, request, plan, keyword, business_date, index, errors, notes)
        if outcome is None:
            continue
        persisted += outcome['persisted']
        missing.extend(outcome['missing'])
        empty_result = empty_result or outcome['empty']
        window_from, window_to = merge_window(window_from, window_to, outcome['window_from'], outcome['window_to'])

    publish(conn, request, provider_id)
    missing = sorted({start for start in missing})
    if missing:
        notes.append('missingSourceWeeks')
    if empty_result and persisted == 0:
        notes.append('noUpstreamWeekPublished')
    if persisted > 0 and not missing:
        notes.append('sourceWeeksPersisted')
    if provider_id == 'xydc':
        notes.append(SETTLEMENT_NOTE)
    conn.commit()
    return build_receipt(request, provider_id, plan['interface_id'], request['requested_weeks'], persisted,
                         empty_result and persisted == 0, errors, missing, window_from, window_to,
                         runtime['target_instance'], 1, 1 if (persisted or empty_result) else 0, notes=notes)


def interface_of(provider_id):
    entry = INTERFACES.get(provider_id)
    return entry['interface_id'] if entry else None


def merge_window(window_from, window_to, start, end):
    if start is None:
        return window_from, window_to
    low = start if window_from is None or start < window_from else window_from
    high = end if window_to is None or end > window_to else window_to
    return low, high


def collect_keyword(conn, runtime, request, plan, keyword, business_date, attempt_no, errors, notes):
    """Send one keyword to exactly one provider, advancing to the next key only on a credential rejection."""
    provider_id = plan['provider_id']
    keys = plan['keys']
    index = 0
    while index < len(keys):
        key_id, secret = keys[index]
        url_credential = None
        sent = False
        response = None
        try:
            arguments, headers, url_credential = build_request(provider_id, keyword, request['site_code'], secret)
            body = build_mcp_body(provider_id, arguments)
            started_at = datetime.now(ZoneInfo(TIMEZONE))
            sent = True
            response = send(provider_id, body, headers, url_credential)
            received_at = datetime.now(ZoneInfo(TIMEZONE))
            if isinstance(response, sv.CallResult):
                status = response.status
                error = response.error_code
                payload = response.envelope if response.envelope is not None else (
                    {'responseText': response.text} if response.text is not None else None)
            else:
                status, payload, error = response
            response_id = record_raw(conn, request, attempt_no, provider_id, plan['interface_id'], keyword,
                                     request['requested_weeks'], status, started_at, received_at, payload, error)
            if error is not None:
                record_ledger(conn, request, attempt_no, business_date, 'failed', error,
                              *charge(provider_id, plan, request, 'failed', response), key_id, notes)
                errors.append({'keyword': keyword, 'error': error})
                next_index = advance_key(index, len(keys), error)
                if next_index is None:
                    conn.commit()
                    return None
                # A confirmed rejection is a fact about the credential itself, so it is recorded once for every consumer:
                # the credential leaves the ring (state='invalid') and is never retried, and the next key of the SAME
                # provider is used. A timeout or network error is not evidence and changes nothing.
                mark_credential_invalid(conn, key_id, error, secret)
                index = next_index
                continue

            points = parse_response(provider_id, extract_payload(payload))
            kept, missing, expected = select_window(points, business_date, request['requested_weeks'])
            if not kept:
                record_ledger(conn, request, attempt_no, business_date, 'empty', None,
                              *charge(provider_id, plan, request, 'empty', response), key_id, notes)
                conn.commit()
                return {'persisted': 0, 'missing': missing, 'expected': expected, 'empty': True,
                        'window_from': None, 'window_to': None}
            persist_weeks(conn, request, provider_id, keyword, kept, response_id)
            record_ledger(conn, request, attempt_no, business_date, 'succeeded', None,
                          *charge(provider_id, plan, request, 'succeeded', response), key_id, notes)
            conn.commit()
            kept_starts = [point['period_from'] for point in kept]
            return {'persisted': len(kept), 'missing': missing, 'expected': expected, 'empty': False,
                    'window_from': min(kept_starts).isoformat(),
                    'window_to': source_week(max(kept_starts))[1].isoformat()}
        except PlanError as exc:
            code = sanitized_code(exc)
            outcome = 'failed' if sent else 'notSent'
            record_ledger(conn, request, attempt_no, business_date, outcome, code,
                          *charge(provider_id, plan, request, outcome, response), key_id, notes)
            errors.append({'keyword': keyword, 'error': code})
            conn.commit()
            return None
        except Exception as exc:  # noqa: BLE001 - upstream content never reaches the log
            # Roll back before recording: a failed statement leaves the transaction aborted, and writing the failure row
            # on it raises InFailedSqlTransaction, which hides both the real cause and the honest attempt record.
            conn.rollback()
            record_ledger(conn, request, attempt_no, business_date, 'failed', ERROR_UNEXPECTED,
                          *charge(provider_id, plan, request, 'failed', response), key_id, notes)
            errors.append({'keyword': keyword, 'error': sanitized_code(exc)})
            conn.commit()
            return None
    return None


def mark_credential_invalid(conn, credential_id, error_code, secret):
    """Record a confirmed credential rejection on the shared ring; only FAILOVER_ERRORS qualifies."""
    if error_code not in FAILOVER_ERRORS:
        return False
    conn.execute(
        "UPDATE ops.service_credential SET state = 'invalid', last_invalid_at = now(), updated_at = now() "
        "WHERE credential_id = %s AND state = 'active' AND secret = %s", (credential_id, secret))
    return True


def charge(provider_id, plan, request, outcome, result=None):
    """One charge row per attempt; SellerSprite follows card 01's upstream-result charge when a result exists."""
    if isinstance(result, sv.CallResult):
        return sv.charge(result, plan['interface_id'].split(':', 1)[1])
    unit, quantity, state = attempt_charge(provider_id, len(plan['keywords']), request['requested_weeks'], outcome)
    return unit, quantity, state


def decode_mcp_response(text, request_id):
    """Decode JSON or the matching SSE message; preserve undecodable replies for diagnosis."""
    try:
        return json.loads(text), None
    except json.JSONDecodeError:
        pass
    # SellerSprite's official client accepts SSE as well as JSON. Match the response id, not a notification.
    replies = []
    for event in re.split(r'\n\s*\n', text.replace('\r\n', '\n')):
        data = '\n'.join(line[5:].lstrip(' ') for line in event.splitlines() if line.startswith('data:'))
        if not data:
            continue
        try:
            message = json.loads(data)
        except json.JSONDecodeError:
            continue
        if (isinstance(message, dict) and message.get('id') == request_id
                and ('result' in message or 'error' in message)):
            replies.append(message)
    if len(replies) == 1:
        return replies[0], None
    return {'responseText': text}, ERROR_AMBIGUOUS


def send(provider_id, body, headers, url_credential):
    """One provider call. SellerSprite uses the shared V2 client at 45s; Sorftime keeps its HTTPS POST."""
    import urllib.error
    import urllib.request

    if provider_id == 'sellersprite':
        params = body.get('params') or {}
        client = sv.SellerSpriteV2(headers.get('secret-key'))
        return client.call(params.get('name'), params.get('arguments'), 45)

    endpoint = {'sorftime-legacy': 'https://mcp.sorftime.com'}.get(provider_id)
    if endpoint is None:
        return None, None, ERROR_CONTRACT
    if url_credential is not None:
        endpoint = endpoint + '?key=' + url_credential
    request = urllib.request.Request(endpoint, data=json.dumps(body).encode('utf-8'), method='POST')
    request.add_header('Content-Type', 'application/json')
    request.add_header('Accept', 'application/json, text/event-stream')
    for name, value in headers.items():
        request.add_header(name, value)
    error = None
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            status = response.status
            text = response.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as exc:
        status = exc.code
        # HTTPError is also the response stream. Do not discard the provider's rejection details.
        try:
            text = exc.read().decode('utf-8', 'replace')
        finally:
            exc.close()
        error = ERROR_CREDENTIAL_REJECTED if status in (401, 403) else ERROR_HTTP
    except TimeoutError:
        return None, None, ERROR_TIMEOUT
    except urllib.error.URLError as exc:
        return None, None, ERROR_TIMEOUT if isinstance(exc.reason, TimeoutError) else ERROR_HTTP
    # Redact before parsing/persisting, including escaped echoes of a credential in a JSON error message.
    for credential in (*headers.values(), url_credential):
        if isinstance(credential, str) and credential:
            text = text.replace(json.dumps(credential, ensure_ascii=False)[1:-1], '[REDACTED]')
            text = text.replace(json.dumps(credential, ensure_ascii=True)[1:-1], '[REDACTED]')
            text = redact(text, credential)
    payload, decode_error = decode_mcp_response(text, body.get('id'))
    if error is not None:
        return status, payload, error
    if decode_error is not None:
        return status, payload, decode_error
    if isinstance(payload, dict):
        result = payload.get('result')
        if 'error' in payload or (isinstance(result, dict) and result.get('isError') is True):
            return status, payload, ERROR_UNEXPECTED
    return status, payload, None

def record_raw(conn, request, attempt_no, provider_id, interface_id, keyword, weeks, status, started_at, received_at,
               payload, error):
    """Save the complete response before any transformation and return its id.

    Deliberately no RETURNING clause: the collector role holds INSERT but not SELECT on raw.market_traffic_response, and
    PostgreSQL requires SELECT on the columns a RETURNING list names, so asking for the new id that way failed with
    insufficient_privilege after the provider request had already been sent. The identity is taken from this session's
    sequence state instead, which needs only the sequence USAGE the role already holds.
    """
    conn.execute(
        "INSERT INTO raw.market_traffic_response (request_id, attempt_no, provider_id, interface_id, project_id, "
        "site_code, requested_keywords, requested_weeks, http_status, request_started_at, received_at, payload, "
        "transport_meta, error_code) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (request['request_id'], attempt_no, provider_id, interface_id, request['project_id'], request['site_code'],
         [keyword], weeks, status, started_at, received_at, sv._json_dumps(payload) if payload is not None else None,
         json.dumps({'interfaceId': interface_id, 'method': 'tools/call'}), error))
    row = conn.execute(
        "SELECT currval(pg_get_serial_sequence('raw.market_traffic_response', 'response_id'))").fetchone()
    return row[0]


def persist_weeks(conn, request, provider_id, keyword, points, response_id):
    for point in points:
        period_from, period_to = source_week(point['period_from'])
        conn.execute(
            "INSERT INTO core.market_traffic_week (project_id, site_code, provider_id, keyword_id, keyword_text, "
            "period_from, period_to, search_volume, aba_rank, source_response_id, collected_at) "
            "VALUES (%s, %s, %s, NULL, %s, %s, %s, %s, %s, %s, now()) "
            "ON CONFLICT (project_id, site_code, provider_id, keyword_text, period_from, period_to) "
            "DO UPDATE SET search_volume = EXCLUDED.search_volume, aba_rank = EXCLUDED.aba_rank, "
            "source_response_id = EXCLUDED.source_response_id, collected_at = EXCLUDED.collected_at",
            (request['project_id'], request['site_code'], provider_id, keyword, period_from, period_to,
             point['search_volume'], point['aba_rank'], response_id))


def publish(conn, request, provider_id):
    """Publish the availability of the scope+provider; older weeks are never deleted."""
    values = conn.execute(
        "SELECT min(period_from), max(period_from), count(DISTINCT period_from) FROM core.market_traffic_week "
        "WHERE project_id = %s AND site_code = %s AND provider_id = %s",
        (request['project_id'], request['site_code'], provider_id)).fetchone()
    if not values or values[1] is None:
        return
    conn.execute(
        "INSERT INTO mart.market_traffic_publication (project_id, site_code, provider_id, latest_period_from, "
        "latest_period_to, week_count, updated_at) VALUES (%s, %s, %s, %s, %s, %s, now()) "
        "ON CONFLICT (project_id, site_code, provider_id) DO UPDATE SET latest_period_from = EXCLUDED.latest_period_from, "
        "latest_period_to = EXCLUDED.latest_period_to, week_count = EXCLUDED.week_count, updated_at = EXCLUDED.updated_at",
        (request['project_id'], request['site_code'], provider_id, values[1],
         source_week(values[1])[1], values[2]))


def record_ledger(conn, request, attempt_no, business_date, outcome, error_code, unit, quantity, charge_state,
                  key_id, notes):
    conn.execute(
        "INSERT INTO ops.usage_ledger (request_id, project_id, site_code, provider_id, interface_id, attempt_no, "
        "business_date, sent_at, outcome, error_code, unit, quantity, charge_state, credential_key_id, notes) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, now(), %s, %s, %s, %s, %s, %s, %s)",
        (request['request_id'], request['project_id'], request['site_code'], request.get('provider_id') or 'unknown',
         request.get('interface_id') or 'unknown', attempt_no, business_date, outcome, error_code, unit, quantity,
         charge_state, key_id, notes))


def persist_request(conn, receipt):
    """Finalize the request row the collector owns. The state is written only after the receipt line exists."""
    state = 'completed' if not receipt['errors'] and receipt['completedScopes'] >= 1 else 'failed'
    conn.execute(
        "UPDATE ops.refresh_request SET state = %s, started_at = coalesce(started_at, now()), finished_at = now(), "
        "resolved_window_from = %s, resolved_window_to = %s, error_code = %s, error_message = %s, notes = %s, "
        "missing_weeks = %s::jsonb, progress = %s WHERE request_id = %s",
        (state, receipt['resolvedWindowFrom'], receipt['resolvedWindowTo'],
         None if not receipt['errors'] else receipt['errors'][0]['error'],
         None if not receipt['errors'] else 'COLLECTION_INCOMPLETE',
         receipt['notes'], json.dumps(receipt['missingWeeks']), receipt['progress'], receipt['requestId']))
    conn.commit()


def run(runtime=None, sink=print):
    os_umask()
    if runtime is None:
        try:
            runtime = read_runtime()
        except Exception as exc:
            sink(json.dumps({'status': 'failed', 'error': sanitized_code(exc)}))
            return 1
    try:
        validate_runtime(runtime)
        receipts = execute({'runtime': runtime}, sink=sink)
    except Exception as exc:
        sink(json.dumps({'status': 'failed', 'error': sanitized_code(exc)}))
        return 1
    # Nothing to do is a successful idle pass: the weekly schedule must not report a failure when no scope has been
    # configured yet. A pass that did work must have verified every scope.
    verified = all(not receipt['errors'] for receipt in receipts) if receipts else True
    return 0 if verified else 1


def os_umask():
    import os
    os.umask(0o077)
