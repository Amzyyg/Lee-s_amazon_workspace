#!/usr/bin/env python3
"""同机普通主会话共用的本地工作副本登记和验收工具。"""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import time
import unicodedata
import uuid


class Stop(Exception):
    pass


def need(ok, message):
    if not ok:
        raise Stop(message)


def key(value):
    return unicodedata.normalize("NFKC", value).upper().casefold()


def part(name):
    norm = key(name)
    need(norm and norm == norm.strip() and not norm.endswith(".")
         and not re.search(r'[\x00-\x1f<>:"/\\|?*~]', norm)
         and not re.fullmatch(r"(con|prn|aux|nul|conin\$|conout\$|com\d|lpt\d)\s*(\..*)?", norm)
         and not re.fullmatch(r"private|secrets?|坚果云(同步)?|我的坚果云|nutstore( files)?|私密|"
                              r"\.git|git\d{4}|\.env(\..*)?|.*\.env", norm),
         "拒绝敏感路径、设备名、别名或点段")


def inspect(path, directory=False, missing=False):
    try:
        info = path.lstat()
    except FileNotFoundError:
        need(missing, "路径不存在")
        return False
    need(not getattr(info, "st_file_attributes", 0) & 0x1400
         and (stat.S_ISDIR(info.st_mode) if directory else
              stat.S_ISREG(info.st_mode) and info.st_nlink == 1),
         "拒绝链接、离线文件或类型不符的路径")
    need(path.resolve(strict=True) == path, "路径存在别名")
    return True


def absolute(raw):
    p = Path(raw)
    need(p.is_absolute() and p.parent != p and not raw.startswith(("\\\\", "//"))
         and not re.search(r"(^|[\\/])\.{1,2}([\\/]|$)", raw), "请给本机项目根绝对路径")
    for item in p.parts[1:]:
        part(item)
    for folder in reversed([p, *p.parents][:-1]):
        inspect(folder, True)
    return p


def relative(raw):
    name = raw.replace("\\", "/")
    for item in name.split("/"):
        part(item)
    return name


def deliverable(name):
    need(key(name.split("/")[0]) != "tmp", "根目录 tmp 留给已忽略的协作材料，禁止交付")
    return name


def file_at(root, name):
    here = root
    for item in relative(name).split("/")[:-1]:
        here /= item
        if not inspect(here, True, True):
            return
        need(not os.path.lexists(here / ".git"), "拒绝嵌套仓库")
    inspect(root / name, missing=True)


def overlaps(a, b):
    a, b = key(a) + "/", key(b) + "/"
    return a.startswith(b) or b.startswith(a)


def verify_pending_cleanup(work, names):
    tracked = git(work, "ls-files", "-z", "--").split("\0")
    for name in names:
        need(not any(path and overlaps(path, name) for path in tracked),
             "待清理路径与跟踪项重叠")
        target = work
        parts = name.split("/")
        for component in parts[:-1]:
            target /= component
            inspect(target, True)
            need(not os.path.lexists(target / ".git"), "拒绝嵌套仓库")
        target /= parts[-1]
        directory = stat.S_ISDIR(target.lstat().st_mode)
        inspect(target, directory)
        need(not directory or not os.path.lexists(target / ".git"), "拒绝嵌套仓库")
        need(git(work, "check-ignore", "--quiet", "--", name, codes=(0, 1)) == 0,
             "待清理路径须由 Git 忽略")


