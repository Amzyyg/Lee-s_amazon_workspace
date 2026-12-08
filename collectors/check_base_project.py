"""Offline checks for the base snapshot projector. No ERP, tunnel or database access.

psycopg/simplejson are not installed for the local interpreter, so the two modules the real
attribute mapper imports are replaced by empty stubs. Nothing here opens a connection.
"""
import ast
import sys
import types
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

for name in ('psycopg', 'simplejson'):
    if name not in sys.modules:
        sys.modules[name] = types.ModuleType(name)
sys.modules['psycopg'].sql = sys.modules.setdefault('psycopg.sql', types.ModuleType('psycopg.sql'))

import base_project  # noqa: E402
from contracts import ContractError, normalize, rows_at  # noqa: E402
from listing_attributes_project import attributes  # noqa: E402
from raw_plan import PlanError  # noqa: E402

MARKETS = ['1', '2']
CORE_SHOP_COLUMNS = {
    'market_id', 'market_name', 'store_name', 'seller_id', 'country_id', 'country_code', 'country_name',
    'area_id', 'area_name', 'warehouse_id', 'warehouse_name', 'market_state', 'api_state', 'ads_state'}
CORE_LISTING_COLUMNS = {
    'listing_id', 'parent_listing_id', 'market_id', 'asin', 'parent_asin', 'sku', 'msku', 'fnsku', 'title',
    'image_url', 'brand', 'category_id', 'category_name', 'sales_state', 'asin_type', 'fulfillment',
    'sales_manager', 'sales_manager_ids', 'product_manager', 'product_manager_id', 'currency', 'sale_price',
    'avg_seven_units', 'avg_fifteen_units', 'avg_thirty_units', 'fba_quantity', 'fbm_quantity',
    'warehouse_id', 'review_quantity', 'rating_quantity', 'average_star'}
SHOPS_PAYLOAD = {'code': 200, 'data': {'total': 2, 'rows': [
    {'sellerId': 's1', 'areaId': 'a1', 'areaName': 'Area', 'marketListVos': [
        {'marketId': '1', 'marketName': 'US', 'store': 'Store A', 'countryId': 'c1', 'countryCode': 'US',
         'countryName': 'United States', 'warehouseId': '3', 'warehouseName': 'W', 'marketState': 1,
         'apiState': 1, 'adsState': 1},
        {'marketId': '2', 'marketName': 'CA', 'store': 'Store B', 'countryCode': 'CA'}]},
    {'sellerId': 's9', 'marketListVos': [
        {'marketId': '2', 'marketName': 'CA', 'store': 'Store C', 'countryCode': 'CA'}]}]}}
LISTINGS_PAYLOAD = {'code': 200, 'data': {'total': 2, 'rows': [
    {'id': 'p1', 'marketId': '1', 'product': 'SKU-P1', 'variationAsin': 'B0PARENT',
     'salePriceAmount': {'currencyAmount': '19.99', 'currencyCode': 'USD'},
     'trialWarehouseFeeAmount': {'currencyAmount': '3.50', 'currencyCode': 'USD'},
     'packageL': '10', 'packageW': '5', 'packageH': '4', 'packageWeight': '1.25',
     'packageLUnits': 'CM', 'packageWUnits': 'CM', 'packageHUnits': 'CM', 'packageWeightUnits': 'KG',
     'sellingManagerId': ['m1', 'm2'], 'childList': [
         {'id': 'c1', 'marketId': '1', 'product': 'SKU-C1', 'fbaFee': '2.5',
          'packageLUnits': 'CM', 'packageWUnits': 'IN', 'packageHUnits': 'CM'},
         {'id': 'c2', 'marketId': '1', 'product': 'SKU-C2', 'childList': []}]},
    {'id': 'p2', 'marketId': '2', 'product': 'SKU-P2'}]}}


def check_shops_nested_flattening():
    rows = list(rows_at('shops', SHOPS_PAYLOAD))
    assert len(rows) == 3
    assert rows[0][1] == ['data', 'rows', '0', 'marketListVos', '0']
    assert rows[1][1] == ['data', 'rows', '0', 'marketListVos', '1']
    assert rows[2][1] == ['data', 'rows', '1', 'marketListVos', '0']
    first = base_project.base_row('shops', rows[0][0], MARKETS)
    assert set(first) == CORE_SHOP_COLUMNS
    assert (first['market_id'], first['store_name'], first['seller_id']) == ('1', 'Store A', 's1')
    assert (first['area_id'], first['area_name']) == ('a1', 'Area')
    missing = base_project.base_row('shops', rows[1][0], MARKETS)
    assert missing['warehouse_id'] is None and missing['market_state'] is None


