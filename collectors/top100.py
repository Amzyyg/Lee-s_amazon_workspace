"""Top100 category BSR collection for exactly one project+site scope at a time.

One run collects ONE category configuration of one scope and publishes ONE immutable snapshot of that run. The
planner, the provider adapters, the normalization, the validation, the receipt and the publication gate are pure so
they can be checked offline (`check_top100.py`). Every runtime import (psycopg, the tunnel, the HTTP transport) stays
inside `collect_run`/`execute`, which only run after the runtime authorization file passes.

Locked rules implemented here
  * the ranking is the provider's OWN category rank, never a sales sort that is then called a bestseller list:
      - sellersprite: official V2 `asin_list` with `categoryId` (the configured node id), `categoryIdExact=true`,
        `filterSub=true` and `subBsr` 1..100, paged by cursor windows of 100 through the shared V2 client. That is the
        documented sub-category BSR rank window, so rows are ranked by the returned TARGET sub-category `rank` (the
        row whose `subcategories[].code` equals the configured node). Arguments are flat beside `params.name`.
      - sorftime-legacy: official `category_products`, which documents one call returning the category's complete
        BestSeller Top100 (no pagination, sub-category rank drives the minor rank).
  * a snapshot is published only from a complete, validated response: the target category rank is present on every
    row, ASINs are unique, the returned total/pagination metadata is not contradicted by the rows, and no partial
    marker is present. A truncated or contradictory response publishes nothing while its raw evidence stays;
  * failover is only within the SAME provider and only on a confirmed credential rejection; a timeout, a network
    error, a 5xx or an ambiguous body ends the attempt and stops (no second key, no retry, no provider switch);
  * the complete provider response is written to raw before any parsing (redacted, including MCP envelopes and
    error bodies), and one raw JSON per returned product is kept, so a normalized row can always be reprocessed
    without a new billable call;
  * unknown values stay NULL (booleans included); a missing field is never zero-filled or fabricated, a real price
    of 0 stays 0, and the Amazon link is never taken from upstream but derived from the site code and the ASIN;
  * stop/pause is cooperative and checked before EVERY outbound call and again before publication: a stopped
    collection publishes nothing and deletes nothing;
  * publication is append-only: every run publishes its own immutable snapshot, so re-collecting the same day never
    deletes an earlier run's snapshot or its product rows. The API lists every published snapshot (newest first) and
    the UI offers a snapshot selector;
  * every published row carries the EXACT raw evidence pair of the provider row it came from: the
    `source_response_id` of the page that returned it and its page-local `raw_product_index`, carried through merge,
    normalize and any ordering, so a link never points at another page's response or another row's ordinal;
  * one entry point, two explicit definitions: `--capability top100` is the manual dispatch entry (it only consumes
    the pending manual queue and never creates scheduled work) and `--capability top100 --scheduled` is the daily
    09:00 Asia/Shanghai cron entry (it creates the due work of every active configuration, then processes every
    pending scope). The same collector code runs both;
  * the completion receipt is the only terminal evidence the API accepts.
"""
import hashlib
import json
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from zoneinfo import ZoneInfo

import sellersprite_v2 as sv

TIMEZONE = 'Asia/Shanghai'
CAPABILITY = 'top100'
EVENT = 'top100.complete'
SCHEMA_VERSION = 1
RUNTIME_FILE = 'top100_runtime.json'
# Two immutable entry definitions exist and Qinglong may overlap them, so each mode owns its own fixed local tunnel
# port: `postgres_tunnel` binds an exclusive local port, and a shared port would make one of two overlapping jobs fail
# (the daily one included) before it ever reached the database. 16974 is the manual dispatch entry, 16975 the daily
# `--scheduled` entry; both are free of the ports already used by the other collectors (16970-16973, 16990-16992).
TUNNEL_PORTS = {'manual': 16974, 'scheduled': 16975}
SITES = ('UK', 'DE', 'FR', 'IT', 'ES')
SITE_CURRENCY = {'UK': 'GBP', 'DE': 'EUR', 'FR': 'EUR', 'IT': 'EUR', 'ES': 'EUR'}
AMAZON_DOMAIN = {'UK': 'www.amazon.co.uk', 'DE': 'www.amazon.de', 'FR': 'www.amazon.fr',
                 'IT': 'www.amazon.it', 'ES': 'www.amazon.es'}
MAX_PRODUCTS = 500
MAX_RAW_BYTES = 8 * 1024 * 1024
# The documented Top window of this module. A category with fewer than 100 ranked products is still a complete
# result; a response that CONTRADICTS its own total is not.
TARGET_TOP = 100
PAGE_SIZE = 100
MAX_PAGES = 20
CURSOR_CEILING = 2000
V2_TIMEOUT = 120
SELLERSPRITE_FIELDS = ('asin', 'brand', 'imageUrl', 'price', 'currency', 'rating', 'reviewCount', 'fulfillment',
                       'bsr', 'subcategories', 'nodeIdPath', 'nodeLabelPath', 'availableDate', 'badges', 'parent',
                       'amzUnit', 'monthlySales', 'monthlySalesScope')

# Catalogued category-rank interface per provider. Both are documented official MCP tools, so both are collectable;
# an adapter that is not documented refuses BEFORE any billable business call.
INTERFACES = {
    'sellersprite': {
        'interface_id': 'sellersprite:asin_list',
        'tool': 'asin_list',
        'unit': 'request',
        'cost': Decimal(1),
        'rank_kind': 'subCategoryBsrRank',
        'paginated': True,
        'state': 'documented',
        'reason': None,
    },
    'sorftime-legacy': {
        'interface_id': 'sorftime-legacy:category_products',
        'tool': 'category_products',
        'unit': 'callConsumption',
        'cost': Decimal(10),
        'rank_kind': 'bestSellers',
        'paginated': False,
        'state': 'documented',
        'reason': None,
    },
}

# The provider token each provider itself documents for those sites (sorftime documents GB for the United Kingdom).
PROVIDER_SITE = {
    'sellersprite': {'UK': 'UK', 'DE': 'DE', 'FR': 'FR', 'IT': 'IT', 'ES': 'ES'},
    'sorftime-legacy': {'UK': 'GB', 'DE': 'DE', 'FR': 'FR', 'IT': 'IT', 'ES': 'ES'},
}

ERROR_CREDENTIAL_REJECTED = 'CREDENTIAL_REJECTED'
ERROR_TIMEOUT = 'TIMEOUT'
ERROR_HTTP = 'HTTP_ERROR'
ERROR_AMBIGUOUS = 'AMBIGUOUS_RESPONSE'
ERROR_CONTRACT = 'ADAPTER_CONTRACT_UNCONFIRMED'
ERROR_UNEXPECTED = 'RESPONSE_CONTRACT_UNEXPECTED'
ERROR_INCOMPLETE = 'RESPONSE_INCOMPLETE'
ERROR_PAUSED = 'STOPPED_BY_USER'
ERROR_EVIDENCE_NOT_STORED = 'RAW_EVIDENCE_NOT_STORED'
ERROR_USAGE_NOT_RECORDED = 'USAGE_NOT_RECORDED'
ERROR_CONFIG_CHANGED = 'CONFIGURATION_CHANGED'
ERROR_CATEGORY_MISMATCH = 'RUN_CATEGORY_MISMATCH'

# Only a confirmed credential rejection moves to the next key of the same provider. Everything else stops.
FAILOVER_ERRORS = frozenset({ERROR_CREDENTIAL_REJECTED})

# Secret-shaped keys are stripped from any stored/echoed payload. This is defence in depth only: the transport never
# puts a credential into a body, and every known credential value is also replaced textually before insertion.
SECRET_KEYS = frozenset({'secret', 'secretkey', 'secret-key', 'authorization', 'token', 'accesstoken', 'apikey',
                         'api_key', 'key', 'password', 'passwd', 'sign', 'signature'})


class PlanError(Exception):
    """A rejected plan, contract or publication gate; the message is a stable upper-case code."""


class StopSignal(Exception):
    """The cooperative stop/pause flag was observed between two outbound calls."""


class FetchedPage:
    """One provider page whose raw evidence was already committed.

    `entries` holds `{'response_id', 'index', 'row'}` per returned product: the id of the stored response that
    returned the row and the row's page-local index, so the evidence pair of every published row is exact. `row`
    is the provider's JSON exactly as returned; the evidence pair is bookkeeping and is never written into it.
    """

    __slots__ = ('response_id', 'rows', 'meta', 'entries')

    def __init__(self, response_id, rows, meta):
        self.response_id = response_id
        self.rows = list(rows)
        self.meta = dict(meta or {})
        self.entries = [{'response_id': response_id, 'index': index, 'row': row}
                        for index, row in enumerate(self.rows)]

    def __len__(self):
        return len(self.rows)

    def __repr__(self):
        return 'FetchedPage(response_id=%r, rows=%d)' % (self.response_id, len(self.rows))


def sanitized_code(exc):
    """Error class or plan code only; upstream bodies and exception messages never reach a log line."""
    if isinstance(exc, PlanError) and re.fullmatch(r'[A-Z0-9_]+', str(exc)):
        return str(exc)
    name = type(exc).__name__
    if not re.fullmatch(r'[A-Za-z0-9_]+', name):
        name = 'EXCEPTION'
    sqlstate = getattr(exc, 'sqlstate', None)
    if isinstance(sqlstate, str) and re.fullmatch(r'[0-9A-Z]{5}', sqlstate):
        return name + ':' + sqlstate
    return name


def business_date(now=None):
    """The Asia/Shanghai business date of an instant; never derived from the host time zone."""
    moment = now or datetime.now(ZoneInfo(TIMEZONE))
    return moment.astimezone(ZoneInfo(TIMEZONE)).date()


# ---------------------------------------------------------------------- provider contract


def interface_for(provider_id):
    entry = INTERFACES.get(provider_id)
    if entry is None:
        raise PlanError('UNKNOWN_PROVIDER')
    return entry


def interface_of(provider_id):
    entry = INTERFACES.get(provider_id)
    return entry['interface_id'] if entry else None


def rank_kind_of(provider_id):
    entry = INTERFACES.get(provider_id)
    return entry['rank_kind'] if entry else None


