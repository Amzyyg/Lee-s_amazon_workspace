"""Pure request planning. No network, database, credentials or side effects."""
import copy
import json
import re
from datetime import date, timedelta
from pathlib import Path


class PlanError(RuntimeError):
    pass


def get(value, path, default=None):
    for key in path.split('.') if isinstance(path, str) else path:
        if isinstance(value, list) and str(key).isdecimal():
            value = value[int(key)] if int(key) < len(value) else default
        elif isinstance(value, dict):
            value = value.get(key, default)
        else:
            return default
    return value


def put(value, path, item):
    parts = path.split('.')
    for key in parts[:-1]:
        value = value.setdefault(key, {})
    value[parts[-1]] = item


def validate_catalog(doc, decisions):
    if decisions.get('query_only') is not True:
        raise PlanError('READ_ONLY_POLICY_REQUIRED')
    allowed = {}
    excluded = set(decisions['excluded_interfaces'])
    for spec in doc['interfaces']:
        endpoint = spec['endpoint']
        if (spec['id'] in excluded or spec['id'] in allowed or spec.get('access_mode') != 'read_only'
                or re.search(r'/(create|update|save|sync|confirm|delete|remove|enable|disable|execute|submit|approve)(/|$)', endpoint, re.I)):
            raise PlanError('NON_QUERY_OR_EXCLUDED_INTERFACE')
        allowed[spec['id']] = spec
    if any(s.get('dependency') and s['dependency']['parent'] not in allowed for s in allowed.values()):
        raise PlanError('EXCLUDED_PARENT_INTERFACE')
    return allowed


def load_contracts():
    doc = json.loads(Path(__file__).with_name('raw_contracts.json').read_text(encoding='utf-8'))
    decisions = json.loads(Path(__file__).with_name('raw_scope_decisions.json').read_text(encoding='utf-8'))
    return validate_catalog(doc, decisions)


def windows(spec, runtime, today, mode):
    if spec['policy'] in ('S', 'L') or not spec['date_fields']:
        return [None]
    first = date.fromisoformat(runtime['first_start'])
    fixed_end = date.fromisoformat(runtime['first_end'])
    end = fixed_end if mode == 'initial' else today - timedelta(days=1)
    if first > end or end >= today:
        raise PlanError('INVALID_DATE_WINDOW')
    if spec['policy'] == 'M':
        start = first.replace(day=1) if mode == 'initial' else (end.replace(day=1) - timedelta(days=1)).replace(day=1)
        if mode == 'daily' and runtime.get('last_complete_day') and not runtime.get('daily_only'):
            last = date.fromisoformat(runtime['last_complete_day'])
            missing_month = (last.replace(day=28) + timedelta(days=4)).replace(day=1)
            start = max(first.replace(day=1), min(start, missing_month))
        result = []
        while start <= end:
            result.append(start)
            start = (start.replace(day=28) + timedelta(days=4)).replace(day=1)
        return result
    start = max(first, end - timedelta(days=spec['lookback_days'] - 1))
    # Creation-date-only documents can change much later; never freeze them after 7/14 days.
    is_update_filter = any('updat' in f.lower() for f in spec['date_fields']) or spec['id'] == '168'
    if mode == 'initial' or (spec['policy'] == 'E' and not is_update_filter and not runtime.get('daily_only')):
        start = first
    if mode == 'daily' and runtime.get('last_complete_day') and not runtime.get('daily_only'):
        next_day = date.fromisoformat(runtime['last_complete_day']) + timedelta(days=1)
        start = max(first, min(start, next_day))
    return [start + timedelta(days=n) for n in range((end - start).days + 1)]


