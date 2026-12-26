"""只用临时目录模拟 worktree 元数据；不运行 Git。"""
import contextlib
import importlib.util
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("verify-worktree.py")
spec = importlib.util.spec_from_file_location("verify", SCRIPT)
vw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vw)


class VerifyWorktree(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.root = self.base / "主项目"
        self.work = self.base / "主项目.wt-r1"
        self.entry = self.root / ".git" / "worktrees" / "主项目.wt-r1"
        for folder in (self.entry, self.work):
            folder.mkdir(parents=True)
        self.set(self.work / ".git", "gitdir: " + str(self.entry) + "\n")
        self.set(self.entry / "gitdir", str(self.work / ".git") + "\n")
        self.set(self.entry / "HEAD", "ref: refs/heads/session/r1\n")
        self.set(self.entry / "commondir", "../..\n")

    def set(self, path, text):
        path.write_bytes(text.encode("utf-8"))

    def run_main(self, cwd=None, root=None, task="r1"):
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            code = vw.main(["--root", str(root or self.root), "--id", task], cwd=str(cwd or self.work))
        return code, err.getvalue()

    def bad(self, **kwargs):
        code, err = self.run_main(**kwargs)
        self.assertEqual(code, 2)
        self.assertNotIn(str(self.base), err)
        self.assertNotIn("Traceback", err)

    def test_match_and_cli(self):
        self.assertEqual(self.run_main()[0], 0)
        self.set(self.work / ".git", "gitdir: " + str(self.entry) + "\r\n")
        self.assertEqual(self.run_main()[0], 0)
        done = subprocess.run([sys.executable, "-B", "-X", "utf8", str(SCRIPT), "--root", str(self.root),
                               "--id", "r1"], cwd=self.work, capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_wrong_root_cwd_or_id(self):
        self.bad(cwd=self.root)
        self.bad(cwd=self.base)
        self.bad(task="r2")
        self.bad(task="R1")
        self.bad(root=self.base / "别的")
        self.bad(root=self.root / "..")

    def test_wrong_branch(self):
        for text in ("ref: refs/heads/main\n", "ref: refs/heads/session/r2\n", "a" * 40 + "\n", ""):
            self.set(self.entry / "HEAD", text)
            self.bad()

    def test_forged_pointer(self):
        other = self.base / "other"
        (other / "worktrees" / "x").mkdir(parents=True)
        for text in ("gitdir: " + str(other / "worktrees" / "x"),
                     "gitdir: " + str(self.root / ".git" / "worktrees" / ".." / "worktrees" / self.entry.name),
                     "gitdir: " + str(self.root / ".git" / "worktrees"),
                     "gitdir: ../主项目/.git/worktrees/" + self.entry.name,
                     "gitdir: " + str(self.entry) + "/sub", "gitdir:" + str(self.entry),
                     "gitdir: " + str(self.root / ".git" / "worktrees" / ".git"), "x\0y", "", "\xff"):
            self.set(self.work / ".git", text)
            self.bad()

    def test_wrong_backlink(self):
        self.set(self.entry / "gitdir", str(self.base / "别处" / ".git") + "\n")
        self.bad()
        self.set(self.entry / "gitdir", str(self.work / ".git") + "\nextra\n")
        self.bad()

    def test_commondir(self):
        for text in ("../..\n", "../..\r\n", "..\\..\r\n", str(self.root / ".git") + "\n"):
            self.set(self.entry / "commondir", text)
            self.assertEqual(self.run_main()[0], 0, text)
        other = self.base / "别的仓库" / ".git"
        for text in ("..\n", "../../..\n", "../../x\n", "../../\n", "./../..\n", "../../../别的仓库/.git\n",
                     str(other) + "\n", str(self.root) + "\n", str(self.root / ".git" / "x") + "\n",
                     str(self.root / ".git" / ".." / ".git") + "\n", ".git\n", "", "\n", "../..\nx\n", "../..\0"):
            self.set(self.entry / "commondir", text)
            self.bad()
        (self.entry / "commondir").unlink()
        self.bad()

    def test_commondir_not_plain_file(self):
        (self.entry / "commondir").unlink()
        (self.entry / "commondir").mkdir()
        self.bad()
        (self.entry / "commondir").rmdir()
        outside = self.base / "outside-common"
        self.set(outside, "../..\n")
        try:
            (self.entry / "commondir").symlink_to(outside)
        except (OSError, NotImplementedError):
            self.skipTest("本机不能创建符号链接")
        self.bad()

    def test_missing_or_sensitive(self):
        (self.entry / "HEAD").unlink()
        self.bad()
        sensitive = self.base / "private" / "p"
        for name in ("p", "p.wt-r1"):
            (sensitive.parent / name / ".git").mkdir(parents=True, exist_ok=True)
        code, _ = self.run_main(cwd=sensitive.parent / "p.wt-r1", root=sensitive.parent / "p")
        self.assertEqual(code, 2)

    def test_links(self):
        outside = self.base / "outside"
        outside.mkdir()
        self.set(outside / "gitdir", str(self.work / ".git") + "\n")
        self.set(outside / "HEAD", "ref: refs/heads/session/r1\n")
        try:
            (self.base / "link").symlink_to(self.root, target_is_directory=True)
            (self.base / "filelink").symlink_to(self.entry / "HEAD")
        except (OSError, NotImplementedError):
            self.skipTest("本机不能创建符号链接")
        self.bad(root=self.base / "link")
        self.bad(cwd=self.base / "link")
        for name in ("gitdir", "HEAD"):
            (self.entry / name).unlink()
            (self.entry / name).symlink_to(outside / name)
            self.bad()
            (self.entry / name).unlink()
            self.set(self.entry / name, str(self.work / ".git") if name == "gitdir" else "ref: refs/heads/session/r1")
            self.assertEqual(self.run_main()[0], 0)
        (self.work / ".git").unlink()
        (self.work / ".git").symlink_to(self.base / "filelink")
        self.bad()
        (self.work / ".git").unlink()
        self.set(self.work / ".git", "gitdir: " + str(self.entry))
        self.entry.rename(self.base / "moved")
        self.entry.symlink_to(self.base / "moved", target_is_directory=True)
        self.bad()

    def test_hardlinked_metadata(self):
        try:
            os.link(self.entry / "HEAD", self.base / "alias")
        except (OSError, NotImplementedError):
            self.skipTest("本机不能创建硬链接")
        self.bad()

    def test_no_git_or_listing(self):
        text = SCRIPT.read_text(encoding="utf-8")
        for word in ("subprocess", "listdir", "scandir", "iterdir", "glob", "walk", "write_", "open(\"w", "rmdir", "mkdir"):
            self.assertNotIn(word, text)


if __name__ == "__main__":
    unittest.main()
