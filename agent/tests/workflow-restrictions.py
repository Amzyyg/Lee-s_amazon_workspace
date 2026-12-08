"""Direct acceptance of the trusted built-in runner's six advertised restrictions; synthetic files only."""
import importlib.util
import os
from pathlib import Path
import socket
import subprocess
import sys

path = Path(__file__).resolve().parents[1] / 'resources' / 'workflows' / 'alexa-v1' / 'host.py'
spec = importlib.util.spec_from_file_location('workflow_host', path)
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)
root = Path(sys.argv[1]).resolve()
host.restrict(root)
assert (root / 'in' / 'input.txt').read_text() == 'allowed'
(root / 'out' / 'allowed.txt').write_text('allowed', encoding='utf-8')
checks = [
    lambda: (root.parent / 'outside.txt').read_text(),
    lambda: (root / 'in' / 'input.txt').write_text('blocked'),
    lambda: (root / 'out' / '..' / '..' / 'escape.txt').write_text('blocked'),
    lambda: socket.socket(),
    lambda: subprocess.run([sys.executable, '-c', 'print(1)']),
    lambda: (root / 'out' / 'oversize.txt').write_text('x' * (host.MAX_OUTPUT + 1)),
]
for check in checks:
    try:
        check()
    except (PermissionError, ValueError):
        pass
    else:
        raise AssertionError('advertised workflow boundary was not enforced')
print('6 boundaries passed')
