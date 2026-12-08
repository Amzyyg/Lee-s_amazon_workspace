"""Fixed Qinglong entry. One capability per task, no other argument, no caller-chosen window."""
import argparse
import json
import os
from pathlib import Path
import sys

CAPABILITIES = ('recentTwoDayAdsSales', 'todaySpSales', 'salesYesterdayToday')


def main():
    parser = argparse.ArgumentParser(description='YFN fixed-window collection; authorized by its runtime file')
    parser.add_argument('--capability', required=True, choices=CAPABILITIES)
    args = parser.parse_args()
    python = Path('/ql/data/yfn-new-private/venv/bin/python')
    if not python.is_file():
        raise RuntimeError('NEW_PROJECT_VENV_MISSING')
    if Path(sys.executable).absolute() != python.absolute():
        os.execv(str(python), [str(python), '-B', str(Path(__file__).resolve()), *sys.argv[1:]])
    from fixed_window import run
    return run(args.capability)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        # Never print upstream bodies, SQL parameters, credentials or arbitrary exception messages.
        from raw_plan import PlanError
        error = str(exc) if isinstance(exc, PlanError) else type(exc).__name__
        print(json.dumps({'status': 'failed', 'error': error}), file=sys.stderr)
        sys.exit(1)