def ident(value):
    need(re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", value or ""), "请用小写字母、数字、短横线或下划线标识需求和所有者")
    return value


def oid(value):
    need(re.fullmatch(r"[a-f0-9]{40}|[a-f0-9]{64}", value), "无法确认对象哈希")
    return value


def git(root, *args, codes=(0,), index=None):
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
    env.update(GIT_OPTIONAL_LOCKS="0", GIT_TERMINAL_PROMPT="0", GIT_NO_LAZY_FETCH="1",
               GIT_LITERAL_PATHSPECS="1", GIT_NO_REPLACE_OBJECTS="1", GIT_ALLOW_PROTOCOL="",
               GIT_LFS_SKIP_SMUDGE="1")
    if args[0] == "check-ignore":
        # 该命令按单个已校验的路径查询，不支持 literal pathspec magic。
        env.pop("GIT_LITERAL_PATHSPECS")
    if index is not None:
        env["GIT_INDEX_FILE"] = str(index)
    cmd = ["git", "-c", "protocol.allow=never", "-c", "merge.autoStash=false",
           "-c", "submodule.recurse=false", "-c", "gc.auto=0", *args]
    proc = subprocess.run(cmd, cwd=root, env=env, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, shell=False)
    need(proc.returncode in codes, f"本地 {args[0]} 失败，核对分支、冲突、占用和未保存改动")
    return proc.returncode if len(codes) > 1 else proc.stdout.decode("utf-8").rstrip("\n")


@contextlib.contextmanager
def locked(folder, timeout=90):
    folder.mkdir(exist_ok=True)
    inspect(folder, True)
    path = folder / "lock"
    inspect(path, missing=True)
    with path.open("a+b") as stream:
        if os.name == "nt":
            import msvcrt
            if stream.tell() == 0:
                stream.write(b"0")
                stream.flush()
            stream.seek(0)
            acquire = lambda: msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            acquire = lambda: fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        deadline = time.monotonic() + timeout
        while True:
            try:
                acquire()
                break
            except OSError:
                need(time.monotonic() < deadline, "共享锁繁忙，稍后重试")
                time.sleep(.1)
        yield  # 关闭句柄即释放，登记不会随进程结束而删除。


def save(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode="w", encoding="utf-8") as f:
        tmp = Path(f.name)
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    if os.name != "nt":
        fd = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def common(root):
    top = git(root, "rev-parse", "--show-toplevel")
    need(Path(top) == root, "当前路径不是指定的仓库根")
    return Path(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"))


def branch(root, expected, store):
    need(common(root) == store and git(root, "symbolic-ref", "HEAD") == "refs/heads/" + expected,
         "仓库或分支不符，停止写入")
    return oid(git(root, "rev-parse", "--verify", "HEAD^{commit}"))


def policy(root, store):
    # 提交对象由底层命令生成，无法代替项目策略和提交钩子。
    pattern = (r"^(core\.(hookspath|fsmonitor)|user\.signingkey|gpg\..*|"
               r"branch\..*\.mergeoptions|merge\.verifysignatures)$")
    need(git(root, "config", "--get-regexp", pattern, codes=(0, 1)) == 1
         and (git(root, "config", "--bool", "commit.gpgSign", codes=(0, 1)) == 1
              or git(root, "config", "--bool", "commit.gpgSign") == "false"),
         "检测到钩子、签名或合并策略配置，停止自动操作")
    hooks = store / "hooks"
    if inspect(hooks, True, True):
        for name in ("pre-commit", "prepare-commit-msg", "commit-msg", "post-commit",
                     "pre-merge-commit", "post-merge", "post-checkout", "post-index-change",
                     "reference-transaction"):
            need(not os.path.lexists(hooks / name), "存在本地钩子，停止自动操作")


def available(root):
    folder = Path(git(root, "rev-parse", "--absolute-git-dir"))
    for name in ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "REBASE_HEAD", "BISECT_LOG",
                 "rebase-apply", "rebase-merge", "sequencer", "index.lock", "HEAD.lock"):
        need(not os.path.lexists(folder / name), "存在未结束操作或锁")
    need(git(root, "config", "--bool", "core.sparseCheckout", codes=(0, 1)) == 1
         or git(root, "config", "--bool", "core.sparseCheckout") == "false", "不支持稀疏检出")
    entries = git(root, "ls-files", "-v", "-z").split("\0")
    need(all(not s or s.startswith("H ") for s in entries), "索引含冲突或跳过检查的文件")


def status(root):
    data = git(root, "status", "--porcelain=v1", "--no-renames", "-z",
               "--untracked-files=all", "--ignore-submodules=none")
    return [s for s in data.split("\0") if s]


def ancestor(root, old, new):
    return git(root, "merge-base", "--is-ancestor", old, new, codes=(0, 1)) == 0


def changed(root, old, new):
    raw = git(root, "diff-tree", "-r", "--raw", "--no-renames", "--no-commit-id",
              "-z", old, new, "--").split("\0")
    result = []
    for meta, name in zip(raw[::2], raw[1::2]):
        need(all(m in ("000000", "100644", "100755") for m in meta[1:].split()[:2])
             and "\\" not in name, "拒绝特殊文件或别名")
        result.append(relative(name))
    return result


def forward(root, target):
    git(root, "merge", "--ff-only", "--no-edit", "--no-overwrite-ignore",
        "--no-autostash", target)


def binding(root, task):
    return root.parent / (root.name + ".wt-" + task), "session/" + task


def reserve(records, task, names, roots):
    paths = list(records[task]["paths"])
    for raw in names:
        name = deliverable(relative(raw))
        for root in roots:
            file_at(root, name)
        for other, item in records.items():
            if item["phase"] in ("done", "cancelled"):
                continue
            for path in paths if other == task else item["paths"]:
                if other == task and name == path:
                    continue
                need(not overlaps(path, name), "路径或上级已占用，需求 " + other)
        if name not in paths:
            paths.append(name)
    records[task]["paths"] = paths


def scoped(root, work, record, names):
    for name in names:
        need(deliverable(name) in record["paths"] and "\\" not in name, "存在未登记变更或拼写不一致，先核查并补登记")
        file_at(root, name)
        file_at(work, name)


def task_status(root, work, record):
    rows = status(work)
    scoped(root, work, record, [s[3:] for s in rows])
    need(all(s[:2] in ("??", " M", " D", "M ", "D ", "A ", "MM", "AM", "MD", "AD")
             for s in rows), "任务含冲突或特殊改动")
    return rows


def snapshot(root, work, record, store):
    rows = task_status(root, work, record)
    need(all(s[0] in " ?" for s in rows), "任务索引已有暂存，先核查")
    names = [s[3:] for s in rows]
    need(names, "没有可交付变更")
    with tempfile.TemporaryDirectory(dir=store) as tmp:
        index = Path(tmp) / "index"
        git(work, "read-tree", record["base"], index=index)
        git(work, "add", "--", *names, index=index)
        tree = oid(git(work, "write-tree", index=index))
    files = changed(work, record["base"], tree)
    need(files and set(files) == set(names), "候选变更与现场不符")
    scoped(root, work, record, files)
    return tree, files


def expand(root, modules, suffixes):
    """Only enumerate tracked files within a literal module, never walk the filesystem."""
    need(not suffixes or modules, "--suffix 只用于 --module")
    need(all(re.fullmatch(r"\.[a-zA-Z0-9._-]+", s) for s in suffixes), "后缀须以点开头")
    names = []
    for raw in modules:
        module = deliverable(relative(raw))
        here = root
        for component in module.split("/"):
            here /= component
            inspect(here, True)
            need(not os.path.lexists(here / ".git"), "拒绝嵌套仓库")
        start = len(names)
        for name in git(root, "ls-files", "-z", "--", module + "/").split("\0"):
            if not name or (suffixes and not name.endswith(tuple(suffixes))):
                continue
            need(name.startswith(module + "/") and "\\" not in name, "模块拼写或范围不符")
            names.append(deliverable(relative(name)))
        need(len(names) > start, "模块没有符合条件的已跟踪文件，新文件用 --path")
    return names


def held_terminal(tasks):
    return sorted(task for task, item in tasks.items()
                  if item["held"] and item["phase"] in ("done", "cancelled"))


def allocate(folder, state, slots):
    if "slots" not in state:
        state["slots"] = slots or 2
    size = state["slots"]
    need(size in (2, 3) and slots in (None, size), "热槽数已固定，空闲时才可用 pool 调整")
    busy = {v["slot"] for v in state["tasks"].values() if v["held"]}
    slot = next((i for i in range(1, size + 1) if i not in busy), None)
    if slot is None:
        terminal = held_terminal(state["tasks"])
        hint = "。请核实可归还的已结需求：" + "、".join(terminal) if terminal else ""
        raise Stop("热槽已满，排队等待释放，禁止抢占" + hint)
    path = folder / ("slot-" + str(slot))
    for directory in (path, path / "npm-cache"):
        directory.mkdir(exist_ok=True)
        inspect(directory, True)
    return slot, str(path / "npm-cache")


def model(name):
    value = (name or "").lower()
    value = {"orion": "opus", "vega": "sonnet"}.get(value, value)
    need(value in {"flash", "luna", "sol", "astra", "neon", "sonnet", "opus", "carbon"},
         "请使用模型简称，不要用会话号或渠道名")
    return value


def review_candidate(record, args, delta):
    # One review budget per requirement, independent of owner, nonce and branch advances.
    r = record.setdefault("review", {"state": "skip", "writers": []})
    need(r["state"] not in ("active", "blocked"), "独审进行中或已阻断，不重复准备")
    need(args.risk or "risk" in r, "首次 prepare 须注明 --risk routine、high 或 requested")
    if "risk" not in r or args.risk in ("high", "requested"):
        r["risk"] = args.risk
    writers = set(r["writers"]) | {model(n) for n in args.writer}
    need(not writers.intersection(r.get("reviewers", [])), "审查人参与了实施，不能自审")
    r["writers"] = sorted(writers)
    if r["risk"] != "routine" and r["state"] == "skip":
        r["state"] = "pending"
    if r["state"] == "passed" and delta != r["approved"]:
        need(not r.get("verified"), "定点核验后候选又改变，停报，不再启动审查")
        r["state"] = "verify_only"
    record["delta"] = delta


def review_event(item, args):
    r = item.get("review", {})
    state, event = r.get("state"), args.event
    need(event and state not in (None, "skip", "blocked"), "本单无待处理的审查")
    now = time.time()
    if event == "block":
        r["state"] = "blocked"
        return
    need(item["phase"] == "ready" and args.accept == item.get("accept"), "请核对本次候选标识")
    if event == "verify":
        need(state in ("repair", "verify_only") and item["delta"] != r["initial"],
             "仅可在修改并重新 prepare 后由主会话定点核验一次")
        r.update(state="passed", verified=True, approved=item["delta"])
    elif event in ("begin", "resume"):
        name = model(args.reviewer)
        need(r["writers"] and name not in r["writers"], "先登记所有实施者，整项实施者不得自审")
        if event == "begin":
            need(state == "pending", "本需求不再开第二轮独审")
            r.update(state="active", reviewers=[name], initial=item["delta"],
                     started=now, progress=now)
        else:
            need(state == "active" and args.release_ok and len(r["reviewers"]) == 1,
                 "仅允许确认原会话已停后接续缺项一次")
            r["reviewers"].append(name)
    else:
        need(state == "active", "没有在途独审，禁止反复审改")
        if event == "progress":
            r["progress"] = now
        elif event == "pass":
            r.update(state="passed", approved=item["delta"])
        elif event == "issues":
            r["state"] = "repair"
        else:
            raise Stop("未知审查操作")


def watch_review(args):
    """Wait for one reminder, without holding the shared lock or contacting any agent."""
    root = absolute(args.root)
    folder = common(root) / "session-worktree-v6"
    inspect(folder, True)
    db = folder / "state.json"
    task = ident(args.id)
    while True:
        # save() replaces the whole JSON atomically. Never sleep while holding the lock.
        with locked(folder):
            inspect(db)
            item = json.loads(db.read_text(encoding="utf-8"))["tasks"][task]
        r = item.get("review", {})
        if r.get("state") != "active" or item["phase"] in ("done", "cancelled") or item["owner"] != args.owner:
            return {"id": task, "alarm": "closed"}
        now = time.time()
        remaining = r["started"] + 600 - now
        if remaining <= 0:
            return {"id": task, "alarm": "collect", "action": "收已查、证据和缺项，未核清不放行"}
        if not args.deadline:
            idle = r["progress"] + 300 - now
            if idle <= 0:
                return {"id": task, "alarm": "check", "action": "核实产出与渠道，未完成继续 watch --deadline"}
            remaining = min(remaining, idle)
        time.sleep(min(2, remaining))


def token(task, item):
    fields = [task, item["owner"], item["main"], item["base"], item["index"],
              item["paths"], item["nonce"]]
    return hashlib.sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()


def execute(args):
    need(args.local_ok, "须先确认该项目的本地操作授权")
    need(not args.pending_cleanup or args.action == "release", "--pending-cleanup 仅用于 release")
    if args.action == "watch":
        return watch_review(args)
    root = absolute(args.root)
    store = common(root)
    inspect(store, True)
    folder = store / "session-worktree-v6"
    db = folder / "state.json"
    with locked(folder):
        state = {"root": str(root), "tasks": {}}
        if inspect(db, missing=True):
            state = json.loads(db.read_text(encoding="utf-8"))
        if args.action == "status":
            tasks = state["tasks"]
            busy = {item["slot"] for item in tasks.values() if item["held"]}
            return dict(state, slot_summary={
                "free": state.get("slots", 2) - len(busy),
                "held_terminal": held_terminal(tasks),
                "pending_cleanup": sorted(task for task, item in tasks.items() if item.get("pending_cleanup")),
            })
        need(store == root / ".git" and Path(state["root"]) == root, "请指定登记的主目录")
        legacy = store / "session-worktree-v5"
        if inspect(legacy, True, True) and inspect(legacy / "state.json", missing=True):
            old = json.loads((legacy / "state.json").read_text(encoding="utf-8"))
            need(all(v["phase"] in ("done", "cancelled") for v in old["tasks"].values()),
                 "V5 还有在途需求，先完成原版交接")
        if args.action == "pool":
            need(args.slots and not any(t["held"] for t in state["tasks"].values()),
                 "调整槽数须指定 --slots 2 或 3，且全部空闲")
            state["slots"] = args.slots
            save(db, state)
            return {"slots": args.slots}
        return dispatch(args, root, store, state, lambda: save(db, state))


def dispatch(a, root, store, state, persist):
    tasks = state["tasks"]
    task, owner = ident(a.id), ident(a.owner)
    action = a.action
    main = a.main
    need(main and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._/-]*", main)
         and not key(main).startswith("session/"), "指定本地主线，避开任务分支")
    policy(root, store)
    git(root, "check-ref-format", "refs/heads/" + main)
    work, name = binding(root, task)
    head = branch(root, main, store)
    result = {"id": task, "root": str(root), "work": str(work), "branch": name}

    def clean():
        available(root)
        need(not status(root), "主目录有改动，保留现场")

    def verify():
        need(absolute(str(work)) == work, "工作副本无效")
        inspect(work / ".git")
        policy(work, store)
        actual = branch(work, name, store)
        available(work)
        return actual

    if a.writer or a.risk:
        need(action == "prepare", "--writer 和 --risk 仅用于 prepare")
    if a.reviewer or a.event:
        need(action == "review", "--reviewer 和 --event 仅用于 review")
    if a.module or a.suffix:
        need(action in ("start", "extend"), "仅 start 或 extend 可展开模块")
    if task not in tasks:
        need(action == "start" and (a.path or a.module), "新需求用 start 指定 --module 或 --path")
        clean()
        need(not os.path.lexists(work)
             and git(root, "show-ref", "--verify", "--quiet", "refs/heads/" + name,
                     codes=(0, 1)) == 1, "工作目录或分支已存在，禁止覆盖")
        a.path = a.path + expand(root, a.module, a.suffix)
        slot, cache = allocate(store / "session-worktree-v6", state, a.slots)
        tasks[task] = dict(owner=owner, main=main, paths=[], base=head, phase="creating",
                           slot=slot, npm_cache=cache, held=True)
        reserve(tasks, task, a.path, [root])
        persist()
    elif action == "start" and (a.module or a.suffix):
        a.path = a.path + expand(root, a.module, a.suffix)
    item = tasks[task]
    need((owner, main) == (item["owner"], item["main"]), "所有者或主线不符，查 status")
    phase = item["phase"]
    if action in ("start", "check", "extend") and phase not in ("done", "cancelled"):
        cache = store / "session-worktree-v6" / ("slot-" + str(item["slot"])) / "npm-cache"
        need(item["held"] and str(cache) == item["npm_cache"], "热槽绑定异常")
        inspect(cache.parent, True)
        inspect(cache, True)
    if action == "release":
        need(phase in ("done", "cancelled") and a.release_ok and a.work
             and Path(a.work) == work, "仅已结需求核实停写、共享资源空闲及清理情况后可释放")
        pending = sorted({relative(raw) for raw in a.pending_cleanup})
        need(not pending or phase == "done", "仅已合入需求可登记待清理路径")
        if item["held"]:
            if phase == "done":
                need(verify() == item["commit"] and ancestor(root, item["commit"], head)
                     and not status(work), "已合入副本异常，不回收热槽")
            if pending:
                verify_pending_cleanup(work, pending)
                item.update(pending_cleanup=pending, pending_cleanup_reason="本地缓存或临时产物待清理")
            item["held"] = False
            persist()
        else:
            need(not pending or pending == item.get("pending_cleanup"), "热槽已归还，保留原待清理记录")
        result.update(phase=phase, held=False)
        if item.get("pending_cleanup"):
            result.update(pending_cleanup=item["pending_cleanup"],
                          pending_cleanup_reason=item["pending_cleanup_reason"])
        return result
    if phase == "done":
        need(ancestor(root, item["commit"], head), "历史已变化，人工核对已合入记录")
        need(action in ("start", "finish", "check"), "已结项，不再接受写入或审查")
        return dict(result, phase=phase, commit=item["commit"], held=item["held"])
    need(phase != "cancelled", "需求已封存，不复用编号")
    if action != "extend":
        need(all(relative(p) in item["paths"] for p in a.path), "已有登记，用 extend 增补")
    if action != "start" and (action != "cancel" or phase != "creating"):
        need(a.work and absolute(a.work) == work, "请提供绑定的 --work 绝对路径")

    if phase == "creating" and action == "start":
        clean()
        if not os.path.lexists(work):
            need(git(root, "show-ref", "--verify", "--quiet", "refs/heads/" + name,
                     codes=(0, 1)) == 1, "残留任务分支，先人工核查")
            git(root, "worktree", "add", "--no-track", "-b", name, str(work), item["base"])
        need(verify() == item["base"] and not status(work), "副本创建未完成，停止派写")
        scoped(root, work, item, item["paths"])
        item.update(phase="active")
        persist()
        phase = "active"

    if action == "cancel":
        need(a.release_ok and phase in ("creating", "active", "ready"),
             "须确认停止占用并获准释放，整合或合入中不能撤销")
        if phase != "creating":
            need(verify() == item["base"], "任务分支已变化")
        item.update(phase="cancelled")
        persist()
        return dict(result, phase="cancelled")

    actual = verify()
    if phase == "syncing":
        need(action == "prepare", "上次整合中断，核查后重试 prepare")
        if actual == item["target"]:
            item.update(base=actual)
            item.pop("index", None)
        else:
            need(actual == item["base"], "整合后分支异常，人工核查")
        item.pop("target")
        item.update(phase="active")
        persist()
        phase = "active"

    if phase == "landing":
        need(action == "finish" and a.merge_ok and a.policy_ok and a.accept == item["accept"],
             "合入中断，原所有者核查后用原标识重试 finish")
        commit = item["commit"]
        if not ancestor(root, commit, head):
            clean()
            need(actual == head == item["base"] and a.accept == token(task, item)
                 and snapshot(root, work, item, store)[0] == item["index"]
                 and git(root, "rev-parse", commit + "^{tree}") == item["index"]
                 and git(root, "rev-list", "--parents", "-n", "1", commit) == commit + " " + head,
                 "中断后现场已变，禁止重试合入，需人工核查")
            forward(root, commit)
        return complete(root, work, store, item, result, persist)

    need(phase in ("active", "ready") and actual == item["base"], "任务分支或阶段异常")
    scoped(root, work, item, item["paths"])
    if action == "review":
        review_event(item, a)
        persist()
        return dict(result, review=item["review"])
    if action in ("start", "check", "extend", "handoff"):
        if action == "extend":
            need(item.get("review", {}).get("state") not in ("active", "blocked"),
                 "独审进行中或已阻断，不扩围")
            a.path = a.path + expand(work, a.module, a.suffix)
            need(a.path, "请给 --module 或 --path")
            reserve(tasks, task, a.path, [root, work])
        elif action == "handoff":
            need(a.release_ok, "须确认原会话已停写并授权交接")
            item.update(owner=ident(a.to))
        task_status(root, work, item)
        if action == "extend":
            item.update(phase="active")
            item.pop("accept", None)
        if action == "handoff":
            # Handoff invalidates the old token without resetting the audit or its deadline.
            if phase == "ready":
                item.update(nonce=uuid.uuid4().hex)
                item["accept"] = token(task, item)
        if action in ("extend", "handoff"):
            persist()
        return dict(result, **item)

    clean()
    if action == "prepare":
        need(item.get("review", {}).get("state") not in ("active", "blocked"),
             "独审进行中或已阻断，不重复准备")
        need(all(s[0] in " ?" for s in task_status(root, work, item)), "拒绝外部暂存")
        if head != actual:
            need(ancestor(root, actual, head), "主线历史已改写，保留现场")
            for path in changed(root, actual, head):
                need(not any(overlaps(path, p) for p in item["paths"]),
                     "主线改动与登记重叠，停止并由执行角色处理冲突")
                file_at(work, path)
            item.pop("accept", None)
            item.update(phase="syncing", target=head)
            persist()
            forward(work, head)
            need(verify() == head, "整合未完成")
            item.update(base=head, phase="active")
            item.pop("target")
            item.pop("index", None)
            persist()
        tree, files = snapshot(root, work, item, store)
        diff = git(work, "diff-tree", "-r", "--raw", "--no-abbrev", "--no-renames",
                   "--no-commit-id", "-z", item["base"], tree, "--")
        review_candidate(item, a, hashlib.sha256(diff.encode("utf-8")).hexdigest())
        item.update(phase="ready", index=tree, nonce=uuid.uuid4().hex)
        item["accept"] = token(task, item)
        persist()
        need(branch(root, main, store) == verify() == head, "主线已变化，重新 prepare")
        return dict(result, files=files, **item)

    need(not any(t["phase"] == "landing" for t in tasks.values()), "有未核清的合入，请先恢复")
    need(item.get("review", {}).get("state") in ("skip", "passed"),
         "必审未完成或修复未核实，禁止合入")
    need(a.policy_ok, "须确认项目允许无钩子、无签名的底层本地提交")
    need(action == "finish" and a.merge_ok and phase == "ready"
         and a.accept == item["accept"] == token(task, item), "须授权合入并提供本次验收标识")
    need(head == actual, "主线已推进，重新 prepare 并完整验收")
    need(snapshot(root, work, item, store)[0] == item["index"], "候选树改变，重新验收")
    commit = oid(git(work, "commit-tree", item["index"], "-p", head, "-m", "需求 " + task))
    need(git(root, "rev-parse", commit + "^{tree}") == item["index"]
         and git(root, "rev-list", "--parents", "-n", "1", commit) == commit + " " + head,
         "候选提交不匹配")
    clean()
    need(verify() == branch(root, main, store) == head
         and snapshot(root, work, item, store)[0] == item["index"], "合入前状态改变")
    item.update(phase="landing", commit=commit)
    persist()
    forward(root, commit)
    return complete(root, work, store, item, result, persist)


