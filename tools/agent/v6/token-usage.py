"""Summarize explicitly supplied Codex token snapshots without exposing log data."""

import argparse
import json
import os
from pathlib import Path
import re
import stat


FIELDS = (
    "input_tokens",
    "cached_input_tokens",
    "uncached_input_tokens",
    "output_tokens",
    "reasoning_output_tokens",
    "total_tokens",
)
SENSITIVE = re.compile(
    r"(?:^|[._ -])(?:secrets?|credentials?|private|passwords?|"
    r"proc|sys|dev|keychains?)(?:$|[._ -])",
    re.IGNORECASE,
)
WINDOWS_DEVICE = re.compile(r"(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])", re.I)


class RejectedInput(Exception):
    """The exception text is a fixed machine-readable code."""


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise RejectedInput("invalid_arguments")


def explicit_path(argument):
    if not argument or any(ord(char) < 32 for char in argument):
        raise RejectedInput("rejected_path")
    if argument.replace(chr(92), "/").startswith("//"):
        raise RejectedInput("rejected_path")
    supplied = Path(argument)
    if ".." in supplied.parts or (supplied.anchor and not supplied.is_absolute()):
        raise RejectedInput("rejected_path")
    path = Path.cwd() / supplied
    if path.suffix.lower() != ".jsonl":
        raise RejectedInput("expected_jsonl")
    parts = path.parts
    first_supplied_part = len(parts) - len(supplied.parts)
    for index, part in enumerate(parts[1:], start=1):
        if part.startswith(".") and not (
            index >= first_supplied_part
            and tuple(map(os.path.normcase, parts[index:index + 2])) == (".codex", "sessions")
        ):
            raise RejectedInput("rejected_path")
        if ":" in part or SENSITIVE.search(part) or any(
            name in part.casefold() for name in ("坚果云", "nutstore", "私密")
        ):
            raise RejectedInput("rejected_path")
        if os.name == "nt" and (
            part.endswith((" ", "."))
            or WINDOWS_DEVICE.fullmatch(part.split(".")[0].rstrip())
        ):
            raise RejectedInput("rejected_path")
    if os.name == "nt":
        from ctypes import windll

        # A fixed drive or RAM disk keeps mapped network drives out of scope.
        if windll.kernel32.GetDriveTypeW(str(path.anchor)) not in (3, 6):
            raise RejectedInput("rejected_path")
    return path


def file_identity(info):
    return info.st_dev, info.st_ino


def check_file(path):
    # Walk ancestors from the root to avoid traversing unchecked links.
    for entry in (*reversed(path.parents), path):
        info = entry.lstat()
        if stat.S_ISLNK(info.st_mode) or (
            getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
        ):
            raise RejectedInput("linked_path")
    if not stat.S_ISREG(info.st_mode):
        raise RejectedInput("expected_regular_file")
    if info.st_nlink > 1:
        raise RejectedInput("linked_path")
    return info


def validate_paths(arguments):
    seen_paths = set()
    seen_files = set()
    entries = []
    for argument in arguments:
        path = explicit_path(argument)
        key = os.path.normcase(str(path))
        if key in seen_paths:
            raise RejectedInput("duplicate_file")
        seen_paths.add(key)
        try:
            info = check_file(path)
        except (OSError, ValueError):
            entries.append((path, None))
            continue
        identity = file_identity(info)
        if info.st_ino and identity in seen_files:
            raise RejectedInput("duplicate_file")
        seen_files.add(identity)
        entries.append((path, identity))
    return entries


def load_snapshot(event):
    if not isinstance(event, dict) or event.get("type") != "event_msg":
        return False, None
    payload = event.get("payload")
    if not isinstance(payload, dict) or payload.get("type") != "token_count":
        return False, None
    info = payload.get("info")
    usage = info.get("total_token_usage") if isinstance(info, dict) else None
    if not isinstance(usage, dict):
        return True, None

    tokens = dict.fromkeys(FIELDS)
    for field in FIELDS:
        if field == "uncached_input_tokens":
            continue
        value = usage.get(field)
        if type(value) is int and 0 <= value < 2**64:
            tokens[field] = value

    input_tokens = tokens["input_tokens"]
    cached = tokens["cached_input_tokens"]
    output = tokens["output_tokens"]
    reasoning = tokens["reasoning_output_tokens"]
    if input_tokens is not None and cached is not None:
        if cached <= input_tokens:
            tokens["uncached_input_tokens"] = input_tokens - cached
        else:
            tokens["cached_input_tokens"] = None
    if output is not None and reasoning is not None and reasoning > output:
        tokens["reasoning_output_tokens"] = None
    return True, tokens if any(value is not None for value in tokens.values()) else None


def unavailable(reason):
    return {"status": "unavailable", "reason": reason, **dict.fromkeys(FIELDS)}


def summarize(path, identity):
    if identity is None:
        return unavailable("file_unreadable")
    latest = None
    saw_token_event = False
    invalid_line = False
    missing_after_latest = False
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    flags |= getattr(os, "O_BINARY", 0)
    try:
        if file_identity(check_file(path)) != identity:
            return unavailable("file_changed")
        with os.fdopen(os.open(path, flags), "rb") as stream:
            opened = os.fstat(stream.fileno())
            if file_identity(opened) != identity or not stat.S_ISREG(opened.st_mode):
                return unavailable("file_changed")
            if opened.st_nlink > 1 or file_identity(check_file(path)) != identity:
                return unavailable("file_changed")
            for line in stream:
                if not line.strip():
                    continue
                try:
                    event = json.loads(line.decode("utf-8-sig"))
                except (ValueError, RecursionError):
                    invalid_line = True
                    continue
                is_token_event, snapshot = load_snapshot(event)
                saw_token_event |= is_token_event
                if snapshot is not None:
                    latest = snapshot
                    missing_after_latest = False
                elif is_token_event:
                    missing_after_latest = True
    except (OSError, ValueError):
        return unavailable("file_unreadable")

    if latest is None:
        reason = "unsupported_token_usage" if saw_token_event or invalid_line else "no_token_count"
        return unavailable(reason)
    partial = invalid_line or missing_after_latest or None in latest.values()
    return {"status": "partial" if partial else "available", **latest}


def known_total(sessions):
    totals = {}
    counts = {}
    for field in FIELDS:
        values = [session[field] for session in sessions if session[field] is not None]
        totals[field] = sum(values) if values else None
        counts[field] = len(values)
    status = "unavailable"
    if any(counts.values()):
        status = "available" if all(s["status"] == "available" for s in sessions) else "partial"
    return {"status": status, **totals, "known_sessions": counts}


def main():
    parser = Parser(add_help=False, allow_abbrev=False)
    parser.add_argument("--main", required=True, action="append")
    parser.add_argument("--child", action="append", default=[])
    try:
        args = parser.parse_args()
        if len(args.main) != 1:
            raise RejectedInput("invalid_arguments")
        entries = validate_paths(args.main + args.child)
        sessions = [summarize(path, identity) for path, identity in entries]
    except RejectedInput as error:
        print(json.dumps({"status": "rejected", "error": str(error)}))
        return 2
    except (OSError, ValueError):
        print(json.dumps({"status": "rejected", "error": "rejected_path"}))
        return 2
    result = {"main": sessions[0], "children": sessions[1:], "known_total": known_total(sessions)}
    print(json.dumps(result, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
