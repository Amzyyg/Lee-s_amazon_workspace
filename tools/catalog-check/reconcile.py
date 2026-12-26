"""Local fixed-case catalog check. Only validated summaries leave this process."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time


HERE = Path(__file__).resolve().parent
CASES = (
    "sales", "order_time", "ads_campaigns", "ads_campaign_detail", "fba_transit",
    "domestic_inventory_skus", "fba_daily_ledger", "fba_movements", "inventory_aging",
    "promotion_calendar", "after_sales_returns", "after_sales_reviews", "after_sales_buyer_voice",
)
STATES = {
    "MATCH", "EMPTY", "MISMATCH", "REQUEST_MISMATCH", "INCOMPLETE", "NO_CAMPAIGN",
    "QUERY_ERROR", "READER_ERROR", "BLOCKED", "SELF_TEST_FAILED",
}
DIAGNOSTIC_CASES = {"domestic_inventory_skus", "after_sales_reviews", "after_sales_buyer_voice"}
REASONS = {"SHAPE", "METRIC", "IDENTIFIER", "CLIPPING", "METADATA", "EVIDENCE", "UNIT", "SUM"}


@contextmanager
def tunnel(root):
    settings = root / "private"
    db = json.loads((settings / "postgres.local.json").read_text(encoding="utf-8-sig"))
    ssh = json.loads((settings / "new-server" / "ssh.local.json").read_text(encoding="utf-8-sig"))
    known_hosts = settings / "new-server" / "known_hosts"
    if db["reader_user"] != "yfn_reader" or not known_hosts.is_file():
        raise ValueError
    host, ssh_port, username = ssh["host"], int(ssh["port"]), ssh["username"]

    def msys(path):
        return f"/{path.drive[0].lower()}{path.as_posix()[2:]}"

    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    command = [
        "C:/Program Files/Git/usr/bin/ssh.exe", "-N", "-T", "-F", "/dev/null",
        "-o", "StrictHostKeyChecking=yes", "-o", f"UserKnownHostsFile={msys(known_hosts)}",
        "-o", "GlobalKnownHostsFile=/dev/null", "-o", "HostKeyAlgorithms=ssh-ed25519",
        "-o", "KexAlgorithms=curve25519-sha256", "-o", "PreferredAuthentications=password",
        "-o", "PubkeyAuthentication=no", "-o", "KbdInteractiveAuthentication=no",
        "-o", "NumberOfPasswordPrompts=1", "-o", "ConnectTimeout=10",
        "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15",
        "-o", "ServerAliveCountMax=2", "-L", f"127.0.0.1:{port}:127.0.0.1:5432",
        "-p", str(ssh_port), "-l", username, "--", host,
    ]
    env = {
        **os.environ, "SSH_ASKPASS_REQUIRE": "force", "DISPLAY": "yfn-local",
        "SSH_ASKPASS": msys(root / "deploy/local/ssh-askpass.sh"),
    }
    process = subprocess.Popen(
        command, env=env, cwd=root, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW,
    )
    try:
        deadline = time.monotonic() + 15
        while process.poll() is None and time.monotonic() < deadline:
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.25):
                    break
            except OSError:
                time.sleep(0.25)
        else:
            raise TimeoutError
        yield dict(port=port, database=db["database"], password=db["reader_password"])
    finally:
        if process.poll() is None:
            process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)


def child(command, payload, timeout):
    env = {name: os.environ[name] for name in ("SystemRoot", "TEMP", "TMP", "WINDIR") if name in os.environ}
    env["DOTNET_EnableDiagnostics"] = "0"
    return subprocess.run(
        command, input=payload, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        cwd=HERE, env=env, timeout=timeout, creationflags=subprocess.CREATE_NO_WINDOW,
    )


def summaries(payload, expected):
    if len(payload) > 8192:
        raise ValueError
    output = []
    for name, line in zip(expected, payload.splitlines(), strict=True):
        item = json.loads(line)
        diagnostic = name in DIAGNOSTIC_CASES
        partial = diagnostic and item["state"] == "METRICS_MATCH_TEXT_CLIPPED"
        domestic = name == "domestic_inventory_skus"
        unit_gap = domestic and item["state"] == "SOURCE_UNIT_GAP"
        if item["id"] != name or (not partial and not unit_gap and item["state"] not in STATES) or type(item["pageLimited"]) is not bool:
            raise ValueError
        if any(type(item[key]) is not int or not 0 <= item[key] <= 9007199254740991
               for key in ("sample", "checked")):
            raise ValueError
        summary = dict(id=name, state=item["state"], sample=item["sample"],
                       checked=item["checked"], pageLimited=item["pageLimited"])
        if diagnostic:
            for key in ("textClipped", "textRedacted"):
                if type(item[key]) is not int or not 0 <= item[key] <= 2097152:
                    raise ValueError
                summary[key] = item[key]
            changes = summary["textClipped"] + summary["textRedacted"]
            if (partial and not (changes and summary["sample"] and summary["checked"])) or (
                    item["state"] == "MATCH" and changes):
                raise ValueError
            if item["state"] == "INCOMPLETE":
                if item["reason"] not in REASONS:
                    raise ValueError
                summary["reason"] = item["reason"]
        if domestic:
            for key, limit in (("verifiedGroups", 25), ("verifiedWarehouseRows", 25 * 366),
                               ("reportedValues", 25 * 366 * 11), ("verifiedSums", 25 * 11),
                               ("suppressedSums", 25 * 11), ("missingUnitGroups", 25), ("mixedUnitGroups", 25)):
                if type(item[key]) is not int or not 0 <= item[key] <= limit:
                    raise ValueError
                summary[key] = item[key]
            groups, warehouses = summary["verifiedGroups"], summary["verifiedWarehouseRows"]
            gaps = max(summary["missingUnitGroups"], summary["mixedUnitGroups"])
            if (max(groups, gaps) > summary["sample"] or not groups <= warehouses <= groups * 366 or
                    not groups <= summary["reportedValues"] <= warehouses * 11 or
                    summary["verifiedSums"] + summary["suppressedSums"] != groups * 11):
                raise ValueError
            if unit_gap or partial or item["state"] == "MATCH":
                if (not groups or groups != summary["sample"] or not summary["checked"] or
                        bool(gaps) != unit_gap or summary["suppressedSums"] < gaps * 11):
                    raise ValueError
        output.append(summary)
    return output


def main():
    stage = "arguments"
    try:
        parser = argparse.ArgumentParser(exit_on_error=False)
        parser.add_argument("--root", type=Path)
        parser.add_argument("--case", choices=("all", *CASES))
        parser.add_argument("--self-test", action="store_true")
        args, extra = parser.parse_known_args()
        if extra or not args.root or args.self_test == bool(args.case) or sys.version_info[:2] != (3, 12):
            raise ValueError
        root = args.root.resolve()
        selected = "all" if args.self_test else args.case
        expected = CASES if selected == "all" else (selected,)
        backend = [root / "private/tools/dotnet/dotnet.exe", HERE / "bin/Debug/net10.0/CatalogCheck.dll"]
        if args.self_test:
            stage = "routes"
            pages = child(backend, b'{"case":"all","selfTest":true}', 30)
        else:
            stage = "tunnel"
            with tunnel(root) as reader:
                stage = "backend"
                pages = child(backend, json.dumps(dict(case=selected, **reader)).encode(), 300)
        stage = {2: "reader", 3: "pipe", 4: "builder", 5: "binding", 6: "case"}.get(pages.returncode, stage)
        if pages.returncode or len(pages.stdout) > 37 * 1024 * 1024:
            raise ValueError
        stage = "comparison"
        command = ["C:/Program Files/nodejs/node.exe", HERE / "reconcile.mjs", selected]
        if args.self_test:
            command.append("--self-test")
        result = child(command, pages.stdout, 30)
        if result.returncode:
            raise ValueError
        stage = "summary"
        output = summaries(result.stdout, expected)
        for item in output:
            print(json.dumps(dict(selfTest=args.self_test, **item), separators=(",", ":")))
        return 0 if all(item["state"] == "MATCH" for item in output) else 1
    except (Exception, KeyboardInterrupt):
        print(json.dumps(dict(state="ERROR", stage=stage)))
        return 2


if __name__ == "__main__":
    sys.exit(main())