def scope_requests(spec, runtime):
    """Declared warehouse scopes of one interface, each with its own runtime id list.

    A contract that binds warehouses through `bindings` declares no scope and yields the single
    unnamed request it had before. A contract that must read disjoint warehouse groups declares
    `warehouse_scopes` instead, so one interface keeps them as separate publication scopes rather
    than merging them into one request. Ids stay in runtime config because they are account data;
    an empty or missing list fails closed.
    """
    scopes = spec.get('warehouse_scopes')
    if scopes is None:
        return [(None, [])]
    if not isinstance(scopes, list) or not scopes:
        raise PlanError('INVALID_WAREHOUSE_SCOPE')
    result, names = [], set()
    for scope in scopes:
        if not isinstance(scope, dict) or set(scope) != {'name', 'bindings'}:
            raise PlanError('INVALID_WAREHOUSE_SCOPE')
        name, bindings = scope['name'], scope['bindings']
        if not isinstance(name, str) or not name or name in names:
            raise PlanError('INVALID_WAREHOUSE_SCOPE')
        if not isinstance(bindings, dict) or not bindings or set(bindings) & set(spec['bindings']):
            raise PlanError('INVALID_WAREHOUSE_SCOPE')
        names.add(name)
        resolved = []
        for field, source in bindings.items():
            ids = [int(w) for w in runtime.get(source) or []]
            if not ids:
                raise PlanError('EXPLICIT_WAREHOUSES_REQUIRED')
            resolved.append((field, ids))
        result.append((name, resolved))
    return result


def warehouse_scope_name(spec, body, runtime):
    """The declared scope name of one planned request body, or None when the interface declares none.

    The name is stored on the collection batch so the read models can separate an interface's
    disjoint warehouse scopes from publication metadata instead of inferring scope from warehouse
    ids that happen to appear in the returned rows.
    """
    scopes = spec.get('warehouse_scopes')
    if scopes is None:
        return None
    for name, bindings in scope_requests(spec, runtime):
        if all(get(body, field) == ids for field, ids in bindings):
            return name
    raise PlanError('UNKNOWN_WAREHOUSE_SCOPE')


def plan_body(spec, variant, runtime, markets, market, day, scope_bindings):
    body = copy.deepcopy(spec['fixed'])
    body.update(copy.deepcopy(variant))
    for field, source in spec['bindings'].items():
        values = {'market_ids': [int(m) for m in markets], 'market_id': int(market) if market else None,
                  'warehouse_ids': [int(w) for w in runtime['warehouse_ids']]}
        if source == 'warehouse_ids' and not values[source]:
            raise PlanError('EXPLICIT_WAREHOUSES_REQUIRED')
        put(body, field, values[source])
    for field, value in scope_bindings:
        put(body, field, copy.deepcopy(value))
    if day is not None:
        if spec['policy'] == 'M':
            if spec['id'] == '173':
                body.update(year=str(day.year), month=str(day.month))
            else:
                for field in spec['date_fields']:
                    value = day.strftime('%Y-%m') if field in ('month', 'monthList', 'marketDate') else day.isoformat()
                    put(body, field, [value] if field == 'monthList' else value)
        else:
            for i, field in enumerate(spec['date_fields']):
                value = day.isoformat()
                if spec['date_formats'][i] == 'datetime':
                    value += ' 00:00:00' if i == 0 else ' 23:59:59'
                put(body, field, value)
    return body

def base_requests(spec, runtime, markets, day):
    scalar_market = 'market_id' in spec['bindings'].values()
    for _, scope_bindings in scope_requests(spec, runtime):
        for market in markets if scalar_market else [None]:
            for variant in spec['variants']:
                yield plan_body(spec, variant, runtime, markets, market, day, scope_bindings), market


def page_request(spec, base, page, cursor):
    body = copy.deepcopy(base)
    if spec['pagination'] == 'page':
        put(body, spec['page_field'], page)
        put(body, spec['size_field'], spec['page_size'])
    elif spec['pagination'] == 'cursor':
        if cursor is not None and (type(cursor) is not int or cursor < 0):
            raise PlanError('INVALID_CURSOR')
        body['count'] = spec['page_size']
        if cursor:
            body['nextId'] = cursor
        else:
            body.pop('nextId', None)
    return body


def validate_request(spec, body):
    def exists(value, parts):
        if not parts:
            return value is not None
        if isinstance(value, list):
            return bool(value) and all(exists(x, parts) for x in value)
        return isinstance(value, dict) and parts[0] in value and exists(value[parts[0]], parts[1:])
    missing = [p for p in spec['required'] if not exists(body, p.split('.'))]
    if missing:
        raise PlanError('MISSING_REQUIRED_' + '_'.join(missing))


