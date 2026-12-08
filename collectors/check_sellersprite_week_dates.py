"""Focused regression for the observed SellerSprite millisecond date / Saturday ABA label shape."""
from datetime import date
from decimal import Decimal

import market_traffic as mt


def check(payload):
    rows = payload['data']
    points = mt.parse_sellersprite_rows(payload)
    assert len(points) == len(rows) and len(points) > 0
    by_end = {date.fromisoformat(str(row['label'])[:4] + '-' + str(row['label'])[4:6] + '-' +
                                str(row['label'])[6:8]): row for row in rows}
    kept, missing, expected = mt.select_window(points, date(2026, 10, 28), 5)
    assert len(kept) == len(expected) == 5 and not missing
    newest = sorted(by_end)[-5:]
    assert [mt.source_week(point['period_from'])[1] for point in kept] == newest
    for point in kept:
        first, last = mt.source_week(point['period_from'])
        assert first.weekday() == 6 and last.weekday() == 5
        row = by_end[last]
        assert point['search_volume'] == mt.numeric_or_none(row['searches'])
        assert point['aba_rank'] == mt.integer_or_none(row['rank'])
    # Errors must not disappear into a fabricated successful empty response.
    for row in ({'date': 1792166400000, 'label': '20261018'}, {'date': 'garbage'},
                {'date': '2026-10-17', 'label': 'invalid'}, None):
        try:
            mt.parse_sellersprite_rows({'data': [row]})
        except mt.PlanError as exc:
            assert str(exc) == mt.ERROR_UNEXPECTED
        else:
            raise AssertionError('invalid source date must fail, not disappear')
    assert mt.parse_sellersprite_rows({'data': []}) == []
    sample = mt.parse_sellersprite_rows({'data': [
        {'date': 1792166400000, 'label': '20261017', 'searches': 0, 'rank': 0},
        {'date': 1791561600000, 'label': '20261010', 'searches': None, 'rank': None}]})
    assert sample[0]['search_volume'] == Decimal(0) and sample[1]['search_volume'] is None
    return kept