def complete(root, work, store, item, result, persist):
    commit = item["commit"]
    need(ancestor(root, commit, branch(root, item["main"], store)), "未确认主线包含候选提交")
    available(root)
    need(not status(root), "主线已接收，工作目录异常，先核查再重试 finish")
    actual = branch(work, result["branch"], store)
    if actual == item["base"]:
        if git(work, "write-tree") != item["index"]:
            tree, files = snapshot(root, work, item, store)
            need(tree == item["index"], "主线已接收，任务现场有变化")
            git(work, "add", "--", *files)
        need(git(work, "write-tree") == item["index"]
             and all(s[1] == " " for s in task_status(root, work, item)), "任务现场异常，保留登记")
        git(work, "update-ref", "refs/heads/" + result["branch"], commit, actual)
    need(branch(work, result["branch"], store) == commit and not status(work),
         "主线已接收，任务分支待核实")
    item.update(phase="done")
    persist()
    return dict(result, phase="done", commit=commit, held=item["held"])


def brief_output(args, result):
    if args.action == "status":
        tasks = {}
        history = {"done": 0, "cancelled": 0}
        for task, item in result["tasks"].items():
            historical = not item["held"] and item["phase"] in history
            if historical:
                history[item["phase"]] += 1
            if (args.id is None and historical) or (args.id is not None and task != args.id):
                continue
            summary = {k: item[k] for k in ("owner", "phase", "slot", "held")}
            summary["paths"] = len(item["paths"])
            if item.get("review"):
                review = item["review"]
                fields = ("state", "risk", "writers", "reviewers", "verified")
                if review["state"] == "active":
                    fields += ("started", "progress")
                summary["review"] = {k: review[k] for k in fields if k in review}
            if args.id is not None:
                for field in ("commit", "pending_cleanup", "pending_cleanup_reason"):
                    if field in item:
                        summary[field] = item[field]
            tasks[task] = summary
        slots = dict(result["slot_summary"], history=history)
        slots["pending_cleanup"] = len(slots["pending_cleanup"])
        return dict(root=result["root"], slots=result.get("slots", 2),
                    slot_summary=slots, tasks=tasks)

    if args.action in ("start", "check", "extend", "handoff", "prepare"):
        omit = {"root", "main", "nonce", "delta"}
        if args.action == "prepare":
            omit.add("paths")
        return {k: v for k, v in result.items() if k not in omit}
    return result


