"""Qinglong entry; run all new collection modes in the isolated project venv."""
import os
from pathlib import Path
import sys

python = Path('/ql/data/yfn-new-private/venv/bin/python')
if not python.is_file():
    raise SystemExit('NEW_PROJECT_VENV_MISSING')
os.execv(str(python), [str(python), str(Path(__file__).with_name('collect.py')),
                       '--config', '/ql/data/yfn-new-private/collector.json', *sys.argv[1:]])
