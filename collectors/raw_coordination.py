"""Linux task coordination: endpoint locks, a short token-cache lock, no global queue."""
from contextlib import contextmanager
import hashlib
import re

from raw_plan import PlanError


def endpoint_key(account, endpoint):
    return hashlib.sha256((account + '\n' + endpoint).encode('utf-8')).hexdigest()


def tunnel_port(interface_id):
    if not re.fullmatch(r'\d{3}', interface_id) or not 1 <= int(interface_id) <= 999:
        raise PlanError('INVALID_INTERFACE_ID')
    return 16000 + int(interface_id)


@contextmanager
def file_lock(path, *, shared=False, wait=False):
    import fcntl  # Runtime is Qinglong/Linux. Tests inject a fake lock module.
    with path.open('a') as handle:
        flags = fcntl.LOCK_SH if shared else fcntl.LOCK_EX
        if not wait:
            flags |= fcntl.LOCK_NB
        try:
            fcntl.flock(handle, flags)
        except BlockingIOError:
            raise PlanError('INTERFACE_OR_PARENT_BUSY') from None
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)
