"""Assert-based checks of the FBA transit projector rules. No database, network or credentials.

Run with the collectors directory as the working directory, for example
`python check_fba_transit.py`. The checks exercise the pure rules only: the projector's database path is
not simulated here.
"""
from datetime import date

from fba_transit_project import (DELIVERY_FIELDS, SHIPMENT_FIELDS, PlanError, build_transit_row,
                                 classify_mode, classify_region, country_code, head_record,
                                 latest_per_identity, source_day, source_moment, status_code, unique_codes)

ROAD = 'linehaul \u5361\u822a'
RAIL = 'linehaul \u94c1\u8def'
SEA = 'linehaul \u6d77\u8fd0'


def shipment(**values):
    row = {'source_account': 'account', 'shipment_id': 'ship-1', 'shipment_name': 'name',
           'status': 'RECEIVING', 'country': 'GB', 'received_date': date(2024, 5, 10),
           'delivery_codes': ['code-1'], 'batch_id': 7, 'scope_base': '{"warehouseIds":[1]}',
           'page_no': 1, 'entity_key': '["1"]'}
    row.update(values)
    return row


def delivery(**values):
    row = {'source_account': 'account', 'delivery_code': 'code-1', 'shipped_date': date(2024, 5, 1),
           'transport_name': ROAD, 'from_warehouse_type': 'domestic', 'warehouse_type': 'fba',
           'batch_id': 8, 'scope_base': '{"warehouseIds":[1]}', 'page_no': 1, 'entity_key': '["2"]'}
    row.update(values)
    return row


def expect_error(code, call):
    try:
        call()
    except PlanError as exc:
        assert str(exc) == code, (str(exc), code)
        return
    raise AssertionError('expected ' + code)


def check_source_dates():
    assert source_day('2024-05-10') == date(2024, 5, 10)
    assert source_day('2024-05-10T00:00:00') == date(2024, 5, 10)
    assert source_day('2024-05-10 23:59:59') == date(2024, 5, 10)
    assert source_day('10/05/2024') is None
    assert source_day('2024-02-30') is None
    assert source_day('') is None and source_day(None) is None and source_day(20240510) is None
    assert source_moment('2024-05-10T08:30:00') is not None
    assert source_moment('2024-05-10') is None
    assert source_moment('yesterday') is None and source_moment(None) is None


def check_modes():
    for transport, mode in ((ROAD, 'truck'), (RAIL, 'rail'), (SEA, 'sea')):
        row = build_transit_row(shipment(), {'code-1': delivery(transport_name=transport)})
        assert row['mode'] == mode, row
        assert row['exclusion_reason'] is None, row
        assert row['transit_days'] == 9, row
        assert row['transport_name'] == transport, row
        assert row['shipped_date'] == date(2024, 5, 1), row
        assert row['received_date'] == date(2024, 5, 10), row
        assert row['delivery_batch_id'] == 8, row
    assert classify_mode(ROAD) == ('truck', None)


def check_mode_reasons():
    row = build_transit_row(shipment(), {'code-1': delivery(transport_name='express linehaul')})
    assert row['exclusion_reason'] == 'unknownMode', row
    assert row['mode'] is None and row['transit_days'] is None, row
    row = build_transit_row(shipment(), {'code-1': delivery(transport_name=ROAD + ' ' + SEA)})
    assert row['exclusion_reason'] == 'ambiguousMode', row
    assert row['mode'] is None and row['transit_days'] is None, row
    assert classify_mode(None) == (None, 'unknownMode')
    assert classify_mode('') == (None, 'unknownMode')
    assert classify_mode(ROAD + RAIL + SEA) == (None, 'ambiguousMode')


def check_regions():
    assert classify_region('GB') == 'UK' and classify_region(' gb ') == 'UK'
    assert classify_region('UK') == 'UK'
    assert classify_region('DE') == 'EU' and classify_region('va') == 'EU'
    assert classify_region('US') is None and classify_region(None) is None and classify_region('') is None
    assert country_code(' gb ') == 'GB'
    assert build_transit_row(shipment(country='DE'), {'code-1': delivery()})['region'] == 'EU'
    # A country outside the UK/Europe lists is outside the regional scope, never Europe.
    assert build_transit_row(shipment(country='US'), {'code-1': delivery()})['region'] is None
    assert build_transit_row(shipment(country=None), {'code-1': delivery()})['country'] is None


def check_linkage():
    # Only the exact code of the same account supplies the start date; another delivery is not a match.
    row = build_transit_row(shipment(delivery_codes=['code-1']), {'code-2': delivery()})
    assert row['exclusion_reason'] == 'missingDelivery', row
    assert row['transit_days'] is None and row['mode'] is None, row
    # Duplicate source codes are one unique code, so the one delivery stays usable.
    row = build_transit_row(shipment(delivery_codes=unique_codes(['code-1', 'code-1'])),
                            {'code-1': delivery()})
    assert row['delivery_codes'] == ['code-1'], row
    assert row['exclusion_reason'] is None and row['transit_days'] == 9, row
    # An empty list is a missing association, not an excluded-by-date observation.
    row = build_transit_row(shipment(delivery_codes=[]), {'code-1': delivery()})
    assert row['exclusion_reason'] == 'missingDelivery', row
    # Two different codes cannot supply one start date or one mode.
    row = build_transit_row(shipment(delivery_codes=['code-1', 'code-2']),
                            {'code-1': delivery(), 'code-2': delivery(entity_key='["3"]', batch_id=9)})
    assert row['exclusion_reason'] == 'multipleDeliveries', row
    assert row['transit_days'] is None and row['mode'] is None, row
    assert row['transport_name'] is None and row['shipped_date'] is None, row
    assert row['delivery_batch_id'] is None, row