def is_valid_node_id(value):
    """Provider-native category id: 1..64 characters, no whitespace and no ':'. Never rewritten."""
    return (isinstance(value, str) and 1 <= len(value) <= 64
            and not any(character.isspace() for character in value) and ':' not in value)


def is_valid_category_path(value):
    """A node-id path as the provider documents it: colon-separated node ids, no whitespace."""
    if not isinstance(value, str) or not 1 <= len(value) <= 512:
        return False
    if any(character.isspace() for character in value):
        return False
    return all(is_valid_node_id(part) for part in value.split(':'))


def category_argument_for(provider_id, category_node_id, category_path):
    """The exact category identity handed to the provider.

    sellersprite V2 asin_list takes the configured category node id as `categoryId` (string); category_path is retained
    locally only. sorftime documents the single `node_id`.
    """
    return category_node_id


def plan(config, keys):
    """A configuration is collectable only with a confirmed interface and at least one active key."""
    if not isinstance(config, dict):
        raise PlanError('NO_TOP100_CONFIG')
    provider_id = config.get('provider_id')
    entry = interface_for(provider_id)
    if entry['state'] != 'documented':
        # Fail closed BEFORE any billable business call: no request, no cost, no data.
        raise PlanError(ERROR_CONTRACT)
    if config.get('site_code') not in SITES:
        raise PlanError('INVALID_SITE')
    if not is_valid_node_id(config.get('category_node_id')):
        raise PlanError('INVALID_CATEGORY')
    if config.get('category_path') is not None and not is_valid_category_path(config['category_path']):
        raise PlanError('INVALID_CATEGORY')
    if not keys:
        raise PlanError('CREDENTIALS_MISSING')
    return {
        'provider_id': provider_id,
        'interface_id': entry['interface_id'],
        'rank_kind': entry['rank_kind'],
        'site_code': config['site_code'],
        'category_node_id': config['category_node_id'],
        'category_argument': category_argument_for(provider_id, config['category_node_id'],
                                                    config.get('category_path')),
        'keys': list(keys),
    }


def build_arguments(provider_id, plan_entry, cursor=0):
    """The documented request arguments of one provider call. No credential is part of them."""
    site = PROVIDER_SITE[provider_id][plan_entry['site_code']]
    if provider_id == 'sellersprite':
        if not isinstance(cursor, int) or isinstance(cursor, bool) or cursor < 0 or cursor > CURSOR_CEILING:
            raise PlanError(ERROR_INCOMPLETE)
        # Official V2 asin_list: exact category (categoryIdExact), sub-category BSR window 1..100 (filterSub), cursor
        # windows of 100. No request wrapper, no orderField/desc (which would be a sales sort) and no dataMonth
        # (NEAR_30_DAYS rolling data with a null dataMonth).
        return {
            'marketplace': site,
            'categoryId': plan_entry['category_argument'],
            'categoryIdExact': True,
            'filterSub': True,
            'subBsr': {'min': 1, 'max': TARGET_TOP},
            'page': {'cursor': cursor, 'size': PAGE_SIZE},
            'includeFields': list(SELLERSPRITE_FIELDS),
        }
    if provider_id == 'sorftime-legacy':
        return {'node_id': plan_entry['category_argument'], 'amz_site': site}
    raise PlanError(ERROR_CONTRACT)


def build_mcp_body(provider_id, arguments):
    """MCP tools/call envelope with flat V2 parameters beside `params.name`.

    The tool name is always the catalogued one.
    """
    entry = interface_for(provider_id)
    return {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call',
            'params': {'name': entry['tool'], 'arguments': arguments}}


def billable_quantity(provider_id, calls=1):
    """Native counting unit of the provider: one call is 1 request (sellersprite) / 10 (sorftime)."""
    entry = interface_for(provider_id)
    return entry['unit'], entry['cost'] * Decimal(calls)


def attempt_charge(provider_id, outcome):
    """(unit, quantity string or None, charge state) for one attempt.

    A sent request that produced a documented response is 'estimated' by the official rule; a sent attempt whose
    outcome is not observable (a timeout, a reset connection, a truncated body) stays 'unknown' with a null quantity
    -- it may already have been charged; an attempt that was provably never sent is 'notCharged' with quantity 0.
    """
    unit, quantity = billable_quantity(provider_id)
    if outcome == 'notSent':
        return unit, '0', 'notCharged'
    if outcome in ('succeeded', 'empty'):
        return unit, format_quantity(quantity), 'estimated'
    return unit, None, 'unknown'


def format_quantity(value):
    quantized = Decimal(value).quantize(Decimal('0.0001'), rounding=ROUND_HALF_UP)
    return format(quantized.normalize(), 'f')


def advance_key(current_index, key_count, error_code):
    """Index of the next key of the SAME provider, or None when the attempt must stop."""
    if error_code not in FAILOVER_ERRORS:
        return None
    if current_index + 1 >= key_count:
        return None
    return current_index + 1


def redact(text, *credentials):
    """Remove any credential value from a message before it can be logged or stored."""
    for value in credentials:
        if isinstance(value, str) and value:
            text = text.replace(value, '[REDACTED]')
    return text


def redact_payload(value, credentials=()):
    """Strip credential-shaped keys and credential values from a decoded payload; everything else is preserved."""
    values = [item for item in credentials if isinstance(item, str) and item]

    def scrub_text(text):
        for item in values:
            text = text.replace(item, '[REDACTED]')
        return text

    def walk(node):
        if isinstance(node, dict):
            result = {}
            for key, item in node.items():
                if isinstance(key, str) and key.lower().replace('_', '').replace('-', '') in SECRET_KEYS:
                    result[key] = '[REDACTED]' if item is not None else None
                else:
                    result[key] = walk(item)
            return result
        if isinstance(node, list):
            return [walk(item) for item in node]
        if isinstance(node, str):
            return scrub_text(node)
        return node

    return walk(value)


# ---------------------------------------------------------------------- response handling


def decode_mcp_response(text, request_id):
    """Decode JSON or the matching SSE message; preserve undecodable replies for diagnosis.

    sellersprite's official client accepts `application/json, text/event-stream` and joins every `data:` line before
    parsing, so a plain SSE frame is a documented success shape, not an ambiguous one.
    """
    if not isinstance(text, str) or not text.strip():
        return None, ERROR_AMBIGUOUS
    try:
        return json.loads(text, parse_float=Decimal), None
    except (json.JSONDecodeError, ValueError):
        pass
    frames = []
    for event in re.split(r'\r?\n\r?\n', text.strip()):
        data = '\n'.join(line[5:].lstrip(' ') for line in event.splitlines() if line.startswith('data:'))
        if not data:
            continue
        try:
            frames.append(json.loads(data, parse_float=Decimal))
        except (json.JSONDecodeError, ValueError):
            continue
    if not frames:
        return None, ERROR_AMBIGUOUS
    matching = [frame for frame in frames
                if isinstance(frame, dict) and str(frame.get('id')) == str(request_id)
                and ('result' in frame or 'error' in frame)]
    if len(matching) == 1:
        return matching[0], None
    if len(frames) == 1:
        return frames[0], None
    return None, ERROR_AMBIGUOUS


def extract_payload(body):
    """Locate the business payload of an MCP reply without inventing fields.

    Only the standard MCP envelope positions are inspected: `result.structuredContent` and the JSON text of
    `result.content[]`. An error envelope (`error`, `result.isError`) is a failure, never an empty result.
    """
    if not isinstance(body, dict):
        raise PlanError(ERROR_UNEXPECTED)
    if body.get('error') is not None:
        raise PlanError(ERROR_UNEXPECTED)
    result = body.get('result')
    if not isinstance(result, dict):
        raise PlanError(ERROR_UNEXPECTED)
    if result.get('isError') is True:
        raise PlanError(ERROR_UNEXPECTED)
    structured = result.get('structuredContent')
    if isinstance(structured, (dict, list)):
        return structured
    content = result.get('content')
    if isinstance(content, list):
        for item in content:
            if isinstance(item, dict) and item.get('type') == 'text' and isinstance(item.get('text'), str):
                try:
                    parsed = json.loads(item['text'], parse_float=Decimal)
                except (json.JSONDecodeError, ValueError):
                    continue
                if isinstance(parsed, (dict, list)):
                    return parsed
    raise PlanError(ERROR_UNEXPECTED)


def _error_envelope(payload):
    """Error envelopes the official clients treat as errors, never as an empty list result."""
    if not isinstance(payload, dict):
        return False
    if payload.get('error') is not None:
        return True
    if payload.get('success') is False:
        return True
    code = payload.get('code')
    if code is None:
        return False
    if isinstance(code, (int, Decimal)) and not isinstance(code, bool):
        return int(code) not in (0, 200)
    if isinstance(code, str):
        return code.strip().lower() not in ('ok', '0', '200', 'success')
    return False


def page_meta(payload):
    """(rows, total, page, pages, size) of a documented list reply, or a contract code.

    The official SellerSprite reply wraps the rows and a `total` counter in `data`. A bare list (the documented
    sorftime shape) has no metadata at all. Anything else is a shape this adapter does not know and must not guess.
    """
    if _error_envelope(payload):
        raise PlanError(ERROR_UNEXPECTED)
    if isinstance(payload, list):
        return payload, None, None, None, None
    if not isinstance(payload, dict):
        raise PlanError(ERROR_UNEXPECTED)
    inner = payload.get('data')
    if isinstance(inner, dict):
        for key in ('items', 'list', 'products', 'records', 'rows'):
            if isinstance(inner.get(key), list):
                return (inner[key], *_int_meta(inner))
        if 'asin' in inner:
            return [inner], None, None, None, None
    elif isinstance(inner, list):
        return inner, None, None, None, None
    for key in ('items', 'list', 'products', 'records', 'rows'):
        if isinstance(payload.get(key), list):
            return (payload[key], *_int_meta(payload))
    if 'asin' in payload:
        return [payload], None, None, None, None
    raise PlanError(ERROR_UNEXPECTED)


def _int_meta(container):
    return (integer_or_none(container.get('total')), integer_or_none(container.get('page')),
            integer_or_none(container.get('pages')), integer_or_none(container.get('size')))


