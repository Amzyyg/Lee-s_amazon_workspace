"""Scheduled entry. Refuses execution before imports, credentials, database or network."""
import argparse
import json
import os
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser(description='YFN raw collector; disabled until separately authorized')
    parser.add_argument('--interface', required=True)
    parser.add_argument('--mode', choices=['initial', 'daily'], default='daily')
    parser.add_argument('--profile', choices=['phase', 'daily'], default='phase')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    runtime_name = 'daily_runtime.json' if args.profile == 'daily' else 'raw_runtime.json'
    runtime = json.loads((root / runtime_name).read_text(encoding='utf-8'))
    if runtime.get('execution_enabled') is not True:
        print(json.dumps({'status': 'blocked', 'reason': 'EXECUTION_NOT_AUTHORIZED', 'interface': args.interface}))
        return 2
    allowed = runtime.get('allowed_interfaces')
    if allowed is not None and args.interface not in allowed:
        print(json.dumps({'status': 'blocked', 'reason': 'INTERFACE_NOT_RELEASED', 'interface': args.interface}))
        return 2
    from raw_plan import load_contracts
    if args.interface != '001' and args.interface not in load_contracts():
        raise ValueError('UNKNOWN_INTERFACE')
    python = Path('/ql/data/yfn-new-private/venv/bin/python')
    if not python.is_file():
        raise RuntimeError('NEW_PROJECT_VENV_MISSING')
    if Path(sys.executable).absolute() != python.absolute():
        os.execv(str(python), [str(python), str(Path(__file__).resolve()), *sys.argv[1:]])
    from raw_collect import run
    run(args.interface, args.mode, runtime)
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        # Never print upstream bodies, SQL parameters, credentials or arbitrary exception messages.
        from raw_plan import PlanError
        error = str(exc) if isinstance(exc, PlanError) else type(exc).__name__
        print(json.dumps({'status': 'failed', 'error': error}), file=sys.stderr)
        sys.exit(1)
