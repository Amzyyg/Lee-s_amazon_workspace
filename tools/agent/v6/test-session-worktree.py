"""只使用临时目录和模拟命令。"""
import importlib.util
import json
import multiprocessing
import os
from pathlib import Path
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("session", Path(__file__).with_name("session-worktree.py"))
sw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sw)

BASE, NEXT, TREE, COMMIT = (c * 40 for c in "abcd")
FILE = "代码/示例 文件.py"


def compete(directory, name, path):
    with patch.object(sw.subprocess, "run", side_effect=AssertionError("禁止外部命令")):
        folder = Path(directory)
        db = folder / "test.json"
        with sw.locked(folder, timeout=10):
            records = json.loads(db.read_text()) if db.exists() else {}
            time.sleep(.04)
            records[name] = dict(paths=[], phase="active")
            try:
                sw.reserve(records, name, [path], [folder])
            except sw.Stop:
                return
            sw.save(db, records)


class Runner:
    def __init__(self, root):
        self.root = root
        self.store = root / ".git"
        self.store.mkdir()
        self.head = {root: BASE}
        self.refs = {root: "main"}
        self.rows = {root: ""}
        self.tree = TREE
        self.index = BASE
        self.files = [FILE]
        self.tracked = []
        self.ignored = {}
        self.revision = "new"
        self.upstream = ["其他.py"]
        self.parent = BASE
        self.merges = 0
        self.commits = 0
        self.die = None
        self.config = False
        self.conflict = False

    def __call__(self, root, cmd, *args, codes=(0,), index=None):
        if cmd == "rev-parse":
            return {"--show-toplevel": str(root), "--git-common-dir": str(self.store),
                    "--absolute-git-dir": str(self.store), "HEAD^{commit}": self.head[root],
                    COMMIT + "^{tree}": self.tree}[args[-1]]
        if cmd == "symbolic-ref":
            return "refs/heads/" + self.refs[root]
        if cmd == "ls-files" and "--" in args:
            prefix = "" if args[-1] == "--" else args[-1]
            return "".join(p + "\0" for p in self.tracked if p.startswith(prefix))
        if cmd == "check-ignore":
            assert args[:-1] == ("--quiet", "--") and codes == (0, 1)
            return int(args[-1] not in self.ignored.get(root, set()))
        if cmd in ("ls-files", "check-ref-format"):
            return ""
        if cmd == "config":
            return 0 if self.config else 1
        if cmd == "show-ref":
            return int(args[-1][11:] not in self.refs.values())
        if cmd == "status":
            return self.rows[root]
        if cmd == "worktree":
            work = Path(args[-2])
            work.mkdir()
            (work / ".git").touch()
            self.refs[work] = args[-3]
            self.head[work] = args[-1]
            self.rows[work] = ""
            if self.die == "start":
                raise OSError()
            return ""
        if cmd == "merge-base":
            old, new = args[-2:]
            return int(old != new and old != BASE)
        if cmd == "diff-tree":
            names = self.files if args[-2] == self.tree else self.upstream
            return "".join(":100644 100644 old " + self.revision + " M\0" + f + "\0" for f in names)
        if cmd == "read-tree":
            assert index is not None
            return ""
        if cmd == "add":
            assert args == ("--", FILE)
            if index is None:
                self.index = self.tree
                self.rows[root] = "M  " + FILE + "\0"
            return ""
        if cmd == "write-tree":
            return self.index if index is None else self.tree
        if cmd == "commit-tree":
            self.commits += 1
            self.parent = args[2]
            return COMMIT
        if cmd == "rev-list":
            return COMMIT + " " + self.parent
        if cmd == "merge":
            assert "--ff-only" in args and "--no-overwrite-ignore" in args
            if self.conflict:
                raise sw.Stop("冲突")
            if self.die == "before":
                raise OSError()
            self.head[root] = args[-1]
            self.merges += int(root == self.root)
            if self.die == "after":
                raise OSError()
            return ""
        if cmd == "update-ref":
            assert self.head[root] == args[2]
            self.head[root] = args[1]
            self.rows[root] = ""
            if self.die == "ref":
                raise OSError()
            return ""
        raise AssertionError((cmd, args))