def check_listings_children_and_attributes():
    rows = list(rows_at('listings', LISTINGS_PAYLOAD))
    assert [row[1] for row in rows] == [
        ['data', 'rows', '0'],
        ['data', 'rows', '0', 'childList', '0'],
        ['data', 'rows', '0', 'childList', '1'],
        ['data', 'rows', '1']]
    parent, child, grandchild, sibling = (row[0] for row in rows)
    parent_row = base_project.base_row('listings', parent, MARKETS)
    assert set(parent_row) == CORE_LISTING_COLUMNS
    assert (parent_row['listing_id'], parent_row['parent_listing_id']) == ('p1', None)
    assert (parent_row['currency'], parent_row['sale_price']) == ('USD', Decimal('19.99'))
    assert parent_row['sales_manager_ids'] == ['m1', 'm2']
    child_row = base_project.base_row('listings', child, MARKETS)
    assert child_row['parent_listing_id'] == 'p1'
    assert child_row['currency'] is None
    assert base_project.base_row('listings', grandchild, MARKETS)['parent_listing_id'] == 'p1'
    assert base_project.base_row('listings', sibling, MARKETS)['market_id'] == '2'
    parent_attrs = attributes(parent, parent_row['currency'])
    assert len(parent_attrs) == 9
    assert parent_attrs[:3] == [Decimal('3.50'), 'USD', 'trialWarehouseFeeAmount.currencyAmount']
    assert (parent_attrs[3], parent_attrs[4], parent_attrs[5]) == (Decimal('10'), Decimal('5'), Decimal('4'))
    assert parent_attrs[6] == 'CM' and parent_attrs[7] == Decimal('1.25') and parent_attrs[8] == 'KG'
    child_attrs = attributes(child, child_row['currency'])
    assert child_attrs[:3] == [Decimal('2.5'), None, 'fbaFee']
    assert child_attrs[3:8] == [None] * 5, 'missing package fields stay null'
    assert child_attrs[6] is None, 'mixed package units must stay unresolved'
    grandchild_attrs = attributes(grandchild, base_project.base_row('listings', grandchild, MARKETS)['currency'])
    assert grandchild_attrs[:3] == [None, None, 'fbaFee'], 'no fee and no currency must stay null'


def check_identity_scope_and_source_guards():
    outside = {'marketId': '9', 'marketName': 'Other'}
    try:
        base_project.base_row('shops', outside, MARKETS)
    except PlanError as exc:
        assert str(exc) == 'BASE_ROW_OUTSIDE_SELECTED_MARKETS'
    else:
        raise AssertionError('market outside scope was accepted')
    try:
        base_project.base_row('listings', {'id': 'x'}, MARKETS)
    except ContractError as exc:
        assert str(exc) == 'MISSING_marketId'
    else:
        raise AssertionError('listing without market id was accepted')
    first = base_project.identity('listings', {'market_id': '1', 'listing_id': 'p1'})
    second = base_project.identity('listings', {'market_id': '1', 'listing_id': 'p1'})
    assert first == second == ('1', 'p1')
    assert base_project.identity('shops', {'market_id': '2'}) == ('2',)
    for spec, markets, expected in (
            ({'id': '040', 'dataset': 'sp_campaign'}, MARKETS, 'BASE_SOURCE_UNSUPPORTED'),
            ({'id': '009', 'dataset': 'shops'}, [], 'BASE_MARKET_SCOPE_REQUIRED')):
        try:
            base_project.project_base(None, spec, 1, 'acct', markets)
        except PlanError as exc:
            assert str(exc) == expected, (str(exc), expected)
        else:
            raise AssertionError(expected + ' not raised')


def check_source_ordering_and_wiring():
    source = (HERE / 'base_project.py').read_text(encoding='utf-8')
    order = ['with conn.transaction():', 'INSERT INTO raw.response_page', 'INSERT INTO core.{}',
             'core.listing_attributes', 'DELETE FROM core.published_batch',
             'INSERT INTO core.published_batch', 'INSERT INTO core.reporting_batch']
    positions = [source.index(text) for text in order]
    assert positions == sorted(positions), list(zip(order, positions))
    for text in ("attributes(row, values['currency'])", 'BASE_IDENTITY_DUPLICATE',
                 'BASE_PUBLICATION_POINTER_REJECTED', "ON CONFLICT DO NOTHING"):
        assert text in source, text
    tree = ast.parse(source)
    for node in tree.body:
        if isinstance(node, ast.Import):
            assert all(alias.name not in ('psycopg', 'simplejson') for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            assert (node.module or '') not in ('psycopg', 'psycopg.sql', 'simplejson',
                                               'listing_attributes_project', 'tunnel')
    projector = (HERE / 'reporting_project.py').read_text(encoding='utf-8')
    ast.parse(projector)
    assert "from base_project import BASE_INTERFACES, project_base" in projector
    assert "codes=[*BASE_INTERFACES,*AD_SOURCES,'070','072']" in projector
    assert projector.index('nonlocal countries') < projector.index('count=project_base(')
    assert "if code=='009' and count is not None:" in projector
    reload_at = projector.index("if code=='009' and count is not None:")
    assert projector.index('countries=dict(conn.execute(COUNTRIES_SQL', reload_at) > reload_at
    assert "return project_one(conn,contracts[code],batch,day,config['source_account'],config['market_ids'],countries)" in projector


CHECKS = (check_shops_nested_flattening, check_listings_children_and_attributes,
          check_identity_scope_and_source_guards, check_source_ordering_and_wiring)


def main():
    failed = 0
    for check in CHECKS:
        try:
            check()
        except Exception as exc:
            failed += 1
            print('FAIL', check.__name__, type(exc).__name__, str(exc)[:300])
        else:
            print('ok  ', check.__name__)
    print('checks:', len(CHECKS), 'failed:', failed)
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
