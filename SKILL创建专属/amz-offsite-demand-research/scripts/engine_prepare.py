"""Deterministic cleanup, filtering, and thread-balanced candidate selection."""

import re
from collections import defaultdict, deque
from pathlib import Path

from common import (UserError, guard_output_path, load_thresholds, normalize_whitespace, read_json,
                    reddit_comment_url, reddit_post_url, stable_id, write_json, write_jsonl,
                    youtube_comment_url)
from engine_ingest import PLATFORMS, publication_date, read_raw

POSTS = "reddit_posts.jsonl"
COMMENTS = "reddit_comments.jsonl"
YOUTUBE = "youtube_comments.jsonl"
# Exact short praise, not praise followed by potentially useful observations.
PRAISE = re.compile(
    r"(?:great(?: video| review| job)?|awesome|nice(?: video)?|love it|thanks(?: for sharing)?|"
    r"tolles video|sehr gut|vielen dank|danke|super vidéo|merci(?: beaucoup)?|"
    r"très bien|bel video|ottimo(?: video)?|grazie(?: mille)?|buen video|"
    r"gran video|muchas gracias|gracias|geweldige video|mooie video|bedankt|dank je)", re.I)
GIVEAWAY = re.compile(
    r"^(?:count me in|pick me|enter(?:ing)? (?:the )?giveaway|giveaway(?: entry)?|"
    r"ich mache mit|gewinnspiel(?: teilnahme)?|je participe|concours|"
    r"partecipo|united? al concorso|participo|sorteo|ik doe mee|winactie)\b", re.I)


def contains_term(text, term):
    term = normalize_whitespace(term).casefold()
    if not term:
        return False
    pattern = re.escape(term)
    if len(term) <= 3:
        pattern = rf"(?<!\w){pattern}(?!\w)"
    return bool(re.search(pattern, normalize_whitespace(text).casefold()))


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, (list, tuple, dict)):
        for item in value.values() if isinstance(value, dict) else value:
            yield from _strings(item)


def _keyword_filter(plan):
    synonyms = list(_strings(plan.get("synonyms", [])))
    buckets = plan.get("form_patterns", plan.get("form_bucket_patterns", plan.get("form_buckets", [])))
    if isinstance(buckets, list):
        buckets = [bucket.get("patterns", []) if isinstance(bucket, dict) else bucket for bucket in buckets]
    try:
        patterns = [re.compile(r"(?<!\w)" + pattern + r"(?!\w)" if pattern.isalnum() and len(pattern) <= 3
                               else pattern, re.I) for pattern in _strings(buckets) if pattern.strip()]
    except re.error as exc:
        raise UserError("计划中的产品形态匹配式不合法") from exc
    return lambda text: any(contains_term(text, term) for term in synonyms) or any(
        pattern.search(normalize_whitespace(text)) for pattern in patterns)


def _noise(text):
    text = normalize_whitespace(text).strip()
    words = re.sub(r"[^\w\s]", "", text).strip()
    return sum(char.isalnum() for char in text) < 8 or bool(PRAISE.fullmatch(words) or GIVEAWAY.search(words))


def _unique(raw):
    seen = {platform: set() for platform in PLATFORMS}
    result = {}
    for name in (POSTS, COMMENTS, YOUTUBE):
        platform = "youtube" if name == YOUTUBE else "reddit"
        key = "comment_id" if platform == "youtube" else "id"
        result[name] = []
        rows = raw[name] if platform == "youtube" else sorted(raw[name], key=lambda row: row["window"] != "full")
        for row in rows:
            if row[key] not in seen[platform]:
                seen[platform].add(row[key])
                result[name].append(row)
    return result


def _post_text(post):
    return "\n".join(text for text in (post["title"], post["selftext"]) if text.strip())


