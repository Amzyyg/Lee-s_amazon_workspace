"""Focused regression for SellerSprite V2 dated WEEK metric arrays (Saturday week end)."""
from datetime import date
from decimal import Decimal

import market_traffic as mt


def check(payload):
    series = payload['series']
    assert [row['date'] for row in series['abaRank']] == sorted(
        (row['date'] for row in series['abaRank']), reverse=True)
    points = mt.parse_sellersprite_rows(payload)
    ranks = {mt.sellersprite_week_start(row): row['value'] for row in series['abaRank']}
    volumes = {mt.sellersprite_week_start(row): row['value'] for row in series['abaSearchVolume']}
    starts = sorted(set(ranks) | set(volumes))
    assert len(points) == len(starts) and len(points) > 0
    assert [point['period_from'] for point in points] == starts
    assert set(ranks) != set(volumes)
    assert any(value is None for value in volumes.values())
    assert any(mt.numeric_or_none(value) == 0 for value in volumes.values())
    for point in points:
        first, last = mt.source_week(point['period_from'])
        assert first.weekday() == 6 and last.weekday() == 5
        start = point['period_from']
        assert point['aba_rank'] == mt.integer_or_none(ranks.get(start))
        assert point['search_volume'] == mt.numeric_or_none(volumes.get(start))
        if start not in ranks:
            assert point['aba_rank'] is None
        if start not in volumes:
            assert point['search_volume'] is None
        value = volumes.get(start)
        if value is None:
            assert point['search_volume'] is None
        elif mt.numeric_or_none(value) == 0:
            assert point['search_volume'] == Decimal(0)
    business_date = date(2026, 10, 28)
    kept, missing, expected = mt.select_window(points, business_date, 5)
    partial = [point for point in points if not mt.is_complete_week(point['period_from'], business_date)]
    assert partial and all(point not in kept for point in partial)
    assert [point['period_from'] for point in kept] == expected
    assert len(kept) == len(expected) == 5 and not missing
    # Errors must not disappear into a fabricated successful empty response.
    for point in ({'date': '2026-10-18', 'value': 1}, {'date': 'garbage', 'value': 1},
                  {'date': '2026-10-17T00:00:00', 'value': 1}, {'date': None, 'value': 1}, None):
        try:
            mt.parse_sellersprite_rows({'series': {'abaRank': [point], 'abaSearchVolume': []}})
        except mt.PlanError as exc:
            assert str(exc) == mt.ERROR_UNEXPECTED
        else:
            raise AssertionError('invalid V2 point date must fail, not disappear')
    assert mt.parse_sellersprite_rows({'series': {'abaRank': [], 'abaSearchVolume': []}}) == []
    assert mt.select_window([], business_date, 5) == ([], [], [])
    return kept
