"""Fixed remote helper: atomically install the translation-only key snapshot inside the Qinglong container.

Deployed to /ql/data/scripts/yfn_new/translation_sync.py and executed only through the fixed SSH transport as

    sudo -n docker exec -i yfn-qinglong /ql/data/yfn-new-private/venv/bin/python \
        /ql/data/scripts/yfn_new/translation_sync.py

It reads ONE JSON object from stdin (never from argv, never from the environment), validates it strictly, serializes
installs with an exclusive lock file, refuses to move the fixed snapshot backwards, writes
/ql/data/yfn-new-private/translation-keys.json atomically with mode 0600, re-reads the file and compares the FULL
snapshot, and prints ONLY {"revision": "...", "count": N} to stdout. No key material, no path and no provider URL is ever
printed, logged or returned in an error: failures print {"error": "<CODE>"} to stderr and exit non-zero, which leaves the
durable revision pending so the worker pauses.

Revision safety: the durable revision only grows, so a lower numeric revision than the installed snapshot is refused
(REVISION_STALE) instead of overwriting newer keys; the same revision must describe exactly the installed snapshot
(REVISION_CONFLICT otherwise) so a second, differently written payload can never win silently.

Standard library only. This file is NOT the worker; it only installs the snapshot the worker reloads before every
provider request.
"""
import contextlib
import json
import os
import re
import stat
import sys
import tempfile
from pathlib import Path

MAX_INPUT_BYTES = 1024 * 1024
PRIVATE_DIR = Path('/ql/data/yfn-new-private')
SNAPSHOT_PATH = PRIVATE_DIR / 'translation-keys.json'
SNAPSHOT_LOCK_PATH = PRIVATE_DIR / '.translation-keys.lock'
TARGET_LANGUAGE = 'zh-CN'
SNAPSHOT_VERSION = 1
REVISION = re.compile(r'^rev_[0-9]{1,12}$')
BASE_URL = re.compile(r'^https://[^\s?#]+$')
KEY_FIELDS = ('id', 'channel', 'baseUrl', 'model', 'secret', 'enabled', 'priority')


class HelperError(Exception):
    pass


def _require(condition, code):
    if not condition:
        raise HelperError(code)


def revision_number(revision):
    return int(revision.split('_', 1)[1])


def _normalize_payload(payload):
    """The one canonical snapshot shape used for the incoming payload and for the installed file."""
    _require(isinstance(payload, dict), 'PAYLOAD_INVALID')
    # The incoming transport payload carries no version (it is added here); an installed snapshot must carry version 1.
    _require(payload.get('version', SNAPSHOT_VERSION) == SNAPSHOT_VERSION, 'PAYLOAD_INVALID')
    revision = payload.get('revision')
    _require(isinstance(revision, str) and REVISION.match(revision), 'PAYLOAD_INVALID')
    _require(payload.get('targetLanguage') == TARGET_LANGUAGE, 'PAYLOAD_INVALID')
    keys = payload.get('keys')
    _require(isinstance(keys, list) and len(keys) <= 100, 'PAYLOAD_INVALID')
    seen = set()
    normalized = []
    for key in keys:
        _require(isinstance(key, dict) and set(key) == set(KEY_FIELDS), 'PAYLOAD_INVALID')
        identifier = key.get('id')
        _require(isinstance(identifier, str) and 0 < len(identifier) <= 64 and identifier not in seen,
                 'PAYLOAD_INVALID')
        seen.add(identifier)
        _require(isinstance(key.get('channel'), str) and 0 < len(key['channel']) <= 100, 'PAYLOAD_INVALID')
        _require(isinstance(key.get('model'), str) and 0 < len(key['model']) <= 200, 'PAYLOAD_INVALID')
        _require(isinstance(key.get('baseUrl'), str) and BASE_URL.match(key['baseUrl']), 'PAYLOAD_INVALID')
        secret = key.get('secret')
        _require(isinstance(secret, str) and 8 <= len(secret) <= 4096, 'PAYLOAD_INVALID')
        _require(isinstance(key.get('enabled'), bool), 'PAYLOAD_INVALID')
        priority = key.get('priority')
        _require(isinstance(priority, int) and not isinstance(priority, bool) and 1 <= priority <= 10000,
                 'PAYLOAD_INVALID')
        normalized.append({
            'id': identifier,
            'channel': key['channel'],
            'baseUrl': key['baseUrl'],
            'model': key['model'],
            'secret': secret,
            'enabled': key['enabled'],
            'priority': priority,
        })
    return {'version': SNAPSHOT_VERSION, 'revision': revision, 'targetLanguage': TARGET_LANGUAGE, 'keys': normalized}


