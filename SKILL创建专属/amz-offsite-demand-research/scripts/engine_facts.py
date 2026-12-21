"""Compute all evidence-derived facts from the CSV projection alone."""

from collections import defaultdict
from datetime import date
from fractions import Fraction
from urllib.parse import urlsplit

from common import UserError
from engine_ingest import PLATFORMS, WINDOWS, recorded_window
from engine_labels import BRAND_BASES, CONSEQUENCES, LOCAL, LOCALITIES, SCENE_FIELDS, STANCES, theme_keys
from engine_prepare import _strings, contains_term


def _ids(rows):
    return sorted({row["evidence_id"] for row in rows})


def _threads(rows):
    return {(row["platform"], row["thread_id"]) for row in rows}


def _local(rows):
    return [row for row in rows if row["locality"] in LOCAL]


def _parts(rows):
    result = defaultdict(list)
    for row in rows:
        result[row["platform"], row["window"], row["locality"]].append(row)
    return result


def _counts(rows, available):
    groups = _parts(rows)
    result = {}
    for platform in available:
        result[platform] = {}
        for window in WINDOWS:
            tiers = result[platform][window] = {}
            for locality in LOCALITIES:
                group = groups[platform, window, locality]
                tiers[locality] = {
                    "threads": len(_threads(group)),
                    "comments": sum(platform == "youtube" or "/_/" in urlsplit(row["thread_url"]).path for row in group),  # check-ignore[path] 网址路径片段，不是本机路径
                    "evidence_ids": _ids(group),
                }
    return result


