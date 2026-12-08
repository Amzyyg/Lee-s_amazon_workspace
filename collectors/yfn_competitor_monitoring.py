"""Qinglong entry of the competitor-monitoring collector.

TWO local task definitions share this ONE file, the SAME collector code and the SAME immutable command shape:
  * daily cron entry (09:10 Asia/Shanghai): `yfn_new/yfn_competitor_monitoring.py`
    creates the snapshot work of every enabled watchlist and then collects it;
  * manual dispatch entry: `yfn_new/yfn_competitor_monitoring.py --manual`
    consumes only the pending manual requests of the scopes an operator explicitly submitted, and never creates
    scheduled work, so a one-off refresh can never start another scope's daily snapshot.
The flag is the only difference; without it the entry is the daily one. An unknown flag is refused by the parser
before any collection starts, so a typo can never silently run the daily pass.
"""
import argparse
import os
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="YFN competitor monitoring collection; authorized by its runtime file")
    parser.add_argument("--manual", action="store_true", default=False,
                        help="one-off entry: collect only pending manual requests, never create scheduled work")
    args = parser.parse_args()
    python = Path("/ql/data/yfn-new-private/venv/bin/python")
    if not python.is_file():
        raise RuntimeError("NEW_PROJECT_VENV_MISSING")
    # The flag is forwarded across the interpreter switch, so the re-executed entry keeps exactly the same mode.
    if Path(sys.executable).absolute() != python.absolute():
        os.execv(str(python), [str(python), "-B", str(Path(__file__).resolve()), *sys.argv[1:]])
    from competitor_monitoring import run
    return run(manual=bool(args.manual))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print("competitorMonitoring failed: " + type(exc).__name__, file=sys.stderr)
        sys.exit(1)
