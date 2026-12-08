"""Qinglong entry of the background zh-CN translation worker.

One fixed command, one cron expression, one collector:

    task command : yfn_new/yfn_translation.py
    cron         : */10 * * * *   (Asia/Shanghai; the schedule is enabled only after a verified configuration sync)

The manual endpoint POST /api/translations/automation/run dispatches this same command, so a scheduled pass and a manual
pass are the same full cache-miss pass and the worker's own run lock prevents a duplicate run. The entry takes no flag: an
unexpected argument is refused before anything is read or sent.
"""
import os
import sys
from pathlib import Path


def main():
    if sys.argv[1:]:
        raise RuntimeError('INVALID_ENTRY_FLAG')
    python = Path('/ql/data/yfn-new-private/venv/bin/python')
    if not python.is_file():
        raise RuntimeError('NEW_PROJECT_VENV_MISSING')
    if Path(sys.executable).absolute() != python.absolute():
        os.execv(str(python), [str(python), '-B', str(Path(__file__).resolve()), *sys.argv[1:]])
    from translation_automation import run
    return run()


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        # Only the exception type is printed: no key, endpoint, payload or provider body can reach the task log.
        print('translationAutomation failed: ' + type(exc).__name__, file=sys.stderr)
        sys.exit(1)