def parse(payload_text):
    _require(len(payload_text) <= MAX_INPUT_BYTES, 'PAYLOAD_TOO_LARGE')
    try:
        payload = json.loads(payload_text)
    except ValueError:
        raise HelperError('PAYLOAD_INVALID') from None
    return _normalize_payload(payload)


def read_installed():
    """The current installed snapshot in canonical form, or None when absent/unreadable/invalid."""
    try:
        payload = json.loads(SNAPSHOT_PATH.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    try:
        return _normalize_payload(payload)
    except HelperError:
        return None


def _owner_only(path):
    """Owner-only mode is enforced where POSIX modes exist (the Qinglong container); the offline check may run elsewhere."""
    if os.name != 'posix':
        return True
    return stat.S_IMODE(path.stat().st_mode) & 0o077 == 0


def check_directory():
    _require(PRIVATE_DIR.is_dir(), 'PRIVATE_DIR_MISSING')
    _require(_owner_only(PRIVATE_DIR), 'PRIVATE_DIR_INSECURE')
    _require(os.name != 'posix' or PRIVATE_DIR.stat().st_uid == os.getuid(), 'PRIVATE_DIR_OWNER_MISMATCH')


@contextlib.contextmanager
def snapshot_lock():
    """Serialize the fixed snapshot across concurrent executions.

    flock is released by the kernel when the helper dies, so a killed install can never leave a stale lock behind. The
    module is POSIX-only in deployment (the Qinglong container); hosts without fcntl (offline check scripts) simply run
    the section unserialized, which does not affect their assertions.
    """
    try:
        import fcntl
    except ImportError:
        yield
        return
    descriptor = os.open(str(SNAPSHOT_LOCK_PATH), os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        yield
    finally:
        try:
            fcntl.flock(descriptor, fcntl.LOCK_UN)
        finally:
            os.close(descriptor)


def write_atomic(snapshot):
    data = json.dumps(snapshot, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')
    descriptor, temporary = tempfile.mkstemp(prefix='.translation-keys.', suffix='.tmp', dir=str(PRIVATE_DIR))
    try:
        if hasattr(os, 'fchmod'):
            os.fchmod(descriptor, 0o600)
        with os.fdopen(descriptor, 'wb') as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, SNAPSHOT_PATH)
        os.chmod(SNAPSHOT_PATH, 0o600)
        if os.name == 'posix':
            directory = os.open(str(PRIVATE_DIR), os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
    finally:
        if os.path.exists(temporary):
            try:
                os.unlink(temporary)
            except OSError:
                pass


def verify(snapshot):
    """The installed file must be exactly the acknowledged snapshot, readable and owner-only."""
    _require(_owner_only(SNAPSHOT_PATH), 'SNAPSHOT_INSECURE')
    try:
        installed = json.loads(SNAPSHOT_PATH.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        raise HelperError('SNAPSHOT_UNREADABLE') from None
    _require(isinstance(installed, dict), 'SNAPSHOT_UNREADABLE')
    _require(installed == snapshot, 'SNAPSHOT_CONFLICT')


def install(payload_text):
    snapshot = parse(payload_text)
    check_directory()
    with snapshot_lock():
        existing = read_installed()
        if existing is not None:
            incoming = revision_number(snapshot['revision'])
            current = revision_number(existing['revision'])
            _require(incoming >= current, 'REVISION_STALE')
            _require(incoming != current or existing == snapshot, 'REVISION_CONFLICT')
        # The same revision with identical content is already installed: acknowledge it without rewriting the file.
        if existing != snapshot:
            write_atomic(snapshot)
        verify(snapshot)
    return snapshot


def main():
    payload_text = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    snapshot = install(payload_text.decode('utf-8', 'strict'))
    sys.stdout.write(json.dumps({'revision': snapshot['revision'], 'count': len(snapshot['keys'])}) + '\n')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except HelperError as error:
        sys.stderr.write(json.dumps({'error': str(error)}) + '\n')
        sys.exit(1)
    except (OSError, UnicodeError):
        # No path, key or payload content leaves the helper in an error.
        sys.stderr.write(json.dumps({'error': 'SNAPSHOT_WRITE_FAILED'}) + '\n')
        sys.exit(1)
    except Exception:
        sys.stderr.write(json.dumps({'error': 'HELPER_FAILED'}) + '\n')
        sys.exit(1)