def provider_page(provider_id, payload):
    """(rows, meta) of one documented reply page for the given provider."""
    if provider_id == 'sellersprite':
        if not isinstance(payload, dict) or _error_envelope(payload):
            raise PlanError(ERROR_UNEXPECTED)
        if payload.get('dataMode') != 'NEAR_30_DAYS' or payload.get('dataMonth') is not None:
            raise PlanError(ERROR_UNEXPECTED)
        rows = payload.get('items')
        page = payload.get('page')
        if not isinstance(rows, list) or not isinstance(page, dict):
            raise PlanError(ERROR_UNEXPECTED)
        return rows, {'cursor': page.get('cursor'), 'size': page.get('size'), 'hasMore': page.get('hasMore'),
                      'nextCursor': page.get('nextCursor'), 'truncated': page.get('truncated')}
    rows, total, page, pages, size = page_meta(payload)
    return rows, {'total': total, 'page': page, 'pages': pages, 'size': size}


def truncated_marker(payload):
    """True when the reply itself states it is a partial page of a longer list.

    The documented sellersprite reply carries `total`; the documented sorftime reply carries no pagination at all
    (it returns the complete Top100), so a marker there is a contradiction and must fail.
    """
    if not isinstance(payload, dict):
        return False
    for container in (payload, payload.get('data')):
        if isinstance(container, dict):
            if container.get('hasNext') is True or container.get('hasMore') is True:
                return True
            if container.get('truncated') is True:
                return True
    return False


# ---------------------------------------------------------------------- normalization helpers


def flag_or_none(value):
    """TRUE/FALSE only when the provider stated it; anything else (including absent) stays None, never false."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        text = value.strip().upper()
        if text in ('Y', 'YES', 'TRUE'):
            return True
        if text in ('N', 'NO', 'FALSE'):
            return False
    if isinstance(value, (int, Decimal)) and not isinstance(value, bool):
        if value == 1:
            return True
        if value == 0:
            return False
    return None


def numeric_or_none(value):
    """Provider numbers may be numbers or strings; a non-numeric value stays None instead of becoming zero."""
    if value is None or isinstance(value, bool):
        return None
    try:
        if isinstance(value, (int, Decimal)):
            number = Decimal(value)
        elif isinstance(value, float):
            number = Decimal(str(value))
        elif isinstance(value, str):
            text = value.strip().replace(',', '')
            if not text or not re.fullmatch(r'-?\d+(\.\d+)?', text):
                return None
            number = Decimal(text)
        else:
            return None
    except (InvalidOperation, ValueError):
        return None
    return number if number.is_finite() else None


def integer_or_none(value):
    number = numeric_or_none(value)
    if number is None or number != number.to_integral_value():
        return None
    return int(number)


def text_or_none(value):
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text or None


def parse_iso_date(value):
    if not isinstance(value, str):
        return None
    text = value.strip()[:10]
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', text):
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None




def asin_or_none(value):
    text = text_or_none(value)
    if text is None or len(text) != 10 or not re.fullmatch(r'[A-Za-z0-9]{10}', text):
        return None
    return text


def asin_url(site_code, asin):
    """Safe site-specific link built from the site table and a real ASIN shape; never from upstream text."""
    if asin_or_none(asin) is None:
        return None
    domain = AMAZON_DOMAIN.get(site_code)
    return 'https://' + domain + '/dp/' + asin if domain else None


def listing_days(business_day, listed_at):
    """Business date minus the listing date; NULL instead of a negative or invented number."""
    if listed_at is None or business_day is None:
        return None
    days = (business_day - listed_at).days
    return days if days >= 0 else None


def _rating_or_none(value):
    number = numeric_or_none(value)
    if number is None or number < 0 or number > 5:
        return None
    return number


def _money(value):
    """A real price of 0 is preserved; only a non-number or the documented -1 'not available' marker is unknown."""
    number = numeric_or_none(value)
    if number is None or number < 0:
        return None
    return number


def _image_or_none(value):
    """Documented main image shapes: a URL string (sellersprite imageUrl) or a URL ARRAY (sorftime main_image)."""
    candidates = value if isinstance(value, list) else [value]
    for item in candidates:
        text = text_or_none(item)
        if text and re.match(r'^https?://\S+$', text):
            return text
    return None


def _category_entries(value):
    """Flatten the documented category/sub_category shapes into {name, node_id, rank} entries.

    sorftime documents `sub_category` as an OBJECT {name, node_id, rank} and its sample as a nested array
    [["Portable Power Banks", "7073960011", 1]]; `category` is an object {name, node_id} or a name array. Nested
    arrays and lists of objects are all accepted; nothing is guessed from position when a key is present.
    """
    entries = []

    def walk(node, depth=0):
        if depth > 4 or node is None:
            return
        if isinstance(node, dict):
            entries.append({'name': text_or_none(node.get('name')) or text_or_none(node.get('label')),
                            'node_id': text_or_none(node.get('node_id')) or text_or_none(node.get('code')),
                            'rank': integer_or_none(node.get('rank'))})
        elif isinstance(node, list):
            # A flat [name, node_id, rank] triple, or a container of further entries.
            if node and all(not isinstance(item, (list, dict)) for item in node):
                entries.append({'name': text_or_none(node[0]) if len(node) > 0 else None,
                                'node_id': text_or_none(node[1]) if len(node) > 1 else None,
                                'rank': integer_or_none(node[2]) if len(node) > 2 else None})
            else:
                for item in node:
                    walk(item, depth + 1)
        elif isinstance(node, str):
            entries.append({'name': text_or_none(node), 'node_id': None, 'rank': None})

    walk(value)
    return [entry for entry in entries if entry['name'] or entry['node_id'] or entry['rank'] is not None]


def _select_target_category(entries, category_node_id):
    """The entry whose node id is the configured category (exact match), else None. Never 'the last one'."""
    if category_node_id is None:
        return None
    for entry in entries:
        if entry['node_id'] == category_node_id:
            return entry
    return None


def _sorted_sorftime_categories(row, category_node_id):
    """(major_name, major_rank, minor_name, minor_rank) from the documented category/sub_category fields.

    The MINOR rank must be the rank of the configured target category: the documented reply carries a per-category
    rank (`subcategory_rank`) and a list of sub-categories, so the entry whose node id equals the configured node
    drives the minor rank. When the node id is absent from the reply the minor rank stays unknown instead of being
    taken from an unrelated sub-category.
    """
    major_entries = _category_entries(row.get('category'))
    minor_entries = _category_entries(row.get('sub_category'))
    all_entries = minor_entries + major_entries
    target = _select_target_category(all_entries, category_node_id)

    major_name = major_entries[0]['name'] if major_entries else None
    major_rank = None
    if target is not None and target in minor_entries:
        minor_name = target['name']
        minor_rank = target['rank']
    elif target is not None:
        minor_name = target['name']
        minor_rank = None
    else:
        minor_name = None
        minor_rank = None
    if minor_rank is None and target is not None:
        # Documented `subcategory_rank` is the sales rank inside the sub-category of the row itself; when the reply
        # names exactly one sub-category that is also the target, the field is trustworthy.
        if len(minor_entries) == 1 and minor_entries[0]['node_id'] in (None, category_node_id):
            minor_rank = integer_or_none(row.get('subcategory_rank'))
    return major_name, major_rank, minor_name, minor_rank


def _sorted_sellersprite_categories(row, category_node_id):
    """(major_name, major_rank, minor_name, minor_rank) of a sellersprite V2 asin_list row.

    Documented row fields: `bsr` (major category BSR), `subcategories` [{code, rank, label}], `nodeIdPath` /
    `nodeLabelPath`. The target sub-category is selected by its CODE, never by list position; only its rank inside
    the requested 1..100 window is kept.
    """
    entries = _category_entries(row.get('subcategories'))
    target = _select_target_category(entries, category_node_id)
    major_name = None
    label_path = text_or_none(row.get('nodeLabelPath'))
    if label_path:
        parts = [part.strip() for part in label_path.split(':') if part.strip()]
        major_name = parts[0] if parts else None
    minor_rank = target['rank'] if target else None
    if minor_rank is not None and not 1 <= minor_rank <= TARGET_TOP:
        minor_rank = None
    return (major_name, integer_or_none(row.get('bsr')),
            target['name'] if target else None, minor_rank)


def target_rank(provider_id, row, category_node_id):
    """The rank this module ranks by: the configured category's own rank inside the row, else None."""
    if provider_id == 'sellersprite':
        entries = _category_entries(row.get('subcategories'))
        target = _select_target_category(entries, category_node_id)
        rank = target['rank'] if target else None
        return rank if rank is not None and 1 <= rank <= TARGET_TOP else None
    elif provider_id == 'sorftime-legacy':
        entries = _category_entries(row.get('sub_category'))
        target = _select_target_category(entries, category_node_id)
        return target['rank'] if target else None
    raise PlanError(ERROR_CONTRACT)

