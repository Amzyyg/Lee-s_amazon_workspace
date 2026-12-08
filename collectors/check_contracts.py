"""Small offline contract checks; no API, credentials, database, or collection."""
import ast
from datetime import date
from decimal import Decimal
from pathlib import Path

from contracts import ContractError, normalize, pagination_count, rows_at
from collect import dumps, redact
import simplejson

for name in ('collect.py', 'contracts.py'):
    ast.parse(Path(__file__).with_name(name).read_text(encoding='utf-8'))

payload = {'data': [{'id': 9223372036854775807, 'amount': Decimal('12345.67890123456789'),
                     'newField': {'unknown': [None, '', 0]}, 'refreshToken': 'not-real'}]}
clean, paths = redact(payload)
assert clean['data'][0]['newField'] == payload['data'][0]['newField']
assert clean['data'][0]['refreshToken'] == '[redacted]'
assert payload['data'][0]['refreshToken'] == 'not-real'
assert paths == ['/data/0/refreshToken']
assert simplejson.loads(dumps(clean), use_decimal=True)['data'][0]['amount'] == payload['data'][0]['amount']
assert simplejson.loads(dumps(clean), use_decimal=True)['data'][0]['id'] == 9223372036854775807

shops = {'data': {'rows': [{'sellerId': 'seller', 'areaId': 1, 'marketListVos': [{'marketId': 4, 'store': 'shop'}]}]}}
row, raw_path = list(rows_at('shops', shops))[0]
assert row['sellerId'] == 'seller' and raw_path == ['data','rows','0','marketListVos','0']
assert normalize('shops', row, None, None)['market_id'] == '4'
assert pagination_count('shops', [{'marketListVos': [{}] * 10}, {'marketListVos': [{}] * 10}]) == 20
assert pagination_count('listings', [{'childList': [{}, {}]}]) == 1

listings = {'data': {'rows': [{'id': 1, 'marketId': 4, 'childList': [{'id': 2, 'marketId': 4}]}]}}
children = list(rows_at('listings', listings))
assert len(children) == 2 and children[1][0]['_parent_listing_id'] == '1'

sales = normalize('product_performance', {'id': None, 'marketId': 4, 'orders': 2, 'adsOrders': None,
                  'orderProductSalesAmount': {'currencyAmount': Decimal('1.23'), 'currencyCode': 'EUR'}}, date(2026,1,1), None)
assert sales['source_id'] is None and sales['ad_orders'] is None and sales['currency'] == 'EUR'
assert sales['sales'] == Decimal('1.23')
try:
    normalize('sp_campaign', {'marketId': 4, 'campaignId': 9223372036854775807, 'createDate': '2026-01-02'}, date(2026,1,1), '4')
except ContractError as error:
    assert str(error) == 'DATE_MISMATCH'
else:
    raise AssertionError('Date mismatch was accepted')
print('Offline contracts passed: raw completeness/redaction/precision, nested lineage, missing source ID, date boundary.')
