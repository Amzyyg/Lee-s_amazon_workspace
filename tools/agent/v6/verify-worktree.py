#!/usr/bin/env python3
"""子会话只读核对：当前目录是否正是主目录登记的任务副本。不运行 Git，不列目录，不写文件。"""
import argparse
import os
from pathlib import Path
import re
import stat
import sys
import unicodedata


class Stop(Exception):
    pass


def need(ok, message="核对失败"):
    if not ok:
        raise Stop(message)


def part(name):
    norm = unicodedata.normalize("NFKC", name).upper().casefold()
    need(norm and norm == norm.strip() and not norm.endswith(".")
         and not re.search(r'[\x00-\x1f<>:"/\\|?*~]', norm)
         and not re.fullmatch(r"(con|prn|aux|nul|conin\$|conout\$|com\d|lpt\d)\s*(\..*)?", norm)
         and not re.fullmatch(r"private|secrets?|坚果云(同步)?|我的坚果云|nutstore( files)?|私密|"
                              r"\.git|git\d{4}|\.env(\..*)?|.*\.env", norm),
         "路径含敏感段、设备名或别名")


def inspect(path, directory=False):
    info = path.lstat()  # 先看自身类型；任何链接、重解析点或离线文件都拒绝。
    need(not getattr(info, "st_file_attributes", 0) & 0x1400
         and (stat.S_ISDIR(info.st_mode) if directory else
              stat.S_ISREG(info.st_mode) and info.st_nlink == 1), "存在链接或类型不符的路径")
    need(path.resolve(strict=True) == path, "路径存在别名")


def absolute(raw):
    p = Path(raw)
    need(p.is_absolute() and p.parent != p and not raw.startswith(("\\\\", "//"))
         and not re.search(r"(^|[\\/])\.{1,2}([\\/]|$)", raw), "须为本机绝对路径")
    for item in p.parts[1:]:
        part(item)
    for folder in reversed([p, *p.parents][:-1]):
        inspect(folder, True)
    return p


def line(path):
    inspect(path)
    with path.open("rb") as stream:
        data = stream.read(4097)
    need(len(data) <= 4096, "元数据过大")
    text = data.decode("utf-8")
    text = text[:-2] if text.endswith("\r\n") else text[:-1] if text.endswith("\n") else text
    need(text and not re.search(r"[\x00\r\n]", text), "元数据格式不符")
    return text


def verify(raw_root, task, cwd):
    need(re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", task or ""), "需求编号无效")
    root = absolute(raw_root)
    work = root.parent / (root.name + ".wt-" + task)
    need(absolute(cwd) == work, "当前目录不是该需求的副本")
    store = root / ".git"
    pointer = line(work / ".git")
    need(pointer.startswith("gitdir: "), "副本指针无效")
    target = pointer[8:]
    # 先核指针形状，只允许落在主目录登记区下；通过后才访问对应目录。
    need(not target.startswith(("\\\\", "//")) and not re.search(r"(^|[\\/])\.{1,2}([\\/]|$)", target),
         "副本指针无效")
    claimed = Path(target)
    need(claimed.is_absolute() and claimed.parent == store / "worktrees", "副本指针不在登记区")
    part(claimed.name)
    entry = store / "worktrees" / claimed.name
    need(claimed == entry, "副本指针不在登记区")
    for folder in (store, store / "worktrees", entry):
        inspect(folder, True)
    need(Path(line(entry / "gitdir")) == work / ".git", "登记回指不符")
    common = line(entry / "commondir")  # 仅按字面核对，不跟随其指向。
    need(common.replace("\\", "/") == "../.."
         or (Path(common).is_absolute() and Path(common) == store), "仓库公共目录不符")
    need(line(entry / "HEAD") =="ref: refs/heads/session/" + task, "分支不符")


def main(argv=None, cwd=None):
    p = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    p.add_argument("--root", required=True)
    p.add_argument("--id", required=True)
    args = p.parse_args(argv)
    try:
        verify(args.root, args.id, cwd or os.getcwd())
    except (Stop, OSError, ValueError):
        print("停止：副本核对未通过，不要写入，请报告主会话", file=sys.stderr)
        return 2
    print("核对通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