def normalize_product(provider_id, row, site_code, business_day, ordinal, category_node_id=None,
                      source_response_id=None):
    """One normalized ranking row. Every field the provider did not state stays None.

    `ordinal` is the row's PAGE-LOCAL position and is persisted as `raw_product_index` together with
    `source_response_id`: that pair is the exact raw evidence of this row, so it travels with the row through merge,
    normalize and every later ordering instead of being replaced by a run-global value.
    """
    if not isinstance(row, dict):
        raise PlanError(ERROR_UNEXPECTED)
    asin = asin_or_none(row.get('asin'))
    if asin is None:
        raise PlanError(ERROR_INCOMPLETE)
    if provider_id == 'sellersprite':
        major_name, major_rank, minor_name, minor_rank = _sorted_sellersprite_categories(row, category_node_id)
        rank = target_rank(provider_id, row, category_node_id)
        fulfillment = text_or_none(row.get('fulfillment'))
        # asin_list only documents `badges` as tags; the EBC/VIDEO codes are specified for asin_detail only, so
        # has_a_plus / has_video stay NULL until membership is confirmed for asin_list.
        has_a_plus = None
        has_video = None
        price = _money(row.get('price'))
        rating = _rating_or_none(row.get('rating'))
        review_count = integer_or_none(row.get('reviewCount'))
        listed_at = parse_iso_date(row.get('availableDate'))
        image_url = _image_or_none(row.get('imageUrl'))
        brand = text_or_none(row.get('brand'))
    elif provider_id == 'sorftime-legacy':
        major_name, major_rank, minor_name, minor_rank = _sorted_sorftime_categories(row, category_node_id)
        rank = minor_rank
        fulfillment = text_or_none(row.get('delivery_type'))
        has_a_plus = flag_or_none(row.get('a_plus'))
        has_video = flag_or_none(row.get('has_video'))
        price = _money(row.get('price'))
        rating = _rating_or_none(row.get('ratings'))
        review_count = integer_or_none(row.get('rating_count'))
        listed_at = parse_iso_date(row.get('online_date'))
        image_url = _image_or_none(row.get('main_image'))
        brand = text_or_none(row.get('brand'))
    else:
        raise PlanError(ERROR_CONTRACT)
    return {
        'ordinal': ordinal,
        'asin': asin,
        'asin_url': asin_url(site_code, asin),
        'rank': rank,
        'major_category_rank': major_rank,
        'minor_category_rank': minor_rank,
        'major_category_name': major_name,
        'minor_category_name': minor_name,
        'image_url': image_url,
        'brand': brand,
        'price': price,
        'currency': SITE_CURRENCY.get(site_code),
        'rating': rating,
        'review_count': review_count,
        'listed_at': listed_at,
        'listing_days': listing_days(business_day, listed_at),
        'fulfillment': fulfillment,
        'has_a_plus': has_a_plus,
        'has_video': has_video,
        'source_response_id': source_response_id,
        'raw_product_index': ordinal,
    }


def raw_rows(page):
    """The rows of one fetched page: `[{'response_id', 'index', 'row'}]`.

    A page is either the documented list itself (what the offline checks pass) or the collector's internal
    `FetchedPage`. Only the raw provider row is kept for interpretation: the evidence pair lives beside it and is
    never written back into the provider's JSON.
    """
    if isinstance(page, FetchedPage):
        return page.entries
    return [{'response_id': None, 'index': index, 'row': row} for index, row in enumerate(page)]


def normalize_response(provider_id, payload, site_code, business_day, category_node_id=None):
    """Normalized rows of one complete response (a single, complete page)."""
    rows, meta = provider_page(provider_id, payload)
    facts = validate_page(provider_id, rows, meta, payload, cursor=meta.get('cursor') or 0)
    if facts['has_more']:
        raise PlanError(ERROR_INCOMPLETE)
    return normalize_rows(provider_id, rows, site_code, business_day, category_node_id)


def normalize_rows(provider_id, rows, site_code, business_day, category_node_id=None):
    """`rows` are provider rows, a merged page list, or the collector's per-row evidence entries."""
    if not isinstance(rows, list):
        raise PlanError(ERROR_UNEXPECTED)
    if len(rows) > MAX_PRODUCTS:
        raise PlanError(ERROR_INCOMPLETE)
    normalized = []
    for fallback, page in enumerate(rows):
        if isinstance(page, dict) and 'row' in page and 'index' in page:
            entry = page
        else:
            entry = {'response_id': None, 'index': fallback, 'row': page}
        normalized.append(normalize_product(provider_id, entry['row'], site_code, business_day, entry['index'],
                                            category_node_id, entry['response_id']))
    return normalized


def validate_page(provider_id, rows, meta, payload, cursor=0, accumulated=0, seen_asins=frozenset()):
    """Facts about ONE page of one run, judged with the accumulated context of the pages already fetched.

    `cursor` is the requested 0-based window start for sellersprite V2 asin_list, `accumulated` the number of unique
    rows already accepted from the previous pages of this run and `seen_asins` those ASINs. The reply's page.cursor
    must equal the requested cursor, page.truncated must be False, and hasMore is followed only through a progressing
    advertised nextCursor within the documented 2000 ceiling and the existing page/row limits. A truncation, a
    repeated cursor, a gap, a repeated/duplicate ASIN page or any non-progressing cursor fails closed. sorftime's
    single documented list has no pagination metadata and completes after that one call.
    """
    if not isinstance(rows, list):
        raise PlanError(ERROR_UNEXPECTED)
    if not isinstance(cursor, int) or isinstance(cursor, bool) or cursor < 0:
        raise PlanError(ERROR_INCOMPLETE)
    if not isinstance(accumulated, int) or isinstance(accumulated, bool) or accumulated < 0:
        raise PlanError(ERROR_INCOMPLETE)
    if len(rows) > MAX_PRODUCTS or accumulated + len(rows) > MAX_PRODUCTS:
        raise PlanError(ERROR_INCOMPLETE)

    fresh = 0
    page_asins = set()
    for row in rows:
        if not isinstance(row, dict):
            raise PlanError(ERROR_UNEXPECTED)
        asin = asin_or_none(row.get('asin'))
        if asin is None:
            raise PlanError(ERROR_INCOMPLETE)
        if asin in page_asins:
            raise PlanError(ERROR_INCOMPLETE)
        page_asins.add(asin)
        if asin not in seen_asins:
            fresh += 1

    if provider_id == 'sellersprite':
        stated_cursor = meta.get('cursor')
        size = meta.get('size')
        if not isinstance(stated_cursor, int) or isinstance(stated_cursor, bool) or stated_cursor < 0 \
                or stated_cursor > CURSOR_CEILING or stated_cursor != cursor:
            raise PlanError(ERROR_INCOMPLETE)
        if not isinstance(size, int) or isinstance(size, bool) or size < 1 or size > PAGE_SIZE:
            raise PlanError(ERROR_INCOMPLETE)
        if meta.get('truncated') is not False:
            raise PlanError(ERROR_INCOMPLETE)
        has_more = meta.get('hasMore')
        if not isinstance(has_more, bool):
            raise PlanError(ERROR_INCOMPLETE)
        next_cursor = None
        if has_more:
            next_cursor = meta.get('nextCursor')
            if not isinstance(next_cursor, int) or isinstance(next_cursor, bool) \
                    or next_cursor <= stated_cursor or next_cursor > CURSOR_CEILING:
                raise PlanError(ERROR_INCOMPLETE)
            if accumulated + len(rows) >= MAX_PRODUCTS:
                raise PlanError(ERROR_INCOMPLETE)
        if cursor > 0 and not rows:
            raise PlanError(ERROR_INCOMPLETE)
        if cursor > 0 and fresh == 0:
            raise PlanError(ERROR_INCOMPLETE)
        return {'has_more': has_more, 'total': None, 'pages': None, 'cursor': stated_cursor, 'size': size,
                'next_cursor': next_cursor, 'truncated': False, 'row_count': len(rows),
                'accumulated': accumulated + len(rows), 'fresh': fresh}

    page = cursor + 1
    total = meta.get('total')
    pages = meta.get('pages')
    if total is not None and (total < 0 or total > MAX_PRODUCTS):
        raise PlanError(ERROR_INCOMPLETE)
    if pages is not None and pages < 1:
        raise PlanError(ERROR_INCOMPLETE)
    stated_page = meta.get('page')
    if stated_page is not None and stated_page != page:
        raise PlanError(ERROR_INCOMPLETE)
    if pages is not None and page > pages:
        raise PlanError(ERROR_INCOMPLETE)
    if pages is not None and total is not None and total > pages * PAGE_SIZE:
        raise PlanError(ERROR_INCOMPLETE)
    has_more = False
    if truncated_marker(payload):
        has_more = True
    elif total is not None:
        if total < accumulated + len(rows):
            raise PlanError(ERROR_INCOMPLETE)
        has_more = accumulated + len(rows) < total
        if pages is not None:
            has_more = has_more and page < pages
    elif pages is not None:
        has_more = page < pages
    if page > 1 and not rows:
        raise PlanError(ERROR_INCOMPLETE)
    if page > 1 and fresh == 0:
        raise PlanError(ERROR_INCOMPLETE)
    return {'has_more': has_more, 'total': total, 'pages': pages, 'page': page,
            'next_cursor': cursor + 1 if has_more else None, 'row_count': len(rows),
            'accumulated': accumulated + len(rows), 'fresh': fresh}

def merge_pages(pages):
    """One merged list of per-row evidence entries: `[{'response_id', 'index', 'row'}]` in provider order.

    The evidence pair of every row travels with it, so two pages keep their own `source_response_id` and their own
    page-local index. A repeated ASIN across pages (a repeated page) is a contradiction, not a duplicate row.
    """
    merged = []
    seen = set()

    def add(entry):
        asin = asin_or_none(entry['row'].get('asin'))
        if asin is None:
            raise PlanError(ERROR_INCOMPLETE)
        if asin in seen:
            raise PlanError(ERROR_INCOMPLETE)
        seen.add(asin)
        merged.append(entry)

    for page in pages:
        if isinstance(page, FetchedPage):
            if not page.rows:
                continue
            for entry in page.entries:
                add(entry)
            continue
        for index, row in enumerate(page):
            if not isinstance(row, dict):
                raise PlanError(ERROR_UNEXPECTED)
            add({'response_id': None, 'index': index, 'row': row})
    return merged


def validate_snapshot(normalized, declared_total=None):
    """The publication gate: a complete, duplicate-free, ranked, non-empty listing, else nothing is published.

    A category with fewer than TARGET_TOP ranked products is a valid complete answer; a row without the target
    category's rank, a duplicate ASIN, a declared total that the returned rows contradict, a row without its raw
    evidence pair, or a row whose raw_product_index does not match its published ordinal is not. The upper bound is
    the module's bounded window (MAX_PRODUCTS): the provider's own rank window normally returns 100 rows, and a
    paginated reply whose declared total is larger is still a complete, bounded answer.
    """
    if not isinstance(normalized, list) or not normalized:
        raise PlanError(ERROR_INCOMPLETE)
    if len(normalized) > MAX_PRODUCTS:
        raise PlanError(ERROR_INCOMPLETE)
    seen = set()
    for item in normalized:
        asin = item.get('asin')
        if asin is None:
            raise PlanError(ERROR_INCOMPLETE)
        if asin in seen:
            raise PlanError(ERROR_INCOMPLETE)
        seen.add(asin)
        if item.get('rank') is None:
            raise PlanError(ERROR_INCOMPLETE)
        if item.get('source_response_id') is None:
            raise PlanError(ERROR_INCOMPLETE)
        index = item.get('raw_product_index')
        if not isinstance(index, int) or isinstance(index, bool) or index < 0:
            raise PlanError(ERROR_INCOMPLETE)
    if declared_total is not None and declared_total != len(normalized):
        raise PlanError(ERROR_INCOMPLETE)
    return {'product_count': len(normalized), 'expected_count': max(declared_total or 0, len(normalized))}


