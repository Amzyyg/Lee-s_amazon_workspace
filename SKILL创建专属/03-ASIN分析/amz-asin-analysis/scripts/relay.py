"""Validate physical balances once, then evaluate compatible whole schedules."""
from __future__ import annotations

from collections import defaultdict
from decimal import Decimal as D
from itertools import product

from data import BUCKETS, iso, upper

OVERLAP = (('fba_inbound', 'fc_transfer'), ('domestic_po', 'domestic_purchase'))


def evaluate_relay(raw, inventory, domestic, region, end, available, velocity):
    plans, by_cap, by_lot = [], defaultdict(list), defaultdict(list)
    def quantity(rows, quantity_field):
        vals = [r.get(quantity_field) for r in rows]
        return sum(vals, D(0)) if vals and all(v is not None for v in vals) else None

    for original in raw:
        row = dict(original)
        bucket, location = row['source_bucket'], row.get('warehouse_id')
        home = row['region']
        source = domestic if bucket.startswith('domestic_') else inventory
        rows = [r for r in source if (r.get('warehouse_id') == location if location else upper(r.get('region')) == home)]
        cap = quantity(rows, BUCKETS[bucket])
        loc = ('warehouse', location) if location else ('region', home)
        if row['confirmed']:
            if not bucket.startswith('domestic_') and location and rows:
                regions = {upper(r.get('region')) for r in rows}
                if regions != {home}:
                    raise ValueError('FBA relay warehouse belongs to a different or unresolved region')
            by_cap[bucket, loc].append(row)
            if row.get('lot_id'):
                by_lot[row['lot_id']].append((row, loc))
        row.update(source_quantity=cap, eligible=(row['confirmed'] and cap is not None and home == region and iso(row['available_date']) >= end))
        plans.append(row)

    for entries in by_cap.values():
        cap = entries[0]['source_quantity']
        if cap is not None and sum(x['quantity'] for x in entries) > cap:
            raise ValueError('Relay allocations exceed their source-bucket balance')
    # Warehouse-less FBA amounts and claims at specific warehouses draw from one pool.
    for (bucket, (kind, home)), entries in by_cap.items():
        if kind != 'region':
            continue
        cap = entries[0]['source_quantity']
        allocated = sum(r['quantity'] for r in plans if r['confirmed'] and r['region'] == home and r['source_bucket'] == bucket)
        if cap is not None and allocated > cap:
            raise ValueError('Relay pooled and warehouse allocations exceed one regional balance')

    allocations, repeated = [], set()
    for lot, members in by_lot.items():
        first = members[0][0]
        if len(members) > 1:
            signatures = {(r['source_bucket'], loc, r['region']) for r,loc in members}
            if len(signatures) != 1 or len({r['available_date'] for r,_ in members}) != len(members) or not all(r['split_delivery'] for r,_ in members):
                raise ValueError(f'Duplicate physical lot {lot}: only same-bucket, separately dated split deliveries are allowed')
        rows = [r for r,_ in members]
        repeated.update(r['plan_id'] for r in rows)
        allocations.append(allocation(rows))
    allocations.extend(allocation([r]) for r in plans if r['confirmed'] and r['plan_id'] not in repeated)
    partitions = {bucket:[a for a in allocations if a['bucket']==bucket] for bucket in BUCKETS}
    pairs = [dict(plan_ids=[a['ids'],b['ids']], buckets=[left,right]) for left,right in OVERLAP
             for a in partitions[left] for b in partitions[right] if not (a['verified'] and b['verified'])]
    pairs.sort(key=lambda p:p['plan_ids'])
    eligible = {bucket:[a for a in bucket_allocations if all(r['eligible'] for r in a['rows'])]
                for bucket,bucket_allocations in partitions.items()}
    fixed = eligible['domestic_available']
    horizon = 49 if fixed else 64
    reached = False
    selected = []
    gap = coverage = None
    if available is not None and velocity is not None:
        if velocity == 0:
            reached = available > 0
        else:
            # In each group, every scenario is covered by one of three maximal sets:
            # all left, all right, or verified allocations from both buckets.
            groups = [(eligible[left],eligible[right],[a for a in eligible[left]+eligible[right] if a['verified']])
                      for left,right in OVERLAP]
            candidates = []
            for left,right in product(*groups):
                full = fixed + left + right
                span, next_arrives, used = timeline(available,velocity,end,full)
                candidates.append((span, used, next_arrives))
            coverage, selected, _ = min(candidates, key=lambda x:(-x[0],len(x[1]),x[1]))
            reached = coverage >= horizon
            # If no compatible schedule reaches the horizon, flag a gap backed by
            # a dated next arrival on the best timeline. Ignore incompatible rows.
            best = [x for x in candidates if x[0]==coverage and x[1]==selected]
            if any(x[2] for x in best):
                gap = coverage
    return (dict(horizon=horizon,domestic_range=[49,50],production_range=[64,70],plans=plans,
                 continuous=reached,continuous_days=coverage,first_gap_days=gap,
                 arrival_unknown=not any(a for b in eligible.values() for a in b)),
            dict(overlap_status='cross_bucket_overlap_unverified' if pairs else 'verified_or_single_bucket',
                 unverified_pairs=pairs,selected_plan_ids=selected,horizon_reached=reached))


def allocation(rows):
    return dict(bucket=rows[0]['source_bucket'], rows=rows, ids=sorted(r['plan_id'] for r in rows),
                verified=bool(rows[0].get('lot_id')) and all(r['disjoint_confirmed'] for r in rows))


def timeline(available, velocity, end, allocations):
    scheduled = sorted(((iso(r['available_date'])-end).days,a['ids'][0],r['quantity'])
                       for a in allocations for r in a['rows'])
    stock, cursor, reached_lots = available, 0, set()
    for day, lot, quantity in scheduled:
        span = cursor + stock/velocity
        if span < day:
            break
        stock += quantity - velocity*(day-cursor)
        cursor = day
        reached_lots.add(lot)
    else:
        return cursor + stock/velocity, False, sorted(pid for a in allocations for pid in a['ids'])
    used = sorted(pid for a in allocations if a['ids'][0] in reached_lots for pid in a['ids'])
    return span, True, used
