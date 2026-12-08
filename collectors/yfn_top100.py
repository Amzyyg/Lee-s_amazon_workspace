"""Top100 Qinglong entry. One capability per task, no caller-chosen scope, category or provider.

TWO local task definitions share this ONE file, the SAME collector code and the SAME immutable command shape:
  * manual dispatch entry: `yfn_top100.py --capability top100`
    consumes only the pending MANUAL queue of this capability and never creates scheduled work;
  * daily cron entry (09:00 Asia/Shanghai): `yfn_top100.py --capability top100 --scheduled`
    first creates the due daily work of every active configuration, then processes every pending scope.
The flag is the only difference; without it the pass is manual, which is the safe default.
"""
import argparse
import json
import os
from pathlib import Path
import sys

CAPABILITIES = ('top100',)


def main():
    parser = argparse.ArgumentParser(description='YFN Top100 collection; authorized by its runtime file')
    parser.add_argument('--capability', required=True, choices=CAPABILITIES)
    # Scheduled mode creates the daily work of every active configuration; the manual default never does. The flag
    # cannot name a project, site, category, provider or date, so the task still cannot collect another scope.
    parser.add_argument('--scheduled', action='store_true', default=False,
                        help='daily cron entry: create due work for all active configurations, then collect it')
    args = parser.parse_args()
    python = Path('/ql/data/yfn-new-private/venv/bin/python')
    if not python.is_file():
        raise RuntimeError('NEW_PROJECT_VENV_MISSING')
    if Path(sys.executable).absolute() != python.absolute():
        os.execv(str(python), [str(python), '-B', str(Path(__file__).resolve()), *sys.argv[1:]])
    from top100 import run
    return run(scheduled=bool(args.scheduled))


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        # Never print upstream bodies, SQL parameters, credentials or arbitrary exception messages.
        from top100 import PlanError, sanitized_code
        error = str(exc) if isinstance(exc, PlanError) else sanitized_code(exc)
        print(json.dumps({'status': 'failed', 'error': error}), file=sys.stderr)
        sys.exit(1)
