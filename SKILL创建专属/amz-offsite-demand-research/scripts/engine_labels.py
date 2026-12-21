"""Validate complete label coverage and audit every supplied quotation."""

from pathlib import Path

from common import UserError, normalize_whitespace, read_jsonl, write_json

LOCALITIES = ("L1_explicit", "L1_context", "L2_language", "not_local", "unknown")
LOCAL = LOCALITIES[:2]
STANCES = ("positive", "negative", "mixed", "neutral")
CONSEQUENCES = ("critical", "major", "minor", "none")
BRAND_BASES = ("explicit", "inferred_video_subject")
SCENE_FIELDS = ("who", "where", "task", "concern")


def theme_keys(plan):
    themes = plan.get("themes", [])
    return list(dict.fromkeys(themes if isinstance(themes, dict) else (
        theme["key"] if isinstance(theme, dict) else theme for theme in themes)))


def _problems(label, candidate, allowed_themes):
    text = normalize_whitespace(candidate["text"])

    def quote_problem(value, required):
        if not isinstance(value, str):
            return True
        normalized = normalize_whitespace(value)
        return (required and not normalized) or (bool(value) and (not normalized or normalized not in text))

    if type(label.get("relevant")) is not bool:
        yield "relevant 必须是布尔值"
    for key, values in (("locality", LOCALITIES), ("stance", STANCES), ("consequence", CONSEQUENCES)):
        if label.get(key) not in values:
            yield f"{key} 的取值不合法"
    for key, required in (("locality_quote", label.get("locality") == "L1_explicit"),
                          ("consequence_quote", label.get("consequence") != "none")):
        if quote_problem(label.get(key), required):
            yield f"{key} 缺失或不在原文中"
    brands = label.get("brands")
    if not isinstance(brands, list):
        yield "brands 必须是列表"
    else:
        for index, brand in enumerate(brands, 1):
            if not isinstance(brand, dict):
                yield f"brands 第 {index} 项必须是对象"
                continue
            name = brand.get("name")
            if not isinstance(name, str) or not name.strip() or any(char in name for char in ";|"):
                yield f"brands 第 {index} 项的 name 不合法"
            if brand.get("basis") not in BRAND_BASES or (
                brand.get("basis") == "inferred_video_subject" and candidate["platform"] != "youtube"
            ):
                yield f"brands 第 {index} 项的 basis 不合法"
            if quote_problem(brand.get("quote"), True):
                yield f"brands 第 {index} 项的 quote 缺失或不在原文中"
    themes = label.get("themes")
    if not isinstance(themes, list):
        yield "themes 必须是列表"
    elif any(not isinstance(key, str) or ";" in key or key not in allowed_themes for key in themes):
        yield "themes 含有计划中未定义或不合法的主题编号"
    scene = label.get("scene")
    if "scene" not in label or (scene is not None and (
        not isinstance(scene, dict) or any(not isinstance(scene.get(key), str) for key in SCENE_FIELDS)
    )):
        yield "scene 必须为空值或包含四个文本字段的对象"
    if not isinstance(label.get("battery_platform"), str):
        yield "battery_platform 必须是文本"
    translation = label.get("translation_zh")
    if not isinstance(translation, str) or (label.get("relevant") is True and not translation.strip()):
        yield "translation_zh 必须是文本，相关证据必须提供译文"


def validated_labels(run_dir, candidates, plan):
    run_dir = Path(run_dir)
    candidates = {row["id"]: row for row in candidates}
    errors, labels = [], {}
    try:
        rows = read_jsonl(run_dir / "labels.jsonl")
    except UserError as exc:
        rows = []
        errors.append({"message": str(exc)})
    allowed_themes = set(theme_keys(plan))
    for index, label in enumerate(rows, 1):
        candidate_id = label.get("id") if isinstance(label, dict) else None
        if not isinstance(candidate_id, str) or candidate_id not in candidates:
            errors.append({"row": index, "message": "标签编号不存在"})
            continue
        if candidate_id in labels:
            errors.append({"row": index, "id": candidate_id, "message": "标签编号重复"})
            continue
        labels[candidate_id] = label
        errors.extend({"row": index, "id": candidate_id, "message": message}
                      for message in _problems(label, candidates[candidate_id], allowed_themes))
    errors.extend({"id": candidate_id, "message": "候选缺少标签"}
                  for candidate_id in candidates if candidate_id not in labels)
    write_json(run_dir / "label_errors.json", {"errors": errors})
    if errors:
        raise UserError(f"发现 {len(errors)} 项标签错误，请查看 label_errors.json 后修正")
    return labels
