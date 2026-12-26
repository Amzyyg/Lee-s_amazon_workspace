"""只在新建临时仓库测试本地 Git。不会接触项目仓库或远端。"""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("session", Path(__file__).with_name("session-worktree.py"))
sw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sw)


class Live(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name).resolve()
        self.root = home / "测试 一"
        self.root.mkdir()
        # 不继承用户的 Git 仓库、钩子、签名、模板或远端。
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
        env.update(HOME=str(home), USERPROFILE=str(home), XDG_CONFIG_HOME=str(home),
                   GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_ALLOW_PROTOCOL="")
        p = patch.dict(os.environ, env, clear=True)
        p.start()
        self.addCleanup(p.stop)
        self.git("init", "--template=", "-b", "main")
        # 固定临时仓库行尾，不依赖这台机器的 autocrlf 设定。
        self.git("config", "core.autocrlf", "true" if self._testMethodName.endswith("_crlf") else "false")
        self.git("config", "user.name", "Local Test")
        self.git("config", "user.email", "test@example.invalid")
        for d in ("日程", "图表"):
            (self.root / d).mkdir()
            (self.root / d / "page.css").write_bytes(b"color: red\n")
        (self.root / ".gitignore").write_bytes(b"/tmp/\n")
        self.git("add", "--", ".gitignore", "日程/page.css", "图表/page.css")
        self.git("commit", "-m", "baseline")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root).decode("utf-8").strip()

    def run_tool(self, action, task, *args):
        work, _ = sw.binding(self.root, task)
        cmd = [action, "--root", str(self.root), "--main", "main", "--work", str(work),
               "--owner", "test", "--id", task, "--local-ok", *args]
        return sw.execute(sw.parser().parse_args(cmd))

    def test_delivery_crlf(self):
        self.test_delivery()

    def test_delivery(self):
        def a(action, *args):
            return self.run_tool(action, "a", *args)
        def b(action, *args):
            return self.run_tool(action, "b", *args)
        first = a("start", "--module", "日程", "--suffix", ".css")
        self.assertEqual(first["paths"], ["日程/page.css"])
        with self.assertRaises(sw.Stop):
            b("start", "--module", "日程")
        second = b("start", "--module", "图表")
        self.assertNotEqual(first["npm_cache"], second["npm_cache"])
        with self.assertRaises(sw.Stop):
            self.run_tool("start", "c", "--path", "new.css")
        source = Path(first["work"]) / first["paths"][0]
        source.write_bytes(b"color: blue\n")
        (Path(second["work"]) / "图表/page.css").write_bytes(b"color: yellow\n")
        token = a("prepare", "--risk", "high", "--writer", "Astra")["accept"]
        with self.assertRaises(sw.Stop):
            a("review", "--event", "begin", "--reviewer", "Astra", "--accept", token)
        # 只把临时项目的开始时间提前，真实等待约一秒触发第一个提醒。
        start = time.time() - 299
        with patch.object(sw.time, "time", return_value=start):
            a("review", "--event", "begin", "--reviewer", "Sonnet", "--accept", token)
        self.assertEqual(a("watch")["alarm"], "check")
        with patch.object(sw.time, "time", return_value=start+601):
            self.assertEqual(a("watch", "--deadline")["alarm"], "collect")
        a("review", "--event", "issues", "--accept", token)
        source.write_bytes(b"color: green\n")
        fixed = a("prepare")["accept"]
        with self.assertRaises(sw.Stop):
            a("review", "--event", "begin", "--reviewer", "Sol", "--accept", fixed)
        a("review", "--event", "verify", "--accept", fixed)
        local = b("prepare", "--risk", "routine")["accept"]
        b("finish", "--accept", local, "--merge-ok", "--policy-ok")
        name = "tmp/preview[1].py"
        residual = Path(second["work"]) / name
        residual.parent.mkdir()
        residual.write_bytes(b"# temporary preview\n")
        released = b("release", "--release-ok", "--pending-cleanup", name)
        self.assertFalse(released["held"])
        self.assertEqual(released["pending_cleanup"], [name])
        self.assertEqual(b("release", "--release-ok", "--pending-cleanup", name), released)
        self.assertEqual(residual.read_bytes(), b"# temporary preview\n")
        with self.assertRaises(sw.Stop):
            a("finish", "--accept", fixed, "--merge-ok", "--policy-ok")
        shared = a("prepare")
        self.assertEqual(shared["review"]["state"], "passed")
        for _ in range(2):
            a("finish", "--accept", shared["accept"], "--merge-ok", "--policy-ok")
        a("release", "--release-ok")
        dirty = self.git("status", "--porcelain")
        if dirty:
            self.fail(repr((dirty, self.git("diff", "--stat"), self.git("diff", "--cached", "--stat"),
                            self.git("ls-files", "--eol"), self.git("log", "--oneline", "-3"),
                            sw.status(self.root))))
        self.assertEqual(self.git("rev-list", "--count", "HEAD"), "3")
        self.assertTrue(source.is_file())
        self.assertEqual((self.root / "日程/page.css").read_text().strip(), "color: green")
        self.assertEqual((self.root / "图表/page.css").read_text().strip(), "color: yellow")
        self.assertFalse(any(t["held"] for t in a("status")["tasks"].values()))


if __name__ == "__main__":
    unittest.main()
