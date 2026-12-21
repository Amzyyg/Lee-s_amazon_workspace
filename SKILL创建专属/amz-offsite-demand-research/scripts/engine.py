"""Public offline ingestion, preparation, evidence, and diagnosis API."""

from datetime import datetime, timezone

from common import guard_output_path, load_thresholds, read_json, read_jsonl, write_json
from engine_facts import compute_facts
from engine_ingest import ingest_offline, read_collect_report, read_raw
from engine_labels import validated_labels
from engine_prepare import prepare, recompute_prep_stats
from engine_rows import EVIDENCE_COLUMNS, build_evidence_rows, evidence_rows
from engine_verify import verify

__all__ = ["ingest_offline", "prepare", "recompute_prep_stats", "build_evidence_rows", "compute_facts",
           "diagnose", "verify", "EVIDENCE_COLUMNS"]


def diagnose(run_dir):
    run_dir = guard_output_path(run_dir)
    plan = read_json(run_dir / "plan.json")
    report = read_collect_report(run_dir, read_raw(run_dir))
    candidates = read_jsonl(run_dir / "candidates.jsonl")
    labels = validated_labels(run_dir, candidates, plan)
    rows = evidence_rows(candidates, labels, report)
    meta = {
        "country": plan.get("country"),
        "product": plan.get("product"),
        "window": plan.get("window"),
        "primary": plan.get("primary", plan.get("primary_platform")),
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "platforms": report["platforms"],
        "prep_stats": read_json(run_dir / "prep_stats.json"),
        "gate": report.get("gate"),
    }
    facts = compute_facts(rows, meta, plan, load_thresholds())
    write_json(run_dir / "facts.json", facts)
    return facts