def _trend(full_local, themed, window, limits):
    if isinstance(window, dict):
        start = window.get("start") or window.get("start_date") or window.get("since")
        end = window.get("end") or window.get("end_date") or window.get("until")
    elif isinstance(window, (list, tuple)) and len(window) == 2:
        start, end = window
    else:
        return "not_assessed"
    try:
        start, end = date.fromisoformat(start), date.fromisoformat(end)
    except (TypeError, ValueError):
        return "not_assessed"
    days = (end - start).days + 1
    if days < limits["trend_min_window_days"]:
        return "not_assessed"
    denominator, numerator = (set(), set()), (set(), set())
    for row in full_local:
        offset = (date.fromisoformat(row["published_date"]) - start).days
        if 0 <= offset < days:
            half = int(offset >= days // 2)
            denominator[half].add(row["thread_id"])
            if row["evidence_id"] in themed:
                numerator[half].add(row["thread_id"])
    if min(map(len, denominator)) < limits["trend_min_threads_per_half"]:
        return "not_assessed"
    early, late = (Fraction(len(n), len(d)) for n, d in zip(numerator, denominator))
    return "up" if late > early else "down" if late < early else "flat"


def _themes(rows, available, plan, window, limits):
    full_local = {platform: _local(row for row in rows if row["platform"] == platform and row["window"] == "full")
                  for platform in available}
    result = []
    for number, key in enumerate(theme_keys(plan), 1):
        matches = [row for row in rows if key in row["themes"].split(";")]
        # Denominator evidence also supports the n/N ratio and the trend gate.
        ids = sorted(set(_ids(matches)).union(*(_ids(group) for group in full_local.values())))
        fact = {"id": f"F-T{number:02d}", "key": key, "platforms": {}, "evidence_ids": ids}
        grouped = _parts(matches)
        for platform in available:
            site = fact["platforms"][platform] = {}
            for sampling_window in WINDOWS:
                groups = {tier: grouped[platform, sampling_window, tier] for tier in LOCALITIES}
                local_rows = groups[LOCAL[0]] + groups[LOCAL[1]]
                site[sampling_window] = {
                    **{tier: len(_threads(groups[tier])) for tier in LOCALITIES},
                    "local": len(_threads(local_rows)),
                    "consequences": {tier: {level: len(_threads(row for row in group if row["consequence"] == level))
                                            for level in CONSEQUENCES} for tier, group in groups.items()},
                    "evidence_ids": _ids(row for group in groups.values() for row in group),
                }
            site["full"]["n"] = site["full"]["local"]
            site["full"]["N"] = len(_threads(full_local[platform]))
            site["trend"] = _trend(full_local[platform], set(site["full"]["evidence_ids"]), window, limits)
            representatives = sorted((row for row in matches if row["platform"] == platform), key=lambda row: (
                WINDOWS.index(row["window"]), LOCALITIES.index(row["locality"]),
                CONSEQUENCES.index(row["consequence"]), row["evidence_id"]))
            site["representative_evidence_ids"] = list(dict.fromkeys(
                row["evidence_id"] for row in representatives))[:3]
        result.append(fact)
    return result


def _breakdown(rows, aggregate):
    result = {}
    for (platform, window, locality), group in sorted(_parts(rows).items()):
        result.setdefault(platform, {}).setdefault(window, {})[locality] = {
            **aggregate(group), "evidence_ids": _ids(group),
        }
    return result


def _brands(rows):
    groups = defaultdict(lambda: defaultdict(list))
    for row in rows:
        for entry in row["brands_named"].split(";"):
            if entry.strip():
                name, basis = entry.strip().rsplit("|", 1)
                groups[name][basis].append(row)

    def aggregate(group):
        thread_stances = defaultdict(set)
        for row in group:
            thread_stances[row["thread_id"]].add(row["stance"])
        distribution = dict.fromkeys(STANCES, 0)
        for stances in thread_stances.values():
            polarized = stances - {"neutral"}
            stance = ("mixed" if len(polarized) > 1 else next(iter(polarized), "neutral"))
            distribution[stance] += 1
        return {"threads": len(thread_stances), "stances": distribution}

    return [{"id": f"F-B{index:02d}", "name": name,
             **{basis: _breakdown(groups[name][basis], aggregate) for basis in BRAND_BASES},
             "evidence_ids": _ids(row for group in groups[name].values() for row in group)}
            for index, name in enumerate(sorted(groups, key=lambda name: (name.casefold(), name)), 1)]


def _battery_platforms(rows, plan):
    pack = plan.get("category_pack")
    if not pack or (isinstance(pack, dict) and pack.get("enabled") is False):
        return []
    groups = defaultdict(list)
    for row in rows:
        if row["battery_platform"]:
            groups[row["battery_platform"]].append(row)
    return [{"id": f"F-P{index:02d}", "name": name,
             "platforms": _breakdown(group, lambda items: {"threads": len(_threads(items))}),
             "evidence_ids": _ids(group)} for index, (name, group) in enumerate(sorted(groups.items()), 1)]


def _scenes(rows):
    return [{"id": f"F-S{index:03d}", "locality": row["scene_tier"],
             "platform": row["platform"], "window": row["window"],
             **{key: row[f"scene_{key}"] for key in SCENE_FIELDS},
             "listing_ready": row["scene_tier"] == "L1_explicit", "evidence_ids": [row["evidence_id"]]}
            for index, row in enumerate((row for row in rows if row["scene_tier"]), 1)]


def _local_terms(rows, plan, available):
    result, seen = [], set()
    for term in _strings(plan.get("synonyms", [])):
        term = " ".join(term.split())
        if not term or term.casefold() in seen:
            continue
        seen.add(term.casefold())
        matches = [row for row in rows if contains_term(row["original_text"], term)]
        groups = _parts(matches)
        result.append({"id": f"F-K{len(result) + 1:02d}", "term": term, "evidence_ids": _ids(matches),
                       "platforms": {platform: {window: {tier: {"hits": len(groups[platform, window, tier]),
                                                                  "evidence_ids": _ids(groups[platform, window, tier])}
                                                          for tier in LOCALITIES} for window in WINDOWS}
                                     for platform in available}})
    return result


def compute_facts(rows, meta, plan, thresholds):
    """Use recorded metadata and relevant CSV rows; never inspect the filesystem or clock."""
    rows = sorted(rows, key=lambda row: row["evidence_id"])
    platforms = meta["platforms"]
    available = [platform for platform in PLATFORMS if platforms[platform]["status"] == "ok"]
    if any(row["platform"] not in available for row in rows):
        raise UserError("不可用来源不能包含相关证据")
    window = meta.get("window") or recorded_window(plan, {"collected_date": rows[0]["collected_date"] if rows else None})
    if window is None and type(plan.get("window_days")) is int:
        meta = dict(meta, window_days=plan["window_days"])
    elif window is not None:
        meta = dict(meta, window=window)
    local = _local(rows)
    total = len(_threads(local))
    enough = total >= thresholds["min_local_threads_for_full_report"]
    local_sources = {row["platform"] for row in local}
    return {
        "meta": meta,
        "counts": _counts(rows, available),
        "themes": _themes(rows, available, plan, window, thresholds),
        "brands": _brands(rows),
        "battery_platforms": _battery_platforms(rows, plan),
        "scenes": _scenes(rows),
        "local_terms": _local_terms(rows, plan, available),
        "gates": {
            "single_sided": {platform: platform not in local_sources for platform in PLATFORMS},
            "local_threads_total": total,
            "sample_level": "ok" if enough else "insufficient",
            "mode": "full" if enough else "quote_list",
            "evidence_ids": _ids(local),
        },
    }
