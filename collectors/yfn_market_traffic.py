"""Market traffic Qinglong entry. One capability per task, no other argument, no caller-chosen scope or window."""
import argparse
import json
import os
from pathlib import Path
import sys

CAPABILITIES = ('marketTraffic',)


def main():
    parser = argparse.ArgumentParser(description='YFN market traffic collection; authorized by its runtime file')
    parser.add_argument('--capability', required=True, choices=CAPABILITIES)
    # The capability argument exists only so the immutable task command states its own purpose; the pass cannot be
    # asked to collect another capability, and no project, site, keyword, week or provider is accepted from a caller.
    parser.parse_args()
    python = Path('/ql/data/yfn-new-private/venv/bin/python')
    if not python.is_file():
        raise RuntimeError('NEW_PROJECT_VENV_MISSING')
    if Path(sys.executable).absolute() != python.absolute():
        os.execv(str(python), [str(python), '-B', str(Path(__file__).resolve()), *sys.argv[1:]])
    from market_traffic import run
    return run()


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        # Never print upstream bodies, SQL parameters, credentials or arbitrary exception messages.
        from market_traffic import PlanError, sanitized_code
        error = str(exc) if isinstance(exc, PlanError) else sanitized_code(exc)
        print(json.dumps({'status': 'failed', 'error': error}), file=sys.stderr)
        sys.exit(1)
