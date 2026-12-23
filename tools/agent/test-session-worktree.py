"""只使用临时目录和模拟命令。"""
import importlib.util
import json
import multiprocessing
import os
from pathlib import Path
import tempfile
import time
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
            return "".join(":100644 100644 old new M\0" + f + "\0" for f in names)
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

    def call(self, action, **opts):
        a = sw.parser().parse_args([action, "--local-ok", "--root", str(self.root),
                                    "--work", str(self.work), "--main", "main",
                                    "--owner", "s1", "--id", "r1"])
        if action == "start":
            a.path = [FILE]
        if action == "finish":
            a.merge_ok = a.policy_ok = True
        vars(a).update(opts)
        return sw.execute(a)

    def ready(self):
        self.call("start")
        self.git.rows[self.work] = " M " + FILE + "\0"
        return self.call("prepare")["accept"]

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
        folder = self.git.store / "session-worktree-v5"
        state = self.call("status")
        state["tasks"]["r2"]["phase"] = "landing"
        sw.save(folder / "state.json", state)
        with self.assertRaises(sw.Stop):
            self.call("finish", accept=token)
        self.assertEqual(self.git.commits, 0)


if __name__ == "__main__":
    unittest.main()