def output_json(args, result):
    if args.brief:
        return json.dumps(brief_output(args, result), ensure_ascii=False, separators=(",", ":"))
    return json.dumps(result, ensure_ascii=False, indent=2)


def parser():
    p = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    p.add_argument("action", choices="status pool start check extend prepare review watch finish handoff cancel release".split())
    for name in ("root", "work", "main", "id", "owner", "accept", "to"):
        p.add_argument("--" + name, required=name == "root")
    p.add_argument("--path", action="append", default=[])
    p.add_argument("--pending-cleanup", action="append", default=[], help="release 时登记本副本内待清理的忽略路径，可重复")
    p.add_argument("--module", action="append", default=[], help="项目内已跟踪的窄模块目录，可重复")
    p.add_argument("--suffix", action="append", default=[], help="模块内文件后缀，如 .css")
    p.add_argument("--slots", type=int, choices=(2, 3))
    p.add_argument("--risk", choices=("routine", "high", "requested"))
    p.add_argument("--writer", action="append", default=[], help="prepare 时列齐实施模型，可重复")
    p.add_argument("--reviewer", help="begin 或 resume 时指定未实施模型")
    p.add_argument("--event", choices="begin progress resume pass issues verify block".split())
    p.add_argument("--deadline", action="store_true", help="watch 仅等待派出满 10 分钟")
    p.add_argument("--brief", action="store_true", help="成功时输出精简单行 JSON")
    for name in ("local-ok", "merge-ok", "policy-ok", "release-ok"):
        p.add_argument("--" + name, action="store_true")
    return p


if __name__ == "__main__":
    try:
        args = parser().parse_args()
        print(output_json(args, execute(args)))
    except (Stop, OSError, ValueError, KeyError, TypeError) as error:
        print("停止：" + (str(error) if isinstance(error, Stop) else "文件、编码或登记异常，保留现场核查"),
              file=sys.stderr)
        sys.exit(2)
