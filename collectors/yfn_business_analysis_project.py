"""Fixed Qinglong entry for projecting already-captured 063 finance slices, no ERP request."""
import os
from pathlib import Path
import sys

python=Path('/ql/data/yfn-new-private/venv/bin/python')
if not python.is_file():
    raise RuntimeError('VENV_MISSING')
if Path(sys.executable).absolute()!=python.absolute():
    os.execv(str(python),[str(python),str(Path(__file__).resolve()),*sys.argv[1:]])
from business_analysis_project import main
from raw_plan import PlanError
import json
try:
    sys.exit(main())
except Exception as exc:
    print(json.dumps({'status':'failed','error':str(exc) if isinstance(exc,PlanError) else type(exc).__name__}))
    sys.exit(1)
