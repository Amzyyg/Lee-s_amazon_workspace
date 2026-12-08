"""Fixed Qinglong entry for the 072 category backfill. No ERP request, no deletion."""
import json
import os
import sys
from pathlib import Path

python = Path('/ql/data/yfn-new-private/venv/bin/python')
if not python.is_file():
    raise RuntimeError('VENV_MISSING')
if Path(sys.executable).absolute() != python.absolute():
    os.execv(str(python), [str(python), str(Path(__file__).resolve()), *sys.argv[1:]])
from backfill_sales_category import BackfillError, main

try:
    sys.exit(main())
except Exception as exc:
    print(json.dumps({'status': 'failed',
                      'error': str(exc) if isinstance(exc, BackfillError) else type(exc).__name__}))
    sys.exit(1)
