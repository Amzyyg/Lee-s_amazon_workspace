"""Validate offline archives and enforce source availability metadata."""

from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from common import ASSETS, UserError, guard_output_path, read_json, read_jsonl, write_json, write_jsonl

FILES = {
    "reddit_posts.jsonl": "reddit",
    "reddit_comments.jsonl": "reddit",
    "youtube_comments.jsonl": "youtube",
}
PLATFORMS = ("reddit", "youtube")
STATUSES = {"ok", "unavailable", "no_key", "quota_exceeded"}
WINDOWS = ("full", "supplement")


def publication_date(value):
    if type(value) in (int, float):
        return datetime.fromtimestamp(value, timezone.utc).date().isoformat()
    stamp = datetime.fromisoformat(value.removesuffix("Z") + "+00:00" if value.endswith("Z") else value)
    if stamp.tzinfo is not None:
        stamp = stamp.astimezone(timezone.utc)
    return stamp.date().isoformat()


def _valid(value, kind):
    if kind == "text":
        return isinstance(value, str)
    if kind == "nonempty_text":
        return isinstance(value, str) and bool(value.strip())
    if kind == "nullable_id":
        return value is None or _valid(value, "nonempty_text")
    if kind == "integer":
        return type(value) is int
    if kind == "boolean":
        return type(value) is bool
    if kind == "window":
        return value in WINDOWS
    if kind == "utc_timestamp" and type(value) not in (int, float):
        return False
    if kind == "iso_timestamp" and not isinstance(value, str):
        return False
    try:
        publication_date(value)
    except (ValueError, OverflowError, OSError):
        return False
    return True


def _project(row, rules, filename, index):
    if not isinstance(row, dict):
        raise UserError(f"{filename} 第 {index} 条必须是对象")
    result = {}
    for key, rule in rules.items():
        if key not in row:
            if rule.get("required", True):
                raise UserError(f"{filename} 第 {index} 条缺少字段 {key}")
            value = rule["default"]
        else:
            value = row[key]
        if not _valid(value, rule["type"]):
            raise UserError(f"{filename} 第 {index} 条字段 {key} 的值不合法")
        result[key] = value
    return result


def project_raw(raw):
    schema = read_json(ASSETS / "offline-input-schema.json")["files"]
    return {name: [_project(row, schema[name]["fields"], name, i)
                   for i, row in enumerate(raw[name], 1)] for name in FILES}


def recorded_window(plan, report):
    if plan.get("window"):
        return plan["window"]
    days = plan.get("window_days")
    if type(days) is int and days > 0 and report.get("collected_date"):
        end = date.fromisoformat(report["collected_date"])
        return {"start": (end - timedelta(days=days - 1)).isoformat(), "end": end.isoformat()}
    return None


def read_raw(run_dir):
    raw_dir = Path(run_dir) / "raw"
    return {
        name: read_jsonl(raw_dir / name) if (raw_dir / name).exists() else []
        for name in FILES
    }


def read_collect_report(run_dir, raw):
    report = read_json(Path(run_dir) / "collect_report.json")
    platforms = report.get("platforms", {}) if isinstance(report, dict) else {}
    for platform in PLATFORMS:
        entry = platforms.get(platform) if isinstance(platforms, dict) else None
        if (
            not isinstance(entry, dict)
            or entry.get("status") not in tuple(STATUSES)
            or type(entry.get("partial")) is not bool
            or "stop_reason" not in entry
            or not (entry["stop_reason"] is None or isinstance(entry["stop_reason"], str))
            or (entry["partial"] and (entry["status"] != "ok" or not entry["stop_reason"]))
        ):
            raise UserError(f"采集报告中的 {platform} 来源状态不合法")
        if entry["status"] != "ok" and any(raw[name] for name in FILES if FILES[name] == platform):
            raise UserError(f"采集报告中的 {platform} 来源不可用，但原档仍有数据")
    return report


def ingest_offline(run_dir, input_dir):
    run_dir, input_dir = guard_output_path(run_dir), Path(input_dir)
    if not input_dir.is_dir():
        raise UserError("找不到离线输入文件夹")
    raw, present = {}, set()
    for name, platform in FILES.items():
        path = input_dir / name
        raw[name] = []
        if path.exists():
            present.add(platform)
            raw[name] = read_jsonl(path)
    raw = project_raw(raw)
    from engine_prepare import offline_gate

    report = {
        "platforms": {platform: {"status": "ok" if platform in present else "unavailable",
                                 "partial": False, "stop_reason": None} for platform in PLATFORMS},
        "gate": offline_gate(run_dir, raw) if "reddit" in present else {"before": None, "after": None},
        "collected_date": datetime.now(timezone.utc).date().isoformat(),
    }
    for name, rows in raw.items():
        write_jsonl(run_dir / "raw" / name, rows)
    write_json(run_dir / "collect_report.json", report)
    return report