def records(spec, payload):
    value = get(payload, spec['record_path'])
    if value is None and spec['total_path'] and get(payload, spec['total_path']) == 0:
        value = []
    if spec['response_kind'] == 'object':
        if not isinstance(value, dict):
            raise PlanError('RESPONSE_OBJECT_REQUIRED')
        return [(value, spec['record_path'].split('.'))]
    if not isinstance(value, list):
        raise PlanError('RESPONSE_ARRAY_REQUIRED')
    if any(not isinstance(v, dict) for v in value):
        raise PlanError('RESPONSE_RECORD_OBJECT_REQUIRED')
    return [(v, spec['record_path'].split('.') + [str(i)]) for i, v in enumerate(value)]


def pagination_step(spec, payload, current, received, expected, page, cursor):
    count = len(current)
    if spec['count_nested']:
        nested = [r.get(spec['count_nested']) for r, _ in current]
        if any(not isinstance(x, list) for x in nested):
            raise PlanError('NESTED_COUNT_INVALID')
        count = sum(len(x) for x in nested)
    received += count
    if spec['pagination'] == 'single':
        return True, received, expected, cursor
    if spec['pagination'] == 'cursor':
        if count < spec['page_size']:
            return True, received, expected, cursor
        next_cursor = payload.get('extObj')
        if isinstance(next_cursor, str) and next_cursor.isdecimal():
            next_cursor = int(next_cursor)
        if not isinstance(next_cursor, int) or isinstance(next_cursor, bool) or next_cursor <= cursor:
            raise PlanError('CURSOR_NOT_ADVANCING')
        return False, received, expected, next_cursor
    total = get(payload, spec['total_path']) if spec['total_path'] else None
    if total is not None:
        if not isinstance(total, int) or isinstance(total, bool) or total < 0:
            raise PlanError('TOTAL_INVALID')
        expected = total if expected is None else expected
        if total != expected or received > total:
            raise PlanError('TOTAL_CHANGED')
        if received == total:
            return True, received, expected, cursor
        if count == 0:
            raise PlanError('PAGINATION_INCOMPLETE')
    elif spec['total_path']:
        raise PlanError('TOTAL_MISSING')
    elif count < spec['page_size']:
        return True, received, expected, cursor
    response_page = get(payload, 'data.page')
    if response_page is not None and response_page != page:
        raise PlanError('PAGE_MISMATCH')
    return False, received, expected, cursor


def scope_key(spec, body, day):
    base = copy.deepcopy(body)
    for field in spec['date_fields']:
        parts = field.split('.')
        obj = base
        for p in parts[:-1]:
            obj = obj.get(p, {})
        obj.pop(parts[-1], None)
    # This is a stable query/variant identity, not a secret or arbitrary SQL identifier.
    scope_base = json.dumps(base, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
    period = day.isoformat() if day else 'current'
    return scope_base, period + ':' + scope_base


def dependency_requests(spec, parent_record, runtime):
    dep = spec['dependency']
    body = dict(dep.get('fixed', {}))
    for dest, source in dep['bindings'].items():
        if source.startswith('**.'):
            name = source[3:]
            found = set()
            def visit(obj):
                if isinstance(obj, dict):
                    if isinstance(obj.get(name), str) and obj[name]:
                        found.add(obj[name])
                    for value in obj.values():
                        visit(value)
                elif isinstance(obj, list):
                    for value in obj:
                        visit(value)
            visit(parent_record)
            for value in sorted(found):
                yield {dest: value}
            return
        value = get(parent_record, source)
        if value is None or value == '':
            raise PlanError('PARENT_KEY_MISSING_' + source)
        if dest == dep.get('object_array'):
            value = [{dep['object_key']: value}]
        elif dest in dep.get('array_fields', []):
            value = [value]
        put(body, dest, value)
    if dep.get('warehouse_cross'):
        if not runtime['warehouse_ids']:
            raise PlanError('EXPLICIT_WAREHOUSES_REQUIRED')
        for warehouse in runtime['warehouse_ids']:
            yield {**body, 'warehouseId': int(warehouse)}
    else:
        yield body