def _unpack(raw):
    posts = {row["id"]: row for row in raw[POSTS]}
    comments = {row["id"]: row for row in raw[COMMENTS]}
    yt = {row["comment_id"]: row for row in raw[YOUTUBE]}

    def candidate(platform, window, thread, title, source, parent, text, url, stamp):
        return dict(platform=platform, window=window, thread_id=thread, thread_title=title,
                    community_or_channel=source, parent_excerpt=normalize_whitespace(parent)[:240],
                    text=text, url=url, created_date=publication_date(stamp))

    for source_id, row in posts.items():
        yield source_id, False, candidate(
            "reddit", row["window"], source_id, row["title"], row["subreddit"], "", _post_text(row),
            reddit_post_url(row["subreddit"], source_id), row["created_utc"])
    for source_id, row in comments.items():
        thread = row["post_id"].removeprefix("t3_")
        post = posts.get(thread, row)
        parent_id = row["parent_id"] or ""
        parent = comments.get(parent_id.removeprefix("t1_"), {}) if not parent_id.startswith("t3_") else {}
        yield source_id, False, candidate(
            "reddit", post["window"], thread, post.get("title", ""), row["subreddit"],
            parent.get("body", _post_text(post) if thread in posts else ""), row["body"],
            reddit_comment_url(row["subreddit"], thread, source_id), row["created_utc"])
    for source_id, row in yt.items():
        parent = yt.get(row["parent_id"], {})
        yield source_id, row["is_video_author"], candidate(
            "youtube", "full", row["video_id"], row["video_title"], row["channel_title"],
            parent.get("text", ""), row["text"], youtube_comment_url(row["video_id"], source_id),
            row["published_at"])


def _limit(candidates, limit):
    groups = defaultdict(deque)
    for key, candidate in candidates:
        group = (candidate["platform"], candidate["window"], candidate["thread_id"])
        groups[group].append((key, candidate))
    strata = defaultdict(deque)
    for (platform, window, _), group in sorted(groups.items()):
        strata[platform, window].append(group)
    active = deque(strata.values())
    selected = []
    while active and len(selected) < limit:
        stratum = active.popleft()
        group = stratum.popleft()
        selected.append(group.popleft())
        if group:
            stratum.append(group)
        if stratum:
            active.append(stratum)
    return sorted(selected, key=lambda item: item[0])


def _prepare(raw, plan, limit):
    if type(limit) is not int or limit < 1:
        raise UserError("候选上限必须是正整数")
    unique = _unique(raw)
    stats = {"raw": sum(map(len, raw.values())), "deduped": sum(map(len, unique.values())),
             "noise_removed": 0, "author_replies": 0}
    matches = _keyword_filter(plan)
    candidates, replies = [], []
    for source_id, is_author, row in _unpack(unique):
        key = (row["platform"], row["created_date"], row["thread_id"], source_id)
        if is_author:
            replies.append((key, row))
        elif _noise(row["text"]):
            stats["noise_removed"] += 1
        elif matches(row["text"]) or matches(row["thread_title"]) or matches(row["parent_excerpt"]):
            candidates.append((key, row))
    candidates.sort(key=lambda item: item[0])
    dropped = max(0, len(candidates) - limit)
    if dropped:
        candidates = _limit(candidates, limit)
    serial = dict.fromkeys(PLATFORMS, 0)
    output = []
    for _, row in candidates:
        platform = row["platform"]
        serial[platform] += 1
        output.append(dict(id=stable_id(platform, serial[platform]), **row))
    replies = [row for _, row in sorted(replies, key=lambda item: item[0])]
    stats.update(author_replies=len(replies), candidates=len(output), truncated=bool(dropped), dropped=dropped)
    return output, replies, stats


def offline_gate(run_dir, raw):
    from engine_gate import reddit_gate

    limits = load_thresholds()
    plan_path = Path(run_dir) / "plan.json"
    plan = read_json(plan_path) if plan_path.exists() else {}
    return {
        "before": reddit_gate(plan, raw, limits),
        "after": reddit_gate(plan, raw, limits, include_supplement=True)
        if any(post["window"] == "supplement" for post in raw[POSTS]) else None,
    }


def prepare(run_dir, max_candidates=None):
    run_dir = guard_output_path(run_dir)
    default_limit = load_thresholds()["max_candidates"]
    limit = default_limit if max_candidates is None else max_candidates
    candidates, replies, stats = _prepare(read_raw(run_dir), read_json(run_dir / "plan.json"), limit)
    if limit != default_limit:
        stats["max_candidates"] = limit
    write_jsonl(run_dir / "candidates.jsonl", candidates)
    write_jsonl(run_dir / "author_replies.jsonl", replies)
    write_json(run_dir / "prep_stats.json", stats)
    return stats


def recompute_prep_stats(run_dir):
    run_dir = Path(run_dir)
    default_limit = load_thresholds()["max_candidates"]
    previous = run_dir / "prep_stats.json"
    limit = read_json(previous).get("max_candidates", default_limit) if previous.exists() else default_limit
    _, _, stats = _prepare(read_raw(run_dir), read_json(run_dir / "plan.json"), limit)
    if limit != default_limit:
        stats["max_candidates"] = limit
    return stats