class GitEnvironmentTests(unittest.TestCase):
    def test_only_check_ignore_omits_literal_pathspec(self):
        work = Path(__file__).parent
        name = "tmp/build[1].log"
        completed = SimpleNamespace(returncode=0, stdout=b"")
        with patch.object(sw.subprocess, "run", return_value=completed) as run:
            sw.git(work, "check-ignore", "--quiet", "--", name, codes=(0, 1))
            checked = run.call_args
            sw.git(work, "ls-files", "-z", "--", name)
            listed = run.call_args
        self.assertEqual(checked.args[0][-4:], ["check-ignore", "--quiet", "--", name])
        self.assertNotIn("GIT_LITERAL_PATHSPECS", checked.kwargs["env"])
        self.assertEqual(listed.kwargs["env"]["GIT_LITERAL_PATHSPECS"], "1")


class Tests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve() / "项目 一"
        self.root.mkdir()
        self.work, self.name = sw.binding(self.root, "r1")
        self.git = Runner(self.root)
        for obj, attr, mock in ((sw, "git", self.git),
                                (sw.subprocess, "run", self.fail)):
            p = patch.object(obj, attr, mock)
            p.start()
            self.addCleanup(p.stop)

    def call(self, action, *, brief=False, **opts):
        flags = ["--brief"] if brief else []
        a = sw.parser().parse_args([action, "--local-ok", "--root", str(self.root),
                                    "--work", str(self.work), "--main", "main",
                                    "--owner", "s1", "--id", "r1", *flags])
        if action == "start":
            a.path = [FILE]
        if action == "prepare":
            a.risk = "routine"
        if action == "finish":
            a.merge_ok = a.policy_ok = True
        vars(a).update(opts)
        result = sw.execute(a)
        return sw.output_json(a, result) if brief else result

    def ready(self):
        self.call("start")
        self.git.rows[self.work] = " M " + FILE + "\0"
        return self.call("prepare")["accept"]

    def test_brief_dispatch_and_acceptance(self):
        started = json.loads(self.call("start", brief=True))
        extended = json.loads(self.call("extend", brief=True, path=["补充.py"]))
        self.assertEqual(started["paths"], [FILE])
        self.assertCountEqual(extended["paths"], [FILE, "补充.py"])
        self.git.rows[self.work] = " M " + FILE + "\0"
        prepared = json.loads(self.call("prepare", brief=True))
        checked = self.call("check")
        for field in ("base", "index", "accept", "review"):
            self.assertEqual(prepared[field], checked[field])
        self.assertEqual(prepared["files"], [FILE])
        self.assertNotIn("paths", prepared)
        handed = json.loads(self.call("handoff", brief=True, to="s2", release_ok=True))
        self.assertEqual(handed["owner"], "s2")
        self.assertNotEqual(handed["accept"], prepared["accept"])
        for result in (started, extended, prepared, handed):
            for field in ("id", "work", "branch", "slot", "held", "npm_cache"):
                self.assertEqual(result[field], checked[field])
            self.assertTrue(result["owner"] and result["phase"])
        db = self.git.store / "session-worktree-v6" / "state.json"
        before = db.read_bytes()
        legacy = self.call("check", owner="s2")
        brief = self.call("check", brief=True, owner="s2")
        args = sw.parser().parse_args(["check", "--root", str(self.root)])
        legacy_json = sw.output_json(args, legacy)
        self.assertEqual(legacy_json, json.dumps(legacy, ensure_ascii=False, indent=2))
        self.assertLess(len(brief), len(legacy_json))
        self.assertEqual(len(brief.splitlines()), 1)
        self.assertIn("nonce", legacy)
        self.assertNotIn("nonce", json.loads(brief))
        self.assertEqual(json.loads(brief)["paths"], handed["paths"])
        self.assertEqual(db.read_bytes(), before)
        with self.assertRaises(sw.Stop):
            self.call("finish", brief=True, owner="s2", accept=prepared["accept"])
        finished = json.loads(self.call("finish", brief=True, owner="s2", accept=handed["accept"]))
        self.assertEqual((finished["phase"], finished["commit"]), ("done", COMMIT))

    def test_process_contention(self):
        ctx = multiprocessing.get_context("spawn")
        procs = [ctx.Process(target=compete, args=(self.root, str(i), path))
                 for i, path in enumerate(["A/b", "a/B", "A", "k", "g"])]
        for p in procs:
            p.start()
        for p in procs:
            p.join(20)
            self.assertEqual(p.exitcode, 0)
        data = json.loads((self.root / "test.json").read_text())
        self.assertEqual(len(data), 3)
        self.assertTrue({"3", "4"} <= set(data))

    def test_paths(self):
        self.call("start")
        for bad in ("../x", "x/./y", "", "/x", "C:x", "\\\\x\\y", "A~1", "x ", "Aux.txt",
                    "私密/x", "Private/x", ".env.dev", ".git/config", "tmp/x", "a:b", "a/*",
                    "坚果云同步/x", "a\\..\\x", "代码", FILE.upper()):
            with self.subTest(bad=bad), self.assertRaises(sw.Stop):
                self.call("extend", path=["ok", bad])
        self.assertEqual(self.call("check")["paths"], [FILE])
        (self.work / "x").touch()
        os.link(self.work / "x", self.work / "y")
        with self.assertRaises(sw.Stop):
            self.call("extend", path=["y"])

    def test_shared_and_reentry(self):
        self.git.die = "start"
        with self.assertRaises(OSError):
            self.call("start")
        self.git.die = None
        self.assertEqual(self.call("start"), self.call("start"))
        self.assertEqual(self.call("status", root=str(self.work)), self.call("status"))
        with self.assertRaises(sw.Stop):
            self.call("start", id="r2", owner="s2", path=[FILE.upper()])
        self.call("start", id="r2", owner="s2", path=["另一个"])
        with self.assertRaises(sw.Stop):
            self.call("extend", path=["另一个"])
        self.assertEqual(len(self.call("status")["tasks"]), 2)

    def test_binding_and_owner(self):
        with self.assertRaises(sw.Stop):
            self.call("start", local_ok=False)
        self.call("start")
        for opts in (dict(work=str(self.root)), dict(owner="s2"), dict(main="dev"), dict(path=["x"])):
            with self.assertRaises(sw.Stop):
                self.call("check", **opts)
        self.git.refs[self.work] = "dev"
        with self.assertRaises(sw.Stop):
            self.call("check")
        self.git.refs[self.work] = self.name
        self.git.head[self.work] = NEXT
        with self.assertRaises(sw.Stop):
            self.call("prepare")

    def test_handoff_cancel(self):
        old = self.ready()
        with self.assertRaises(sw.Stop):
            self.call("cancel")
        self.call("handoff", to="s2", release_ok=True)
        for owner in ("s1", "s2"):
            with self.assertRaises(sw.Stop):
                self.call("finish", owner=owner, accept=old)
        self.call("cancel", owner="s2", release_ok=True)
        self.call("start", id="r2", owner="s2")
        self.assertTrue(self.work.exists())

    def test_scope_and_index(self):
        self.call("start")
        for row in ("?? outside", "?? tmp/x", "M  " + FILE, "UU " + FILE):
            self.git.rows[self.work] = row + "\0"
            with self.assertRaises(sw.Stop):
                self.call("prepare")
        self.git.rows[self.work] = " M " + FILE + "\0"
        self.git.files.append("extra")
        with self.assertRaises(sw.Stop):
            self.call("prepare")
        self.git.files.pop()
        old = self.call("prepare")["accept"]
        self.call("extend", path=["新文件"])
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=old)

    def test_policy(self):
        token = self.ready()
        for opts in [dict(merge_ok=False), dict(policy_ok=False), dict(accept="bad")]:
            with self.assertRaises(sw.Stop):
                self.call("finish", **dict({"accept": token}, **opts))
        self.git.config = True
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=token)
        self.git.config = False
        hooks = self.git.store / "hooks"
        hooks.mkdir()
        (hooks / "commit-msg").touch()
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=token)
        self.assertEqual(self.git.commits, 0)

    def test_dirty_and_changed_tree(self):
        token = self.ready()
        self.git.rows[self.root] = "?? user\0"
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=token)
        self.git.rows[self.root] = ""
        self.git.tree = "e" * 40
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=token)
        self.assertEqual(self.git.merges, 0)

    def test_main_advanced(self):
        old = self.ready()
        self.git.head[self.root] = NEXT
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=old)
        new = self.call("prepare")["accept"]
        self.assertEqual(self.git.head[self.work], NEXT)
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=old)
        self.assertEqual(self.call("finish", accept=new)["phase"], "done")
        self.assertEqual(self.git.parent, NEXT)

    def test_conflict(self):
        self.ready()
        self.git.head[self.root] = NEXT
        self.git.upstream = [FILE]
        with self.assertRaises(sw.Stop):
            self.call("prepare")
        self.git.upstream = ["x"]
        self.git.conflict = True
        with self.assertRaises(sw.Stop):
            self.call("prepare")
        self.assertEqual(self.git.head[self.work], BASE)
        self.assertEqual(self.git.merges, 0)
        self.git.conflict = False
        self.assertEqual(self.call("prepare")["base"], NEXT)

    def resume(self, point):
        token = self.ready()
        self.git.die = point
        with self.assertRaises(OSError):
            self.call("finish", accept=token)
        self.assertEqual(self.call("status")["tasks"]["r1"]["phase"], "landing")
        self.git.die = None
        for _ in range(2):
            self.assertEqual(self.call("finish", accept=token)["phase"], "done")
        self.assertEqual((self.git.merges, self.git.commits), (1, 1))

    def test_before_merge(self):
        self.resume("before")

    def test_after_merge(self):
        self.resume("after")

    def test_after_update_ref(self):
        self.resume("ref")

    def test_previous_landing(self):
        self.call("start", id="r2", path=["x"])
        token = self.ready()
        folder = self.git.store / "session-worktree-v6"
        state = self.call("status")
        state["tasks"]["r2"]["phase"] = "landing"
        sw.save(folder / "state.json", state)
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=token)
        self.assertEqual(self.git.commits, 0)


    def start_audit(self, writer="Astra", reviewer="Sonnet"):
        self.call("start")
        self.git.rows[self.work] = " M " + FILE + "\0"
        token = self.call("prepare", risk="high", writer=[writer])["accept"]
        self.call("review", event="begin", reviewer=reviewer, accept=token)
        return token

    def test_module_expands_only_tracked_suffix(self):
        (self.root / "代码").mkdir()
        self.git.tracked = [FILE, "代码/子页/x.py", "代码/a.css", "其他.py"]
        opened = self.call("start", path=[], module=["代码"], suffix=[".py"])
        self.assertEqual(opened["paths"], self.git.tracked[:2])
        with self.assertRaises(sw.Stop):
            self.call("start", id="r2", path=["代码/子页/x.py"])
        self.assertEqual(self.call("start", id="r2", path=["代码/a.css"])["slot"], 2)

    def test_bad_module_not_reserved(self):
        (self.root / "代码").mkdir()
        self.git.tracked = ["代码/.env.test"]
        for name in ("代码", "./代码", "tmp", ".git", "../", "private", "x", "."):
            with self.subTest(name=name), self.assertRaises(sw.Stop):
                self.call("start", path=[], module=[name])
        self.assertEqual(self.call("status")["tasks"], {})

    def test_slots_no_early_reuse(self):
        old = self.ready()
        self.call("finish", accept=old)
        self.call("start", id="r2", path=["b"])
        with self.assertRaisesRegex(sw.Stop, "已结需求：r1"):
            self.call("start", id="r3", path=["c"])
        with self.assertRaises(sw.Stop):
            self.call("release")
        self.call("release", release_ok=True)
        self.call("release", release_ok=True)
        third = self.call("start", id="r3", path=["c"])
        self.assertEqual(third["slot"], 1)
        self.assertNotEqual(third["work"], str(self.work))
        self.assertTrue(self.work.exists())

    def test_release_pending_cleanup_and_reuse(self):
        self.assertEqual(self.call("status")["slot_summary"]["free"], 2)
        accepted = self.ready()
        self.call("finish", accept=accepted)
        self.call("start", id="r2", owner="s2", path=["b"])
        db = self.git.store / "session-worktree-v6" / "state.json"
        original = db.read_bytes()
        self.assertEqual(self.call("status")["slot_summary"],
                         dict(free=0, held_terminal=["r1"], pending_cleanup=[]))
        held = json.loads(self.call("status", brief=True, id=None))
        self.assertTrue(held["tasks"]["r1"]["held"])
        self.assertEqual(held["tasks"]["r1"]["paths"], 1)
        self.assertEqual(db.read_bytes(), original)

        (self.work / "tmp/cache").mkdir(parents=True)
        (self.work / "tmp/cache/data").write_bytes(b"data")
        (self.work / "tmp/build[1].log").touch()
        names = ["tmp/build[1].log", "tmp/cache"]
        self.git.ignored[self.work] = set(names)
        parsed = sw.parser().parse_args(["release", "--root", str(self.root),
                                        "--pending-cleanup", "tmp\\cache",
                                        "--pending-cleanup", names[0]])
        for opts in (dict(release_ok=False), dict(owner="s2"), dict(main="dev"),
                     dict(work=str(sw.binding(self.root, "r2")[0]))):
            kwargs = dict(release_ok=True, pending_cleanup=parsed.pending_cleanup)
            kwargs.update(opts)
            with self.subTest(opts=opts), self.assertRaises(sw.Stop):
                self.call("release", **kwargs)
        self.assertEqual(db.read_bytes(), original)

        released = self.call("release", release_ok=True, pending_cleanup=parsed.pending_cleanup)
        self.assertFalse(released["held"])
        self.assertEqual(released["pending_cleanup"], names)
        self.assertEqual(released["pending_cleanup_reason"], "本地缓存或临时产物待清理")
        self.assertEqual(self.call("status")["slot_summary"],
                         dict(free=1, held_terminal=[], pending_cleanup=["r1"]))
        stored = json.loads(db.read_text(encoding="utf-8"))
        self.assertNotIn("slot_summary", stored)
        self.assertEqual(stored["tasks"]["r1"]["pending_cleanup"], names)
        before = db.read_bytes()
        summary = json.loads(self.call("status", brief=True, id=None))
        self.assertEqual(set(summary), {"root", "slots", "slot_summary", "tasks"})
        self.assertEqual(set(summary["tasks"]), {"r2"})
        self.assertEqual(summary["slot_summary"]["history"], {"done": 1, "cancelled": 0})
        self.assertEqual(summary["slot_summary"]["pending_cleanup"], 1)
        detail = json.loads(self.call("status", brief=True))["tasks"]
        self.assertEqual(set(detail), {"r1"})
        self.assertEqual(detail["r1"]["phase"], "done")
        self.assertEqual(detail["r1"]["pending_cleanup"], names)
        self.assertEqual(db.read_bytes(), before)

        third = self.call("start", id="r3", owner="s2", path=["c"])
        self.assertEqual(third["slot"], 1)
        self.assertNotEqual(third["work"], str(self.work))
        self.assertEqual(third["npm_cache"], stored["tasks"]["r1"]["npm_cache"])
        after_reuse = db.read_bytes()
        self.assertEqual(self.call("release", release_ok=True, pending_cleanup=names), released)
        self.assertEqual(self.call("release", release_ok=True), released)
        with self.assertRaises(sw.Stop):
            self.call("release", release_ok=True, pending_cleanup=names[:1])
        self.assertEqual(db.read_bytes(), after_reuse)
        self.assertEqual((self.work / "tmp/cache/data").read_bytes(), b"data")
        self.assertTrue((self.work / names[0]).is_file())

    def test_release_pending_cleanup_rejects_unsafe_paths(self):
        accepted = self.ready()
        self.call("finish", accept=accepted)
        (self.work / "tmp/cache").mkdir(parents=True)
        for name in ("ok", "unignored", "tracked", "cache/data"):
            (self.work / "tmp" / name).touch()
        os.link(self.work / "tmp/ok", self.work / "tmp/link")
        (self.work / "tmp/regular").touch()
        (self.work / "tmp/nested").mkdir()
        (self.work / "tmp/nested/.git").touch()
        self.git.tracked = ["tmp/tracked", "TMP/CACHE/Data"]
        bad_paths = ("", "../outside", "/tmp/ok", "C:outside", "tmp/../ok", "tmp/private/x",
                     "tmp/.env.local", "tmp/.git/config", "tmp/secret/x", "tmp/not-found",
                     "tmp/unignored", "tmp/tracked", "tmp/cache", "tmp/link", "tmp/nested",
                     "tmp/regular/file")
        self.git.ignored[self.work] = (set(bad_paths) - {"tmp/unignored"}) | {"tmp/regular"}
        for name in bad_paths:
            with self.subTest(name=name), self.assertRaises((sw.Stop, OSError)):
                self.call("release", release_ok=True, pending_cleanup=["tmp/regular", name])

        reparse = self.work / "tmp/reparse"
        reparse.mkdir()
        (reparse / "file").touch()
        self.git.ignored[self.work].update({"tmp/reparse", "tmp/reparse/file"})
        lstat = Path.lstat

        def reparse_lstat(path, *args, **kwargs):
            info = lstat(path, *args, **kwargs)
            if path == reparse:
                return SimpleNamespace(st_mode=info.st_mode, st_file_attributes=0x400)
            return info

        with patch.object(Path, "lstat", reparse_lstat):
            for name in ("tmp/reparse", "tmp/reparse/file"):
                with self.subTest(name=name), self.assertRaises(sw.Stop):
                    self.call("release", release_ok=True, pending_cleanup=[name])
        self.git.rows[self.work] = "?? extra\0"
        with self.assertRaisesRegex(sw.Stop, "已合入副本异常"):
            self.call("release", release_ok=True, pending_cleanup=["tmp/regular"])
        task = self.call("status")["tasks"]["r1"]
        self.assertTrue(task["held"])
        self.assertNotIn("pending_cleanup", task)

    def test_pending_cleanup_only_for_done_release(self):
        options = dict(release_ok=True, pending_cleanup=["tmp/cache"])
        for action in ("start", "status", "watch", "pool"):
            with self.subTest(action=action), self.assertRaisesRegex(sw.Stop, "仅用于 release"):
                self.call(action, **options)
        self.ready()
        with self.assertRaises(sw.Stop):
            self.call("release", **options)
        self.call("cancel", release_ok=True)
        with self.assertRaisesRegex(sw.Stop, "仅已合入需求"):
            self.call("release", **options)
        self.assertTrue(self.call("status")["tasks"]["r1"]["held"])
        self.assertFalse(self.call("release", release_ok=True)["held"])

    def test_pool_and_cancel(self):
        self.call("pool", slots=3)
        seen = [self.call("start", id="r"+str(i), path=[str(i)])["npm_cache"] for i in range(1,4)]
        self.assertEqual(len(set(seen)), 3)
        with self.assertRaises(sw.Stop):
            self.call("pool", slots=2)
        self.call("cancel", release_ok=True)
        self.call("release", release_ok=True)
        self.assertEqual(self.call("start", id="r4", path=["d"])["npm_cache"], seen[0])

    def test_v5_in_flight(self):
        old = self.git.store / "session-worktree-v5"
        old.mkdir()
        sw.save(old / "state.json", {"tasks":{"old":{"phase":"active"}}})
        with self.assertRaises(sw.Stop):
            self.call("start")
        self.assertFalse(self.work.exists())

    def test_routine_skip_and_requested(self):
        token = self.ready()
        with self.assertRaises(sw.Stop):
            self.call("review", event="begin", accept=token, reviewer="Astra")
        self.call("prepare", risk="requested", writer=["Sol"])
        new = self.call("prepare", risk="routine")
        self.assertEqual(new["review"]["state"], "pending")
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=new["accept"])

    def test_no_self_review_even_alias(self):
        self.ready()
        token = self.call("prepare", risk="high", writer=["Astra", "Sonnet", "Orion"])["accept"]
        for name in ["astra", "Vega", "OPUS", "Sonnet", "s1"]:
            with self.subTest(name=name), self.assertRaises(sw.Stop):
                self.call("review", event="begin", reviewer=name, accept=token)
        self.call("review", event="begin", reviewer="Sol", accept=token)

    def test_one_review_one_repair_one_verify(self):
        old = self.start_audit()
        active = self.call("status")["tasks"]["r1"]["review"]
        summary = json.loads(self.call("status", brief=True))["tasks"]["r1"]["review"]
        self.assertEqual(summary["state"], "active")
        for field in ("started", "progress"):
            self.assertEqual(summary[field], active[field])
        self.assertNotIn("initial", summary)
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=old)
        self.call("review", event="issues", accept=old)
        with self.assertRaises(sw.Stop):
            self.call("review", event="verify", accept=old)
        self.git.revision = "fixed"
        new = json.loads(self.call("prepare", brief=True, risk="routine", writer=["Astra"]))
        token = new["accept"]
        self.assertEqual(new["review"]["state"], "repair")
        for event in ("begin", "resume", "issues", "pass"):
            with self.subTest(event=event), self.assertRaises(sw.Stop):
                self.call("review", event=event, reviewer="Sol", release_ok=True, accept=token)
        self.call("review", event="verify", accept=token)
        with self.assertRaises(sw.Stop):
            self.call("review", event="verify", accept=token)
        self.assertEqual(self.call("finish", accept=token)["phase"], "done")

    def test_unresolved_stays_blocked(self):
        old = self.start_audit()
        self.call("review", event="issues", accept=old)
        self.git.revision = "still-unsafe"
        updated = self.call("prepare")["accept"]
        self.call("review", event="block", accept=updated)
        self.call("handoff", to="s2", release_ok=True)
        for action in ("finish", "prepare", "extend"):
            with self.subTest(action=action), self.assertRaises(sw.Stop):
                self.call(action, owner="s2", accept=updated)
        self.assertEqual(self.git.merges, 0)

    def test_owner_change_preserves_review_budget(self):
        token = self.start_audit()
        with self.assertRaises(sw.Stop):
            self.call("prepare")
        changed = self.call("handoff", to="s2", release_ok=True)
        self.assertNotEqual(changed["accept"], token)
        with self.assertRaises(sw.Stop):
            self.call("review", owner="s2", event="begin", accept=changed["accept"], reviewer="Sol")
        self.call("review", owner="s2", event="pass", accept=changed["accept"])
        self.git.head[self.root] = NEXT
        new = self.call("prepare", owner="s2")
        self.assertEqual(new["review"]["state"], "passed")
        self.call("finish", owner="s2", accept=new["accept"])

    def test_watch_and_resume_do_not_reset_deadline(self):
        clock = [1000.]
        def advance(seconds):
            clock[0] += seconds
        with patch.object(sw.time, "time", side_effect=lambda: clock[0]), patch.object(sw.time, "sleep", side_effect=advance):
            token = self.start_audit()
            clock[0] += 60
            self.call("review", event="progress", accept=token)
            self.assertEqual(self.call("watch")["alarm"], "check")
            self.assertEqual(clock[0], 1360)
            self.call("review", event="resume", reviewer="Sol", accept=token, release_ok=True)
            with self.assertRaises(sw.Stop):
                self.call("review", event="resume", reviewer="Neon", accept=token, release_ok=True)
            self.assertEqual(self.call("watch", deadline=True)["alarm"], "collect")
            self.assertEqual(clock[0], 1600)
            self.call("review", event="pass", accept=token)
            self.assertEqual(self.call("watch")["alarm"], "closed")

if __name__ == "__main__":
    unittest.main()