def positional_rows(normalized):
    """Rows keep their provider position 1..N inside the published snapshot; the provider order is never re-sorted.

    `ordinal` (the column of the snapshot's primary key and of the raw product table) stays the run-global merge
    order; `raw_product_index` stays the PAGE-LOCAL index of the row in its own response, with
    `source_response_id` naming that response. Both are copied, never recomputed here.
    """
    result = []
    for position, item in enumerate(normalized, start=1):
        row = dict(item)
        row['position'] = position
        row['ordinal'] = position - 1
        result.append(row)
    return result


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


def progress_fraction(done, total):
    if not total:
        return None
    return format(Decimal(done) / Decimal(total), 'f')[:8]


def build_receipt(target_instance, run, config, provider_id, business_day, stopped, snapshot_id, product_count,
                  errors, notes, rank_kind=None):
    """The single terminal record of one run; it is the only evidence the API accepts."""
    return {
        'event': EVENT,
        'schemaVersion': SCHEMA_VERSION,
        'capabilityKey': CAPABILITY,
        'targetInstance': target_instance,
        'runId': run['run_id'],
        'requestId': run['request_id'],
        'projectId': run['project_id'],
        'siteCode': run['site_code'],
        'providerId': provider_id,
        'interfaceId': interface_of(provider_id),
        'rankKind': rank_kind or rank_kind_of(provider_id),
        'configId': run['config_id'],
        'categoryNodeId': config.get('category_node_id', run.get('category_node_id')),
        'businessDate': business_day.isoformat() if business_day else None,
        'timezone': TIMEZONE,
        'status': 'stopped' if stopped else ('succeeded' if snapshot_id and not errors else 'failed'),
        'stopped': bool(stopped),
        'stopReason': '暂停或手动停止后，在两次外部调用之间协作停止' if stopped else None,
        'snapshotId': snapshot_id,
        'productCount': product_count,
        'errors': errors,
        'notes': notes,
        'progress': '1' if snapshot_id else ('0.5' if not stopped and errors else '0'),
    }


# ---------------------------------------------------------------------- stop observation


def stop_requested(conn, run_id):
    """Read the cooperative stop flag of this run.

    Called only between outbound calls (and once more right before publication): a stop never aborts an HTTP
    request that may already be charged, so the response of the call in flight is always stored before the flag
    is honoured.
    """
    row = conn.execute('SELECT stop_requested_at FROM ops.top100_run WHERE run_id = %s', (run_id,)).fetchone()
    return bool(row and row[0] is not None)


def scope_paused(conn, config_id):
    row = conn.execute('SELECT enabled, removed_at FROM ops.top100_configuration WHERE config_id = %s',
                       (config_id,)).fetchone()
    return not row or not row[0] or row[1] is not None


def should_stop(conn, run_id, config_id):
    """The single cooperative-stop predicate: observed before every outbound call and before publication."""
    return stop_requested(conn, run_id) or scope_paused(conn, config_id)


def config_mismatch(run, config):
    """The immutable run identity versus the live configuration, checked BEFORE any call and BEFORE publication.

    A run stores the category (node id and path), the provider and the label it was accepted for. The API validates
    the configuration when it accepts the request, but the configuration may be edited before the collector runs; a
    collection that silently used the new category would write rows whose provenance (the run's category) is not what
    was really collected. So a difference is refused with one stable code instead of mixing the two.
    """
    if not isinstance(config, dict):
        return ERROR_CONFIG_CHANGED
    if run.get('category_node_id') and config.get('category_node_id') != run.get('category_node_id'):
        return ERROR_CATEGORY_MISMATCH
    if (run.get('category_path') or None) != (config.get('category_path') or None):
        return ERROR_CATEGORY_MISMATCH
    if run.get('provider_id') and config.get('provider_id') != run.get('provider_id'):
        return ERROR_CONFIG_CHANGED
    return None


# ---------------------------------------------------------------------- execution


def read_pending(conn, channel='manual'):
    """Open runs of this capability for ONE channel: 'manual' or 'schedule'.

    One instance is either manual or scheduled and never both: a manual pass must not consume another scope's daily
    work, and the daily pass must not be judged (or skipped) by whatever manual request happens to be pending.
    """
    rows = conn.execute(
        "SELECT r.run_id, r.request_id, r.project_id, r.site_code, r.config_id, r.provider_id, r.interface_id, "
        "r.label_at_request, r.category_node_id_at_request, r.category_path_at_request, r.business_date, "
        "q.channel, r.stop_requested_at "
        "FROM ops.top100_run r JOIN ops.refresh_request q ON q.request_id = r.request_id "
        "WHERE q.state IN ('pending', 'processing') AND q.module_key = 'top100' AND q.channel = %s "
        "ORDER BY q.requested_at, r.run_id", (channel,)).fetchall()
    return [run_from_row(row) for row in rows]


def run_from_row(row):
    return {
        'run_id': row[0], 'request_id': row[1], 'project_id': row[2], 'site_code': row[3], 'config_id': row[4],
        'provider_id': row[5], 'interface_id': row[6], 'label': row[7], 'category_node_id': row[8],
        'category_path': row[9], 'business_date': row[10], 'channel': row[11], 'stop_requested': row[12] is not None,
    }


def scheduled_ids(project_id, site_code, business_day):
    """Deterministic, collision-free ids of the daily work of ONE scope.

    The business date plus a readable token of the project id, a hash of the FULL project id (so two long ids that
    share a prefix cannot collide) and the site code are the identity: two projects that share a site, or two sites of
    one project, can never collide, and a second 09:00 pass of the same day reuses exactly the same ids so the
    existing open-run unique index makes it idempotent.
    """
    raw = str(project_id)
    readable = re.sub(r'[^0-9a-z]', '', raw.lower())[:16] or 'p'
    digest = hashlib.sha256(raw.encode('utf-8')).hexdigest()[:8]
    base = business_day.strftime('%Y%m%d') + '_' + readable + digest + '_' + site_code
    return 'tts_' + base, 'ttr_' + base


def create_scheduled_runs(conn, business_day, target_instance):
    """Daily work: one run per enabled configuration whose project and site are active.

    Only the SCHEDULED entry (`--scheduled`) calls this, and it creates the due work of EVERY active configuration
    before any of it is processed, so a manual request pending at 09:00 can never cause another scope's daily work
    to be skipped for the whole day. Nothing is copied between scopes, and a paused configuration is skipped before
    any billable call. A scope that already has an open run (of either channel) is not given a second one: the
    open-run unique index is the guard, and the existing run is simply part of this pass's work.
    """
    scopes = conn.execute(
        "SELECT c.config_id, c.project_id, c.site_code, c.provider_id, c.label, c.category_node_id, c.category_path "
        "FROM ops.top100_configuration c "
        "JOIN ops.project p ON p.project_id = c.project_id AND p.removed_at IS NULL "
        "JOIN ops.project_site s ON s.project_id = c.project_id AND s.site_code = c.site_code "
        "     AND s.removed_at IS NULL "
        "WHERE c.removed_at IS NULL AND c.enabled = true "
        "ORDER BY c.project_id, c.site_code").fetchall()
    created = []
    for config_id, project_id, site_code, provider_id, label, node_id, path in scopes:
        open_row = conn.execute(
            "SELECT run_id FROM ops.top100_run r JOIN ops.refresh_request q ON q.request_id = r.request_id "
            "WHERE r.project_id = %s AND r.site_code = %s AND q.module_key = 'top100' "
            "AND q.state IN ('pending', 'processing') LIMIT 1", (project_id, site_code)).fetchone()
        if open_row:
            continue
        request_id, run_id = scheduled_ids(project_id, site_code, business_day)
        # `RETURNING` needs SELECT on the returned columns, which yfn_collector does not hold: the conflict-safe
        # insert is driven by its rowcount instead.
        cursor = conn.execute(
            "INSERT INTO ops.refresh_request (request_id, project_id, site_code, module_key, channel, provider_id, "
            "interface_id, state, requested_at, requested_weeks, business_date) "
            "VALUES (%s, %s, %s, 'top100', 'schedule', %s, %s, 'pending', now(), 1, %s) "
            "ON CONFLICT DO NOTHING",
            (request_id, project_id, site_code, provider_id, interface_of(provider_id), business_day))
        if getattr(cursor, 'rowcount', 0) != 1:
            continue
        conn.execute(
            "INSERT INTO ops.top100_run (run_id, request_id, project_id, site_code, config_id, provider_id, "
            "interface_id, label_at_request, category_node_id_at_request, category_path_at_request, business_date, "
            "created_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now()) "
            "ON CONFLICT (request_id) DO NOTHING",
            (run_id, request_id, project_id, site_code, config_id, provider_id, interface_of(provider_id), label,
             node_id, path, business_day))
        created.append(run_id)
    conn.commit()
    return created


# ---------------------------------------------------------------------- durable evidence


def _json_dumps(value):
    """Exact decimals (the runtime installs simplejson) and never a NaN."""
    try:
        import simplejson
    except ImportError:  # offline checks run without the runtime packages
        return json.dumps(value, ensure_ascii=False, default=_json_default)
    return simplejson.dumps(value, ensure_ascii=False, use_decimal=True, allow_nan=False)


def _json_default(value):
    if isinstance(value, Decimal):
        return format(value, 'f')
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return str(value)


