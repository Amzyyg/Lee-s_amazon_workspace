"""Fixed Qinglong entry for the historical backfill CLI, no ERP call before the driver's own gates pass."""
import json
import os
from pathlib import Path
import sys


def main():
    python = Path('/ql/data/yfn-new-private/venv/bin/python')
    if not python.is_file():
        raise RuntimeError('NEW_PROJECT_VENV_MISSING')
    if Path(sys.executable).absolute() != python.absolute():
        os.execv(str(python), [str(python), '-B', str(Path(__file__).resolve()), *sys.argv[1:]])
    # The driver owns the only argument parser; this entry only pins the interpreter and the argument list.
    from raw_backfill import main as run_backfill
    return run_backfill(sys.argv[1:])


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        # Never print upstream bodies, SQL parameters, credentials or arbitrary exception messages.
        from raw_plan import PlanError
        error = str(exc) if isinstance(exc, PlanError) else type(exc).__name__
        print(json.dumps({'status': 'failed', 'error': error}), file=sys.stderr)
        sys.exit(1)