def check_dates():
    row = build_transit_row(shipment(received_date=None), {'code-1': delivery()})
    assert row['exclusion_reason'] == 'missingReceivedDate', row
    assert row['transit_days'] is None and row['received_date'] is None, row
    row = build_transit_row(shipment(), {'code-1': delivery(shipped_date=None)})
    assert row['exclusion_reason'] == 'missingShippedDate', row
    assert row['transit_days'] is None and row['shipped_date'] is None, row
    row = build_transit_row(shipment(received_date=date(2024, 5, 1)),
                            {'code-1': delivery(shipped_date=date(2024, 5, 2))})
    assert row['exclusion_reason'] == 'negativeDuration', row
    assert row['transit_days'] is None, row
    # A same-day receipt is a real duration of zero, not an exclusion and not a missing value.
    row = build_transit_row(shipment(received_date=date(2024, 5, 1)),
                            {'code-1': delivery(shipped_date=date(2024, 5, 1))})
    assert row['transit_days'] == 0 and row['exclusion_reason'] is None, row


def check_status():
    for status in ('CANCELLED', 'DELETED', 'ERROR', 'cancelled'):
        row = build_transit_row(shipment(status=status), {'code-1': delivery()})
        assert row['exclusion_reason'] == 'cancelled', row
        assert row['transit_days'] is None, row
    assert status_code(' receiving ') == 'RECEIVING'
    # The source receipt milestone alone is enough for a valid receipt date.
    assert build_transit_row(shipment(status='RECEIVING'), {'code-1': delivery()})['exclusion_reason'] is None


def check_identity():
    old = shipment(batch_id=5, received_date=date(2024, 5, 9))
    new = shipment(batch_id=9)
    chosen = latest_per_identity([old, new], 'shipment_id', SHIPMENT_FIELDS, 'SHIPMENT')
    assert len(chosen) == 1 and chosen['ship-1']['batch_id'] == 9, chosen
    # An older version that disagrees is superseded, not an error.
    chosen = latest_per_identity([shipment(batch_id=5, received_date=None), new], 'shipment_id',
                                 SHIPMENT_FIELDS, 'SHIPMENT')
    assert chosen['ship-1']['received_date'] == date(2024, 5, 10), chosen
    # Two heads of one newest batch that agree stay one observation: a shipment is counted once.
    chosen = latest_per_identity([new, shipment(batch_id=9, entity_key='["9"]',
                                                scope_base='{"warehouseIds":[2]}')],
                                 'shipment_id', SHIPMENT_FIELDS, 'SHIPMENT')
    assert len(chosen) == 1, chosen
    assert len([build_transit_row(row, {'code-1': delivery()}) for row in chosen.values()]) == 1
    # Two heads of one newest batch that disagree cannot be represented by any exclusion reason.
    expect_error('FBA_TRANSIT_SHIPMENT_IDENTITY_CONFLICT', lambda: latest_per_identity(
        [new, shipment(batch_id=9, received_date=date(2024, 6, 1), entity_key='["9"]')],
        'shipment_id', SHIPMENT_FIELDS, 'SHIPMENT'))
    expect_error('FBA_TRANSIT_DELIVERY_IDENTITY_CONFLICT', lambda: latest_per_identity(
        [delivery(), delivery(transport_name=SEA, entity_key='["9"]')],
        'delivery_code', DELIVERY_FIELDS, 'DELIVERY'))
    expect_error('FBA_TRANSIT_SHIPMENT_IDENTITY_MISSING', lambda: latest_per_identity(
        [shipment(shipment_id=None)], 'shipment_id', SHIPMENT_FIELDS, 'SHIPMENT'))
    # Two accounts never share an association; each account builds its own map.
    other = latest_per_identity([delivery(source_account='other')], 'delivery_code', DELIVERY_FIELDS,
                                'DELIVERY')
    row = build_transit_row(shipment(), other)
    assert row['exclusion_reason'] == 'missingDelivery', row


def check_head_identity():
    # The collector keys an entity head by [marketId, id]: real api_151 head [26, 7653] carries record id
    # 7653, and api_142 records carry no marketId, so their stored head key starts with a JSON null.
    record = {'marketId': 26, 'id': 7653, 'shipmentId': 'ship-1'}
    head = {'raw_path': ['data', 'rows', '0'], 'entity_key': '[26, 7653]'}
    payload = {'data': {'rows': [record]}}
    assert head_record(payload, head) is record
    delivery_record = {'id': 10085, 'code': 'code-1'}
    delivery_head = {'raw_path': ['data', 'rows', '0'], 'entity_key': '[null, 10085]'}
    assert head_record({'data': {'rows': [delivery_record]}}, delivery_head) is delivery_record
    # A bare [id] key is not this collector's identity and must be rejected instead of being accepted.
    expect_error('FBA_TRANSIT_HEAD_IDENTITY_MISMATCH',
                 lambda: head_record(payload, {**head, 'entity_key': '[7653]'}))


def check_codes():
    assert unique_codes(None) == []
    assert unique_codes(['b', 'a', 'b']) == ['b', 'a']
    expect_error('FBA_TRANSIT_DELIVERY_CODES_NOT_ARRAY', lambda: unique_codes('code-1'))
    expect_error('FBA_TRANSIT_DELIVERY_CODE_NOT_TEXT', lambda: unique_codes(['code-1', 2]))


def main():
    check_source_dates()
    check_modes()
    check_mode_reasons()
    check_regions()
    check_linkage()
    check_dates()
    check_status()
    check_identity()
    check_head_identity()
    check_codes()
    print('fba transit checks passed')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