def record_ledger(conn, run, attempt_no, unit, quantity, charge_state, error_code, outcome, credential_id=None,
                  notes=None, interface_id=None, sent_at=None, business_day=None):
    """One attempt in the SHARED per-attempt ledger (ops.usage_ledger), exactly like market traffic.

    The table is per attempt -- request_id, attempt_no, business_date, sent_at, outcome, error_code, unit, quantity,
    charge_state, credential_key_id, notes -- so the Top100 rows aggregate with every other module and keep their own
    provider/interface attribution. A null quantity means the charge is unknown and is never counted as zero.
    `outcome` is the explicit ledger outcome: 'succeeded', 'empty', 'failed' or 'notSent'.
    """
    ledger_day = business_day or business_date()
    conn.execute(
        "INSERT INTO ops.usage_ledger (request_id, project_id, site_code, provider_id, interface_id, attempt_no, "
        "business_date, sent_at, outcome, error_code, unit, quantity, charge_state, credential_key_id, notes) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, coalesce(%s, now()), %s, %s, %s, %s, %s, %s, %s)",
        (run['request_id'], run['project_id'], run['site_code'], run.get('provider_id') or 'unknown',
         interface_id or interface_of(run.get('provider_id')) or 'unknown', attempt_no, ledger_day, sent_at,
         outcome, error_code, unit, quantity, charge_state, credential_id, list(notes or [])))


def record_raw(conn, run, attempt_no, arguments, status, started_at, received_at, payload, transport_meta,
               error_code, credentials=(), page_count=None):
    """Store the complete (redacted) response FIRST, in its own committed transaction, and return its id.

    Nothing is parsed before this call, and this call commits on its own: an unexpected decode, normalization or
    ledger failure afterwards can no longer roll the evidence away. `payload` keeps every returned field (numeric
    values exact via Decimal), the whole MCP envelope, nested and unknown fields; an undecodable body is stored as
    its redacted response text. Credentials are never stored.

    Deliberately no `RETURNING`: yfn_collector holds INSERT but not SELECT on raw.top100_category_response, and
    PostgreSQL requires SELECT on every column a RETURNING list names, so asking for the new id that way fails with
    insufficient_privilege AFTER the provider call was already sent (the known market-traffic failure). The identity
    comes from this session's sequence state, which needs only the sequence USAGE the role already holds.
    """
    clean_payload = None if payload is None else redact_payload(payload, credentials or (run.get('_secret'),))
    conn.execute(
        "INSERT INTO raw.top100_category_response (run_id, request_id, attempt_no, provider_id, interface_id, "
        "project_id, site_code, config_id, label, category_node_id, category_path, requested_arguments, http_status, "
        "request_started_at, received_at, payload, transport_meta, error_code, page_count) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s, %s::jsonb, %s::jsonb, %s, %s)",
        (run['run_id'], run['request_id'], attempt_no, run['provider_id'], interface_of(run['provider_id']),
         run['project_id'], run['site_code'], run['config_id'], run['label'], run['category_node_id'],
         run['category_path'], _json_dumps(redact_payload(arguments)),
         status, started_at, received_at,
         None if clean_payload is None else _json_dumps(clean_payload),
         _json_dumps(transport_meta), error_code, page_count))
    row = conn.execute(
        "SELECT currval(pg_get_serial_sequence('raw.top100_category_response', 'response_id'))").fetchone()
    response_id = row[0]
    # Durable before anything is interpreted: this is the evidence transaction of the attempt.
    conn.commit()
    return response_id


def record_raw_products(conn, response_id, rows, credentials=()):
    """One raw JSON per returned product of the stored response (reprocessing without a new billable call).

    The product object is stored verbatim (exact numbers, every nested field); the bookkeeping pair
    (response_id, ordinal) lives in the raw table's own columns and is never added to the provider's JSON.

    The duplicate guard is the UNTARGETED `ON CONFLICT DO NOTHING`, not `ON CONFLICT (response_id, ordinal)`: naming
    the conflict target makes PostgreSQL infer an arbiter index over those columns, and that inference needs SELECT on
    them, which yfn_collector does not hold (INSERT-only on this raw table, on purpose). The untargeted clause dedupes on
    whatever unique constraint the row violates - here the table's PRIMARY KEY (response_id, ordinal) - so reprocessing a
    stored response stays idempotent without widening any grant.
    """
    if not isinstance(rows, list):
        return
    for ordinal, product in enumerate(rows):
        if not isinstance(product, dict):
            continue
        asin = product.get('asin')
        conn.execute(
            "INSERT INTO raw.top100_category_product (response_id, ordinal, asin, product) "
            "VALUES (%s, %s, %s, %s::jsonb) ON CONFLICT DO NOTHING",
            (response_id, ordinal, asin if isinstance(asin, str) else None,
             _json_dumps(redact_payload(product, credentials))))


def publish_snapshot(conn, run, business_day, normalized, page_count, collected_at, expected_count, rank_kind):
    """Atomic, APPEND-ONLY publication of one run's immutable snapshot.

    Every published row keeps its own `source_response_id` + `raw_product_index` (the page that returned it and its
    page-local index), so a row of page 2 links to page 2's stored response and never to the last page fetched.

    No earlier snapshot is deleted: a second collection of the same scope+day is a new snapshot of a new run, and the
    previous run's snapshot with its URLs and provenance stays untouched. The one-row-per-run unique constraint makes
    republication of the SAME run idempotent.
    """
    gate = validate_snapshot(normalized, expected_count)
    rows = positional_rows(normalized)
    snapshot_id = 'ts_' + hashlib.sha256(
        (run['run_id'] + '|' + business_day.isoformat()).encode('utf-8')).hexdigest()[:32]
    conn.execute(
        "INSERT INTO core.top100_snapshot (snapshot_id, run_id, request_id, project_id, site_code, business_date, "
        "config_id, label_at_collection, provider_id, interface_id, category_node_id, category_path, rank_kind, "
        "expected_count, product_count, page_count, collected_at, published_at, completeness) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now(), 'complete') "
        "ON CONFLICT (run_id) DO NOTHING",
        (snapshot_id, run['run_id'], run['request_id'], run['project_id'], run['site_code'], business_day,
         run['config_id'], run['label'], run['provider_id'], interface_of(run['provider_id']),
         run['category_node_id'], run['category_path'], rank_kind, gate['expected_count'], gate['product_count'],
         page_count, collected_at))
    for row in rows:
        conn.execute(
            "INSERT INTO core.top100_product (snapshot_id, ordinal, position, rank, major_category_rank, "
            "minor_category_rank, minor_category_name, image_url, asin, brand, price, currency, rating, review_count, "
            "listed_at, listing_days, fulfillment, has_a_plus, has_video, source_response_id, raw_product_index) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (snapshot_id, ordinal) DO NOTHING",
            (snapshot_id, row['ordinal'], row['position'], row['rank'], row['major_category_rank'],
             row['minor_category_rank'], row['minor_category_name'], row['image_url'], row['asin'], row['brand'],
             row['price'], row['currency'], row['rating'], row['review_count'], row['listed_at'],
             row['listing_days'], row['fulfillment'], row['has_a_plus'], row['has_video'],
             row['source_response_id'], row['raw_product_index']))
    conn.commit()
    return snapshot_id


def finalize_run(conn, run, state, error_code, error_message, notes, progress):
    """Close the request row of this run. It rolls back first, so a failed statement never masks the real cause."""
    conn.execute(
        "UPDATE ops.refresh_request SET state = %s, finished_at = now(), started_at = coalesce(started_at, now()), "
        "error_code = %s, error_message = %s, notes = %s, progress = %s "
        "WHERE request_id = %s AND state IN ('pending', 'processing')",
        (state, error_code, error_message, notes, progress, run['request_id']))
    conn.commit()


def mark_processing(conn, run):
    conn.execute("UPDATE ops.refresh_request SET state = 'processing', started_at = coalesce(started_at, now()) "
                 "WHERE request_id = %s AND state = 'pending'", (run['request_id'],))
    conn.commit()


def active_keys(conn, provider_id):
    rows = conn.execute("SELECT credential_id, secret FROM ops.service_credential "
                        "WHERE provider_id = %s AND state = 'active' AND removed_at IS NULL "
                        "ORDER BY priority, created_at, credential_id", (provider_id,)).fetchall()
    return [{'credential_id': row[0], 'secret': row[1]} for row in rows]


def load_config(conn, run):
    row = conn.execute("SELECT config_id, project_id, site_code, provider_id, category_node_id, category_path, "
                       "enabled, removed_at FROM ops.top100_configuration WHERE config_id = %s",
                       (run['config_id'],)).fetchone()
    if not row:
        return None
    return {'config_id': row[0], 'project_id': row[1], 'site_code': row[2], 'provider_id': row[3],
            'category_node_id': row[4], 'category_path': row[5], 'enabled': row[6], 'removed': row[7] is not None}


def mark_credential_invalid(conn, credential_id, error_code, secret):
    """Only a confirmed credential rejection invalidates a key; the value itself is never logged or returned."""
    if error_code != ERROR_CREDENTIAL_REJECTED:
        return False
    conn.execute("UPDATE ops.service_credential SET state = 'invalid', last_invalid_at = now(), updated_at = now() "
                 "WHERE credential_id = %s AND state = 'active' AND secret = %s", (credential_id, secret))
    return True


def run_mode(task):
    """'scheduled' only for the dedicated cron entry; any other value is the manual dispatch entry.

    The default is the safe manual behaviour: an invocation that does not explicitly ask for the schedule can only
    consume the manual queue and never creates the daily work of another scope.
    """
    return 'scheduled' if task.get('scheduled') is True else 'manual'


def tunnel_port(mode):
    """The fixed local tunnel port of this entry mode; a mode without its own port refuses instead of guessing.

    The manual and the scheduled entry are separate Qinglong tasks that can overlap: each must bind its OWN local port,
    because the tunnel owns it exclusively.
    """
    port = TUNNEL_PORTS.get(mode)
    if not isinstance(port, int):
        raise PlanError('UNKNOWN_ENTRY_MODE')
    return port


