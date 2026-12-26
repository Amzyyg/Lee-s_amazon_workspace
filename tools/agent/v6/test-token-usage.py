"""Offline CLI tests using only synthetic temporary JSONL files."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("token-usage.py")
MARKER = "SYNTHETIC_MESSAGE_MUST_NOT_LEAK"


def token_event(usage):
    return {
        "type": "event_msg",
        "payload": {
            "type": "token_count",
            "message": MARKER,
            "info": {"total_token_usage": usage, "last_token_usage": {"input_tokens": 999}},
        },
    }


class TokenUsageTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name).resolve()
        self.main_file = self.directory / "synthetic-main.jsonl"

    def write(self, path, *events, tail=""):
        body = "".join(json.dumps(event) + "\n" for event in events)
        path.write_text(body + tail, encoding="utf-8")

    def invoke(self, *args, exit_code=0, cwd=None):
        result = subprocess.run(
            [sys.executable, "-B", "-X", "utf8", str(SCRIPT), *map(str, args)],
            capture_output=True,
            encoding="utf-8",
            timeout=10,
            cwd=cwd,
        )
        self.assertEqual(result.returncode, exit_code)
        self.assertEqual(result.stderr, "")
        self.assertEqual(len(result.stdout.splitlines()), 1)
        self.assertNotIn(MARKER, result.stdout)
        self.assertNotIn(self.directory.name, result.stdout)
        self.assertNotIn(self.main_file.name, result.stdout)
        return json.loads(result.stdout)

    def test_latest_snapshot_and_known_totals(self):
        latest = token_event({
            "input_tokens": 100, "cached_input_tokens": 40, "output_tokens": 20,
            "reasoning_output_tokens": 7, "total_tokens": 120,
        })
        other_event = dict(latest, type="response_item")
        self.write(
            self.main_file, token_event({"input_tokens": 10}), latest, latest,
            other_event, token_event(None), tail='{"message":"' + MARKER,
        )
        child = self.directory / "child.jsonl"
        self.write(child, token_event({
            "input_tokens": 30, "cached_input_tokens": 0, "output_tokens": 5,
            "reasoning_output_tokens": None, "total_tokens": 35,
        }))
        unsupported = self.directory / "unavailable.jsonl"
        self.write(unsupported, token_event(None), token_event({"input_tokens": True}))
        before = self.main_file.read_bytes()
        result = self.invoke("--main", self.main_file, "--child", child, "--child", unsupported)
        self.assertEqual(self.main_file.read_bytes(), before)
        self.assertEqual(result["main"], {
            "status": "partial", "input_tokens": 100, "cached_input_tokens": 40,
            "uncached_input_tokens": 60, "output_tokens": 20,
            "reasoning_output_tokens": 7, "total_tokens": 120,
        })
        self.assertEqual(result["children"][0]["status"], "partial")
        self.assertIsNone(result["children"][0]["reasoning_output_tokens"])
        self.assertEqual(result["children"][1]["status"], "unavailable")
        totals = result["known_total"]
        self.assertEqual(totals["status"], "partial")
        self.assertEqual(
            {key: totals[key] for key in totals["known_sessions"]},
            {"input_tokens": 130, "cached_input_tokens": 40, "uncached_input_tokens": 90,
             "output_tokens": 25, "reasoning_output_tokens": 7, "total_tokens": 155},
        )
        self.assertEqual(totals["known_sessions"]["reasoning_output_tokens"], 1)
        self.assertEqual(totals["known_sessions"]["input_tokens"], 2)

    def test_empty_missing_and_unsupported_stay_unknown(self):
        for kind in ("empty", "missing", "unsupported"):
            with self.subTest(kind=kind):
                path = self.directory / (kind + ".jsonl")
                if kind == "empty":
                    self.write(path)
                elif kind == "unsupported":
                    self.write(path, {"type": "response_item", "message": MARKER})
                result = self.invoke("--main", path)
                self.assertEqual(result["main"]["status"], "unavailable")
                self.assertEqual(result["known_total"]["status"], "unavailable")
                self.assertIsNone(result["known_total"]["total_tokens"])

    def test_partial_snapshot_does_not_inherit_older_fields(self):
        self.write(
            self.main_file, token_event({"input_tokens": 80, "cached_input_tokens": 40}),
            token_event({"input_tokens": 100, "cached_input_tokens": None, "output_tokens": 0}),
        )
        result = self.invoke("--main", self.main_file)
        self.assertEqual(result["main"]["input_tokens"], 100)
        self.assertIsNone(result["main"]["cached_input_tokens"])
        self.assertIsNone(result["main"]["uncached_input_tokens"])
        self.assertEqual(result["known_total"]["output_tokens"], 0)

    def test_complete_zero_snapshot_is_available(self):
        self.write(self.main_file, tail=json.dumps(token_event({
            "input_tokens": 0, "cached_input_tokens": 0, "output_tokens": 0,
            "reasoning_output_tokens": 0, "total_tokens": 0,
        })))
        result = self.invoke("--main", self.main_file)
        self.assertEqual(result["main"]["status"], "available")
        self.assertEqual(result["known_total"]["status"], "available")
        self.assertEqual(result["known_total"]["total_tokens"], 0)

    def test_rejections_do_not_echo_arguments(self):
        self.write(self.main_file)
        cases = [
            (["--main", self.main_file, "--child", self.main_file], "duplicate_file"),
            (["--main", self.directory / "secrets" / "sample.jsonl"], "rejected_path"),
            (["--main", self.directory / ".hidden" / "sample.jsonl"], "rejected_path"),
            (["--main", self.directory / "sample.txt"], "expected_jsonl"),
            (["--unexpected", MARKER], "invalid_arguments"),
            (["--main", self.main_file, "--main", MARKER], "invalid_arguments"),
        ]
        for arguments, expected in cases:
            with self.subTest(error=expected):
                self.assertEqual(self.invoke(*arguments, exit_code=2)["error"], expected)

    def test_explicit_codex_sessions_path_is_allowed(self):
        relative = Path(".codex", "sessions", "2026", "12", "26", "rollout-synthetic.jsonl")
        path = self.directory / relative
        path.parent.mkdir(parents=True)
        self.write(path, token_event({"total_tokens": 15}))
        for argument in (path, relative):
            with self.subTest(absolute=argument.is_absolute()):
                result = self.invoke("--main", argument, cwd=self.directory)
                self.assertEqual(result["main"]["total_tokens"], 15)
                self.assertNotIn(path.name, json.dumps(result))
        result = self.invoke("--main", path.name, cwd=path.parent, exit_code=2)
        self.assertEqual(result["error"], "rejected_path")

    def test_codex_exception_preserves_sensitive_path_rejections(self):
        directories = (
            Path(".codex", "other"),
            Path(".codex", "archive", "sessions"),
            Path(".hidden", ".codex", "sessions"),
            Path(".codex", "sessions-old"),
            Path(".codex", "sessions", ".env"),
            Path(".codex", "sessions", "私密"),
            Path("坚果云", ".codex", "sessions"),
            Path("坚果云同步", ".codex", "sessions"),
            Path("我的坚果云", ".codex", "sessions"),
            Path("Nutstore", ".codex", "sessions"),
        )
        for index, directory in enumerate(directories):
            with self.subTest(case=index):
                result = self.invoke("--main", self.directory / directory / "sample.jsonl", exit_code=2)
                self.assertEqual(result["error"], "rejected_path")
        result = self.invoke("--main", self.directory / ".codex" / "sessions" / ".env", exit_code=2)
        self.assertEqual(result["error"], "expected_jsonl")

    def test_linked_files_are_rejected(self):
        self.write(self.main_file)
        hardlink = self.directory / "hardlink.jsonl"
        try:
            os.link(self.main_file, hardlink)
        except OSError:
            self.skipTest("hard links unavailable")
        self.assertEqual(self.invoke("--main", hardlink, exit_code=2)["error"], "linked_path")

    def test_linked_parent_is_rejected(self):
        target = self.directory / "target"
        target.mkdir()
        self.write(target / "sample.jsonl")
        alias = self.directory / "alias"
        try:
            alias.symlink_to(target, target_is_directory=True)
        except OSError:
            self.skipTest("symlinks unavailable")
        self.assertEqual(
            self.invoke("--main", alias / "sample.jsonl", exit_code=2)["error"], "linked_path"
        )
        codex = self.directory / ".codex"
        codex.mkdir()
        sessions = codex / "sessions"
        sessions.symlink_to(target, target_is_directory=True)
        self.assertEqual(
            self.invoke("--main", sessions / "sample.jsonl", exit_code=2)["error"], "linked_path"
        )


if __name__ == "__main__":
    unittest.main()
