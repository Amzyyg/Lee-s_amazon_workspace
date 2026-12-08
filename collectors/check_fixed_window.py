"""Offline checks for the fixed-window planner, receipt and patched capture. No ERP, tunnel or database."""
import ast
import json
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import fixed_window  # noqa: E402
from raw_plan import PlanError, load_contracts  # noqa: E402

TODAY = date(2025, 3, 15)
RUNTIME = {'warehouse_ids': ['11']}
MARKETS = ['1', '2']


def check_windows():
    assert fixed_window.resolve_window('recentTwoDayAdsSales', TODAY) == (date(2025, 3, 14), TODAY)
    assert fixed_window.resolve_window('todaySpSales', TODAY) == (TODAY, TODAY)
    assert fixed_window.resolve_window('salesYesterdayToday', TODAY) == (date(2025, 3, 14), TODAY)
    assert fixed_window.CAPABILITIES['recentTwoDayAdsSales']['interfaces'] == [
        '035', '037', '038', '039', '040', '041', '042', '043', '048', '049', '050', '051',
        '052', '053']
    assert fixed_window.CAPABILITIES['todaySpSales']['interfaces'] == [
        '040', '041', '042', '043', '051', '052', '053', '070', '072']
    assert fixed_window.CAPABILITIES['salesYesterdayToday']['interfaces'] == ['070', '072']
    assert len({entry['tunnel_port'] for entry in fixed_window.CAPABILITIES.values()}) == 3
    try:
        fixed_window.resolve_window('everything', TODAY)
    except PlanError as exc:
        assert str(exc) == 'UNKNOWN_CAPABILITY'
    else:
        raise AssertionError('unknown capability was accepted')


def check_plan_keeps_contract_variants():
    contracts = load_contracts()
    scopes = fixed_window.plan_scopes('salesYesterdayToday', contracts, RUNTIME, MARKETS, TODAY)
    variants = contracts['072']['variants']
    # 070 has no market binding and one variant; 072 fans out into every reporting variant per day.
    assert len(scopes) == 2 * (1 + len(variants))
    for day in (date(2025, 3, 14), TODAY):
        daily = [scope for scope in scopes if scope['interface'] == '072' and scope['day'] == day]
        assert len(daily) == len(variants)
        assert len({json.dumps(scope['body'], sort_keys=True) for scope in daily}) == len(variants)
        assert {scope['body']['groupByType'] for scope in daily} == {variant['groupByType'] for variant in variants}
        assert {scope['body']['beginDate'] for scope in daily} == {day.isoformat()}
    bound = fixed_window.plan_scopes('recentTwoDayAdsSales', contracts, RUNTIME, MARKETS, TODAY)
    markets_035 = [scope for scope in bound if scope['interface'] == '035']
    assert len(markets_035) == 2 * len(MARKETS)
    assert {scope['body']['marketId'] for scope in markets_035} == {1, 2}
    assert {scope['body']['endDataDate'] for scope in markets_035} == {'2025-03-14', '2025-03-15'}


def check_windows_have_no_impossible_day():
    contracts = load_contracts()
    recent = fixed_window.plan_scopes('recentTwoDayAdsSales', contracts, RUNTIME, MARKETS, TODAY)
    assert {scope['day'] for scope in recent} == {date(2025, 3, 14), TODAY}
    today_only = fixed_window.plan_scopes('todaySpSales', contracts, RUNTIME, MARKETS, TODAY)
    assert {scope['day'] for scope in today_only} == {TODAY}
    assert {scope['interface'] for scope in today_only} == set(fixed_window.CAPABILITIES['todaySpSales']['interfaces'])


def check_receipt_truthfulness():
    start, end = date(2025, 3, 14), TODAY
    complete = fixed_window.build_receipt('salesYesterdayToday', start, end, 'inst', 18, 18, 18, [], [])
    assert complete['fullWindowVerified'] is True
    assert complete['progress'] == '1'
    assert complete['windowStart'] == '2025-03-14' and complete['windowEnd'] == '2025-03-15'
    assert complete['event'] == 'collection.complete' and complete['schemaVersion'] == 1
    missing_projection = fixed_window.build_receipt('salesYesterdayToday', start, end, 'inst', 18, 18, 17, [], [])
    assert missing_projection['fullWindowVerified'] is False
    assert missing_projection['progress'] == '0.9444'
    failed = fixed_window.build_receipt('salesYesterdayToday', start, end, 'inst', 18, 18, 18,
                                        [{'interface': '072', 'date': '2025-03-15', 'error': 'UPSTREAM_ERROR'}], [])
    assert failed['fullWindowVerified'] is False
    half = fixed_window.build_receipt('salesYesterdayToday', start, end, 'inst', 4, 4, 2, [], [])
    assert half['progress'] == '0.5'
    unplanned = fixed_window.build_receipt('salesYesterdayToday', start, end, 'inst', 0, 0, 0, [], [])
    assert unplanned['progress'] is None and unplanned['fullWindowVerified'] is False
    assert fixed_window.full_window_verified(0, 0, 0, []) is False
    assert Decimal(complete['progress']).quantize(Decimal('0.0001')) == Decimal('1.0000')
    assert 'UPSTREAM_ERROR' == fixed_window.sanitized_code(PlanError('UPSTREAM_ERROR'))
    assert fixed_window.sanitized_code(PlanError('upstream said: secret')) == 'PlanError'
    assert fixed_window.sanitized_code(KeyboardInterrupt()) == 'KeyboardInterrupt'


def check_today_warning():
    for capability in ('recentTwoDayAdsSales', 'todaySpSales', 'salesYesterdayToday'):
        start, end = fixed_window.resolve_window(capability, TODAY)
        warnings = fixed_window.provisional_warnings(start, end, TODAY)
        assert len(warnings) == 1
        assert 'provisional' in warnings[0] and 'may still change' in warnings[0]


def check_module_sources():
    for name in ('fixed_window.py', 'yfn_fixed_window.py'):
        tree = ast.parse((HERE / name).read_text(encoding='utf-8'))
        for node in tree.body:
            if isinstance(node, ast.Import):
                assert all(alias.name not in ('psycopg', 'simplejson') for alias in node.names), name
            elif isinstance(node, ast.ImportFrom):
                assert (node.module or '') not in ('psycopg', 'simplejson', 'raw_collect', 'tunnel'), name
    raw = ast.parse((HERE / 'raw_collect.py').read_text(encoding='utf-8'))
    capture = next(node for node in raw.body if isinstance(node, ast.FunctionDef) and node.name == 'capture')
    returned = [node for node in ast.walk(capture)
                if isinstance(node, ast.Return) and isinstance(node.value, ast.Name) and node.value.id == 'batch']
    assert len(returned) == 1
    example = json.loads((HERE / 'fixed_window_runtime.example.json').read_text(encoding='utf-8'))
    assert example['execution_enabled'] is not True and example['scope_confirmed'] is not True
    assert example['timezone'] == 'Asia/Shanghai'


CHECKS = (check_windows, check_plan_keeps_contract_variants, check_windows_have_no_impossible_day,
          check_receipt_truthfulness, check_today_warning, check_module_sources)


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