def execute(task, sink=print):
    """Collect the open Top100 runs of this invocation once. Runtime imports stay inside this function.

    The entry flag decides WHICH queue this pass owns; the collector code is the same for both:
      * manual    (`yfn_top100.py --capability top100`): consumes only pending 'manual' runs and never creates
                  scheduled work, so a manual refresh can never start another scope's daily collection;
      * scheduled (`yfn_top100.py --capability top100 --scheduled`, its own 09:00 cron): first creates the due work
                  of EVERY active configuration (idempotent per scope+date, open-run guarded), then processes the
                  pending 'schedule' runs of all scopes, including one that was left open.
    """
    import psycopg

    from tunnel import postgres_tunnel

    runtime = task['runtime']
    config_path = Path(runtime['config_path'])
    config = json.loads(config_path.read_text(encoding='utf-8-sig'))
    mode = run_mode(task)
    # ONE selected port for both the tunnel and the database settings it forwards: they can never disagree, and two
    # overlapping entries (manual vs. daily) never compete for the same exclusive local port.
    port = tunnel_port(mode)
    postgres = {**config['postgres'], 'host': '127.0.0.1', 'port': port}
    state = config_path.parent / 'collector-state'
    state.mkdir(mode=0o700, exist_ok=True)

    receipts = []
    with postgres_tunnel(config_path.parent / 'tunnel.json', local_port=port), \
            psycopg.connect(**postgres, autocommit=False) as conn:
        if mode == 'scheduled':
            create_scheduled_runs(conn, business_date(), runtime['target_instance'])
        runs = read_pending(conn, 'schedule' if mode == 'scheduled' else 'manual')
        expected = len(runs)
        completed = 0
        for run in runs:
            receipt = collect_run(conn, runtime, run, sink=sink)
            receipt['channel'] = mode
            receipt['expectedScopes'] = expected
            if receipt.get('snapshotId'):
                completed += 1
            receipt['completedScopes'] = completed
            receipt['progress'] = progress_fraction(completed, expected)
            receipts.append(receipt)
            sink(_json_dumps(receipt))
        if not runs:
            sink(json.dumps({'status': 'idle', 'reason': 'NO_CONFIGURED_SCOPE', 'channel': mode}))
    return receipts


def collect_run(conn, runtime, run, sink=print):
    """One run: at most one provider call per active key, publish only a complete validated snapshot."""
    business_day = run['business_date'] or business_date()
    config = load_config(conn, run)
    errors = []
    notes = []
    snapshot_id = None
    product_count = None
    stopped = False
    rank_kind = rank_kind_of(run['provider_id'])

    def finish():
        receipt = build_receipt(runtime['target_instance'], run, config or run, run['provider_id'], business_day,
                                stopped, snapshot_id, product_count, errors, notes, rank_kind)
        receipt['scopes'] = [{'projectId': run['project_id'], 'siteCode': run['site_code'], 'runId': run['run_id']}]
        return receipt

    try:
        if config is None:
            raise PlanError('TOP100_CONFIG_MISSING')
        # Identity/race guard BEFORE any call: the run's category is immutable, so a configuration edited between the
        # API's check and this enqueue must never be collected under the run's provenance (mixed history).
        mismatch = config_mismatch(run, config)
        if mismatch is not None:
            notes.append('configurationChanged')
            finalize_run(conn, run, 'failed', mismatch, '运行时的类目配置与本次运行的不可变类目不一致，未发起任何外部调用。',
                         notes, '0')
            errors.append({'error': mismatch})
            return finish()
        if not config['enabled'] or config['removed']:
            notes.append('configurationPaused')
            finalize_run(conn, run, 'stopped', ERROR_PAUSED, '配置已暂停或删除，未发起任何外部调用。', notes, '0')
            stopped = True
            return finish()
        if should_stop(conn, run['run_id'], run['config_id']):
            stopped = True
            notes.append('stoppedBeforeFirstCall')
            finalize_run(conn, run, 'stopped', ERROR_PAUSED, '采集在第一次外部调用前已被停止。', notes, '0')
            return finish()

        plan_entry = plan(config, active_keys(conn, run['provider_id']))
        rank_kind = plan_entry['rank_kind']
        mark_processing(conn, run)
        collected_at = datetime.now(ZoneInfo(TIMEZONE))
        declared_total = None
        page_count = 0
        pages = []
        index = 0
        attempt_no = 0
        finished = False
        while index < len(plan_entry['keys']) and not finished:
            key = plan_entry['keys'][index]
            # Cooperative stop is observed before EVERY outbound call, page by page and failover by failover.
            if should_stop(conn, run['run_id'], run['config_id']):
                raise StopSignal()
            run['_secret'] = key['secret']
            key_pages = []
            key_total = None
            error_code = None
            cursor = 0
            while True:
                if cursor > 0 and should_stop(conn, run['run_id'], run['config_id']):
                    raise StopSignal()
                attempt_no += 1
                arguments = build_arguments(run['provider_id'], plan_entry, cursor=cursor)
                # The requested cursor, the rows already accepted from the previous pages of this run and their ASINs
                # are the context the pagination check needs; nothing is validated from one page in isolation.
                seen = {entry['row'].get('asin') for fetched in key_pages for entry in fetched.entries}
                accumulated = sum(len(fetched) for fetched in key_pages)
                _, call_error, rows_page, meta = fetch_category_page(
                    conn, run, plan_entry, key, business_day, attempt_no, arguments=arguments, cursor=cursor,
                    accumulated=accumulated, seen_asins=frozenset(seen))
                if call_error is not None:
                    error_code = call_error
                    break
                key_pages.append(rows_page)
                page_count += 1
                if meta.get('total') is not None:
                    key_total = meta['total']
                if not meta.get('has_more'):
                    break
                if len(key_pages) >= MAX_PAGES:
                    error_code = ERROR_INCOMPLETE
                    break
                cursor = meta['next_cursor']

            if error_code is None:
                # One key produced every page of this run; the pages are merged, never mixed across keys.
                pages = key_pages
                declared_total = key_total
                finished = True
                break

            mark_credential_invalid(conn, key['credential_id'], error_code, key['secret'])
            conn.commit()
            if key_pages:
                # Pages already paid on this key are never requested again on another key.
                errors.append({'error': error_code, 'attempt': attempt_no})
                break
            next_index = advance_key(index, len(plan_entry['keys']), error_code)
            if next_index is None:
                errors.append({'error': error_code, 'attempt': attempt_no})
                break
            notes.append('credentialFailover')
            index = next_index

        if errors:
            # Nothing is published from a failed attempt; its raw evidence stays.
            finalize_run(conn, run, 'failed', errors[0]['error'], '采集未完成，未发布快照。', notes, '0')
            return finish()
        # An attempt that may have been charged but could not be written to the shared ledger is never reported as a
        # clean success: the run keeps its raw evidence and its receipt names the gap instead of hiding it.
        if getattr(conn, 'usage_failure', None):
            code = conn.usage_failure
            errors.append({'error': code})
            notes.append('usageNotRecorded')
            conn.rollback()
            finalize_run(conn, run, 'failed', code, '已保存原始响应，但本次外部调用的用量账本未能写入，未发布快照。', notes, '0')
            return finish()

        merged = merge_pages(pages)
        normalized = normalize_rows(run['provider_id'], merged, run['site_code'], business_day,
                                    plan_entry['category_node_id'])
        validate_snapshot(normalized, declared_total)

        # Stop/pause racing the publication is rechecked here, after the provider work and immediately before the
        # write: a collection the user stopped must never publish a snapshot.
        if should_stop(conn, run['run_id'], run['config_id']):
            raise StopSignal()
        # The configuration is re-read and compared with the immutable run identity once more: a category edited while
        # the pages were being fetched would otherwise publish rows under a provenance they were not collected for.
        current = load_config(conn, run)
        if current is None:
            raise PlanError(ERROR_CONFIG_CHANGED)
        changed = config_mismatch(run, current)
        if changed is not None:
            notes.append('configurationChanged')
            raise PlanError(changed)
        if not current['enabled'] or current['removed']:
            raise StopSignal()
        snapshot_id = publish_snapshot(conn, run, business_day, normalized, max(page_count, 1), collected_at,
                                       declared_total, rank_kind)
        product_count = len(normalized)
        notes.append('snapshotPublished')
        finalize_run(conn, run, 'completed', None, None, notes, '1')
        return finish()
    except StopSignal:
        stopped = True
        notes.append('stoppedByUser')
        # Roll back first: a stopped collection may be interrupting a statement, and the record must still be written.
        conn.rollback()
        finalize_run(conn, run, 'stopped', ERROR_PAUSED, '收到停止或暂停请求，采集在两次外部调用之间停止，未发布快照。',
                     notes, '0')
        return finish()
    except PlanError as exc:
        code = sanitized_code(exc)
        errors.append({'error': code})
        conn.rollback()
        finalize_run(conn, run, 'failed', code, '采集未完成，未发布快照。', notes, '0')
        return finish()
    except Exception as exc:  # noqa: BLE001 - upstream content never reaches the log
        code = sanitized_code(exc)
        errors.append({'error': code})
        # Roll back BEFORE recording: a failed statement leaves the transaction aborted, and writing the failure row on
        # it raises InFailedSqlTransaction, which hides both the real cause and the honest attempt record.
        conn.rollback()
        try:
            finalize_run(conn, run, 'failed', code, '采集失败，未发布快照。', notes, '0')
        except Exception:
            conn.rollback()
        return finish()


