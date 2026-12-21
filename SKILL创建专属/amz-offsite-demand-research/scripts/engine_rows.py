"""Project relevant evidence onto the stable CSV contract."""

from collections import defaultdict
from pathlib import Path

from common import read_json, read_jsonl
from engine_ingest import publication_date, read_collect_report, read_raw
from engine_labels import SCENE_FIELDS, validated_labels

EVIDENCE_COLUMNS = (
    "evidence_id", "platform", "window", "thread_id", "thread_url", "published_date", "collected_date",
    "original_text", "translation_zh", "locality", "locality_quote", "brands_named", "themes", "stance",
    "consequence", "consequence_quote", "battery_platform", "scene_tier", "scene_who", "scene_where",
    "scene_task", "scene_concern", "supports_facts",
)


def evidence_rows(candidates, labels, report):
    date = report.get("collected_date") or report.get("collected_at")
    collected_date = publication_date(date) if date else ""
    result = []
    for candidate in candidates:
        label = labels[candidate["id"]]
        if not label["relevant"]:
            continue
        scene = label["scene"]
        brands = dict.fromkeys(f'{brand["name"].strip()}|{brand["basis"]}' for brand in label["brands"])
        result.append(dict(
            evidence_id=candidate["id"], platform=candidate["platform"], window=candidate["window"],
            thread_id=candidate["thread_id"], thread_url=candidate["url"], published_date=candidate["created_date"],
            collected_date=collected_date, original_text=candidate["text"], translation_zh=label["translation_zh"],
            locality=label["locality"], locality_quote=label["locality_quote"], brands_named="; ".join(brands),
            themes=";".join(dict.fromkeys(label["themes"])), stance=label["stance"], consequence=label["consequence"],
            consequence_quote=label["consequence_quote"], battery_platform=label["battery_platform"].strip(),
            scene_tier=label["locality"] if scene is not None else "",
            **{f"scene_{key}": scene[key] if scene is not None else "" for key in SCENE_FIELDS}, supports_facts="",
        ))
    return result


def _attach_facts(rows, facts):
    index = defaultdict(list)
    for group in ("themes", "brands", "battery_platforms", "scenes", "local_terms"):
        for fact in facts[group]:
            for evidence_id in fact["evidence_ids"]:
                index[evidence_id].append(fact["id"])
    for row in rows:
        row["supports_facts"] = ";".join(index[row["evidence_id"]])
    return rows


def build_evidence_rows(run_dir):
    run_dir = Path(run_dir)
    candidates = read_jsonl(run_dir / "candidates.jsonl")
    plan = read_json(run_dir / "plan.json")
    report = read_collect_report(run_dir, read_raw(run_dir))
    rows = evidence_rows(candidates, validated_labels(run_dir, candidates, plan), report)
    facts_file = run_dir / "facts.json"
    return _attach_facts(rows, read_json(facts_file)) if facts_file.exists() else rows
