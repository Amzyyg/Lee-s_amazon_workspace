"""Shared file and source helpers for the offline and live workflows."""

import json
import os
import sys
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlencode


SKILL_ROOT = Path(__file__).resolve().parents[1]
ASSETS = SKILL_ROOT / "assets"
KEY_NAME = "YOUTUBE_API_KEY"
KEY_ROOT = None
PROGRESS_PREFIX = "[进度] "


class UserError(Exception):
    """An actionable one-line message for the CLI."""

    def __init__(self, message_zh):
        super().__init__(" ".join(str(message_zh).split()))


def read_json(path):
    path = Path(path)
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        raise UserError(f"无法读取 {path.name}，请检查文件是否存在且为有效的 JSON") from exc


def read_jsonl(path):
    path = Path(path)
    rows = []
    line_number = 0
    try:
        with path.open(encoding="utf-8-sig") as handle:
            for line_number, line in enumerate(handle, 1):
                if line.strip():
                    rows.append(json.loads(line))
    except (OSError, ValueError) as exc:
        raise UserError(f"无法读取 {path.name}（第 {line_number or 1} 行），请检查 JSONL 格式") from exc
    return rows


def write_json(path, value):
    path = guard_output_path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    reject_key(text)
    path.write_text(text, encoding="utf-8")


def write_jsonl(path, rows):
    path = guard_output_path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = [json.dumps(row, ensure_ascii=False, allow_nan=False) for row in rows]
    for line in lines:
        reject_key(line)
    with path.open("w", encoding="utf-8") as handle:
        handle.writelines(line + "\n" for line in lines)


def append_jsonl(path, rows, *, api_key=None):
    if not rows:
        return
    path = guard_output_path(path)
    lines = [json.dumps(row, ensure_ascii=False, allow_nan=False) + "\n" for row in rows]
    for line in lines:
        reject_key(line)
        if api_key and (api_key in line or json.dumps(api_key, ensure_ascii=False)[1:-1] in line):
            raise UserError("采集数据包含 YouTube 密钥，已拒绝写入")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.writelines(lines)


def normalize_whitespace(value):
    return " ".join(unicodedata.normalize("NFC", value).split())


def stable_id(platform, number):
    return f"{{prefix}}-{number:05d}".format(prefix={"reddit": "R", "youtube": "Y"}[platform])


def load_thresholds():
    return read_json(ASSETS / "thresholds.json")


def guard_output_path(path):
    resolved = Path(path).resolve()
    if resolved == SKILL_ROOT or SKILL_ROOT in resolved.parents:
        raise UserError("输出路径不能位于技能文件夹内，请选择其他位置")
    return resolved


def set_key_root(root):
    global KEY_ROOT
    KEY_ROOT = Path(root)


def clear_key_root():
    global KEY_ROOT
    KEY_ROOT = None


def _env_key(root):
    path = Path(root) / ".env"
    if not path.is_file():
        return None
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        name, separator, value = line.partition("=")
        if separator and name.strip() == KEY_NAME and value.strip():
            return value.strip().strip("\"'")
    return None


def key_source(root=None):
    if os.environ.get(KEY_NAME):
        return "env"
    root = KEY_ROOT if root is None else Path(root)
    return "file" if root is not None and _env_key(root) else None


def read_youtube_key(root=None):
    key = os.environ.get(KEY_NAME)
    if key:
        return key
    root = KEY_ROOT if root is None else Path(root)
    return _env_key(root) if root is not None else None


def progress(message_zh):
    print(PROGRESS_PREFIX + " ".join(str(message_zh).split()), file=sys.stderr, flush=True)


def reject_key(text):
    key = read_youtube_key()
    if key and (key in text or json.dumps(key, ensure_ascii=False)[1:-1] in text):
        raise UserError("数据包含 YouTube 密钥，请清理输入文件后重试")


def reddit_post_url(subreddit, post_id):
    return f"https://www.reddit.com/r/{quote(subreddit, safe='')}/comments/{quote(post_id, safe='')}/"  # check-ignore[link] 生成证据原帖链接


def reddit_comment_url(subreddit, post_id, comment_id):
    return f"{reddit_post_url(subreddit, post_id)}_/{quote(comment_id, safe='')}/"


def youtube_comment_url(video_id, comment_id):
    return "https://www.youtube.com/watch?" + urlencode({"v": video_id, "lc": comment_id})  # check-ignore[link] 生成证据原帖链接