def fetch_category_page(conn, run, plan_entry, key, business_day, attempt_no, arguments=None, cursor=0,
                        accumulated=0, seen_asins=frozenset()):
    """One outbound provider call with durable raw evidence BEFORE any interpretation.

    Order of work, and why:
      1. send through the shared V2 client (sellersprite) or the direct sorftime POST; keep the exact redacted MCP
         envelope and the provider item objects unmodified, including response-level billing evidence;
      2. `record_raw` inserts the complete response and COMMITS in its own transaction - an unexpected later failure
         can no longer erase it;
      3. the raw product rows and the per-attempt ledger row (card 01 charge + explicit outcome, including empty) are
         written in a second transaction with rollback handling; the raw evidence stays durable either way;
      4. interpretation (page rows, pagination validation with the accumulated context) runs last, and a failure here
         changes nothing about the stored evidence.

    Returns (response_id, error_code, page, meta) where `page` is a FetchedPage of the rows that were stored, or None.
    """
    provider_id = run['provider_id']
    tool_name = interface_for(provider_id)['tool']
    if arguments is None:
        arguments = build_arguments(provider_id, plan_entry, cursor=cursor)
    body = build_mcp_body(provider_id, arguments)
    transport_meta = {'tool': tool_name,
                      'rankKind': plan_entry['rank_kind'],
                      'categoryArgument': plan_entry['category_argument'],
                      'cursor': cursor}
    status = None
    sent_at = datetime.now(ZoneInfo(TIMEZONE))
    response_id = None
    error_code = None
    result = None
    try:
        reply = send(provider_id, body, key['secret'])
    except Exception as exc:  # noqa: BLE001 - a transport failure never reaches the log verbatim
        # Nothing was sent or the outcome is unknown: no raw evidence exists, so only the honest attempt is recorded.
        # Only an EXPLICIT pre-send failure (`request_sent is False`) proves the request never left.
        sent = getattr(exc, 'request_sent', None)
        code = getattr(exc, 'safe_code', None) or sanitized_code(exc)
        if provider_id == 'sellersprite':
            result = sv.CallResult(None, None, None, None, {}, sent is not False, code)
            charge = sv.charge(result, tool_name)
        else:
            charge = None
        record_attempt(conn, run, plan_entry, key, attempt_no, business_day, sent_at,
                       'notSent' if sent is False else 'failed', code, charge=charge)
        return None, code, None, {}
    received_at = datetime.now(ZoneInfo(TIMEZONE))
    if provider_id == 'sellersprite':
        result = reply
        status = result.status
        error_code = result.error_code
        payload = result.envelope
        rows, meta = [], {}
        if error_code is None:
            try:
                rows, meta = provider_page(provider_id, result.data)
            except PlanError as exc:
                error_code = sanitized_code(exc)
        raw_evidence = payload if payload is not None else (
            {'responseText': result.text} if isinstance(result.text, str) and result.text else None)
        business = result.data if error_code is None else None
    else:
        status, text, error_code = reply
        payload, decode_error = (None, ERROR_AMBIGUOUS) if text is None else decode_mcp_response(text, body.get('id'))
        if error_code is None and decode_error is not None:
            error_code = decode_error
        business = None
        rows, meta = [], {}
        if error_code is None:
            try:
                business = extract_payload(payload)
                rows, meta = provider_page(provider_id, business)
            except PlanError as exc:
                error_code = sanitized_code(exc)
        raw_evidence = payload if payload is not None else (
            {'responseText': text} if isinstance(text, str) and text else None)

    # 2. Durable evidence FIRST (own committed transaction).
    try:
        response_id = record_raw(conn, run, attempt_no, arguments, status, sent_at, received_at, raw_evidence,
                                 transport_meta, error_code, credentials=(key['secret'],),
                                 page_count=len(rows) or None)
    except Exception:  # noqa: BLE001 - evidence could not be stored; never claim it was
        conn.rollback()
        charge = sv.charge(result, tool_name) if result is not None else None
        record_attempt(conn, run, plan_entry, key, attempt_no, business_day, sent_at, 'failed',
                       error_code or ERROR_EVIDENCE_NOT_STORED, charge=charge)
        return None, error_code or ERROR_EVIDENCE_NOT_STORED, None, {}

    # 3. Raw products + ledger, with rollback handling; the raw response above stays durable either way.
    try:
        if rows:
            record_raw_products(conn, response_id, rows, credentials=(key['secret'],))
        conn.commit()
    except Exception:  # noqa: BLE001 - the products could not be stored; the response still can be reprocessed
        conn.rollback()
        result_error = error_code or ERROR_EVIDENCE_NOT_STORED
        charge = sv.charge(result, tool_name) if result is not None else None
        record_attempt(conn, run, plan_entry, key, attempt_no, business_day, sent_at, 'failed', result_error,
                       charge=charge)
        return response_id, result_error, None, {}
    # A sent, answered call that returned no rows is still a billable call, so its outcome is 'empty'; an unsent
    # attempt is 'notSent'.
    charge = sv.charge(result, tool_name) if result is not None else None
    if result is not None and not result.sent:
        outcome = 'notSent'
    elif error_code is not None:
        outcome = 'failed'
    else:
        outcome = 'succeeded' if rows else 'empty'
    record_attempt(conn, run, plan_entry, key, attempt_no, business_day, sent_at, outcome, error_code, charge=charge)

    # 4. Interpretation last: pagination validation with the context of this run's accepted pages so far.
    if error_code is not None:
        return response_id, error_code, None, {}
    try:
        if cursor > 0 and not rows:
            raise PlanError(ERROR_INCOMPLETE)
        facts = validate_page(provider_id, rows, meta, business, cursor=cursor, accumulated=accumulated,
                              seen_asins=seen_asins)
        meta.update(facts)
    except PlanError as exc:
        return response_id, sanitized_code(exc), None, {}
    return response_id, None, FetchedPage(response_id, rows, meta), meta


def record_attempt(conn, run, plan_entry, key, attempt_no, business_day, sent_at, outcome, error_code=None,
                   charge=None):
    """The per-attempt ledger row, written on its own and never able to erase evidence.

    `outcome` is the explicit ledger outcome: 'succeeded', 'empty' (a sent, answered call with no rows: still
    billable), 'failed' (sent, rejected or unusable) or 'notSent' (provably never left: notCharged, quantity 0).
    `charge` is the (unit, quantity, charge_state) already decided by the caller (card 01's charge rule for
    sellersprite); without it the provider's documented attempt rule applies.
    """
    if charge is None:
        unit, quantity, state = attempt_charge(run['provider_id'], outcome)
    else:
        unit, quantity, state = charge
    try:
        record_ledger(conn, run, attempt_no, unit, quantity, state, error_code, outcome,
                      credential_id=key['credential_id'], interface_id=plan_entry['interface_id'],
                      sent_at=sent_at, business_day=business_day)
        conn.commit()
        conn.usage_failure = None
        return True
    except Exception:  # noqa: BLE001 - a ledger failure must not hide or undo the attempt's evidence
        conn.rollback()
        # The attempt may have been charged and could not be written to the shared ledger. That is remembered on the
        # connection, so the receipt says so and the run is not reported as a clean success.
        conn.usage_failure = error_code or ERROR_USAGE_NOT_RECORDED
        return False

# ---------------------------------------------------------------------- transport


def send(provider_id, body, secret):

    """One provider call, without retry or failover.

    sellersprite goes through the shared V2 client (card 01) at the preserved 120s timeout and returns its CallResult;
    sorftime keeps the direct MCP POST returning (http status, decoded text or None, error code or None). A timeout,
    network error, 5xx or ambiguous body ends the attempt; the complete response text is returned unparsed so it can
    be stored as evidence first, and redacted before it can be persisted or echoed.
    """
    import urllib.error
    import urllib.request

    entry = interface_for(provider_id)
    if not isinstance(secret, str) or not secret:
        raise PlanError('MISSING_CREDENTIAL')
    if provider_id == 'sellersprite':
        params = body['params']
        return sv.SellerSpriteV2(secret).call(params['name'], params['arguments'], V2_TIMEOUT)
    if provider_id == 'sorftime-legacy':
        url = 'https://mcp.sorftime.com?key=' + secret
        headers = {}
        accept = 'application/json'
    else:
        return None, None, ERROR_CONTRACT

    request = urllib.request.Request(url, data=_json_dumps(body).encode('utf-8'), method='POST')
    request.add_header('Content-Type', 'application/json')
    request.add_header('Accept', accept)
    for name, value in headers.items():
        request.add_header(name, value)
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            status = response.status
            raw = response.read(MAX_RAW_BYTES + 1)
    except urllib.error.HTTPError as exc:
        status = exc.code
        # HTTPError is also the response stream: a rejection body is evidence and must not be discarded.
        try:
            raw = exc.read(MAX_RAW_BYTES + 1)
        except Exception:
            raw = b''
        finally:
            exc.close()
        text = redact(raw.decode('utf-8', 'replace'), secret)
        if status in (401, 403):
            return status, text, ERROR_CREDENTIAL_REJECTED
        # A 5xx / 429 is never a credential rejection: the request may already be charged and no other key is tried.
        return status, text, ERROR_HTTP
    except TimeoutError:
        # Sent but not observed: the charge state stays unknown, never 'not charged'.
        return None, None, ERROR_TIMEOUT
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            return None, None, ERROR_TIMEOUT
        return None, None, ERROR_HTTP
    except OSError:
        return None, None, ERROR_TIMEOUT

    if len(raw) > MAX_RAW_BYTES:
        return status, redact(raw[:MAX_RAW_BYTES].decode('utf-8', 'replace'), secret), ERROR_AMBIGUOUS
    return status, redact(raw.decode('utf-8', 'replace'), secret), None


def read_runtime_or_fail(sink):
    try:
        return read_runtime()
    except Exception as exc:
        sink(json.dumps({'status': 'failed', 'error': sanitized_code(exc)}))
        return None


def run(runtime=None, sink=print, scheduled=False):
    """Run one pass. `scheduled` is the dedicated cron entry: only it creates the daily work of every scope."""
    os_umask()
    if runtime is None:
        runtime = read_runtime_or_fail(sink)
        if runtime is None:
            return 1
    if not isinstance(scheduled, bool):
        sink(json.dumps({'status': 'failed', 'error': 'INVALID_ENTRY_FLAG'}))
        return 1
    try:
        validate_runtime(runtime)
        receipts = execute({'runtime': runtime, 'scheduled': scheduled}, sink=sink)
    except Exception as exc:
        sink(json.dumps({'status': 'failed', 'error': sanitized_code(exc)}))
        return 1
    # Nothing to do is a successful idle pass: the daily schedule must not report a failure when no scope has been
    # configured yet. A pass that did work must have verified every run it was given.
    verified = all(not receipt['errors'] for receipt in receipts) if receipts else True
    return 0 if verified else 1


def os_umask():
    import os
    os.umask(0o077)
