#!/usr/bin/env python3
"""Offline local packager for the fixed agent-packages-20261226-r1 payload.

Usage (local only, never run by the author):
    python -B deploy/server-workbench/package-agent-20261226.py --source <40hex-candidate-tree>

Reads only frontend/dist, tmp/agent-b3-20261226/backend-publish and the explicit production
agent files. Writes tmp/agent-b3-20261226/payload.tar.gz and payload-manifest.json.
"""
from __future__ import annotations

import gzip
import hashlib
import io
import json
import os
import re
import stat
import sys
import tarfile
import xml.etree.ElementTree as ET
from pathlib import Path, PurePosixPath

RELEASE = 'agent-packages-20261226-r1'
MAX_FILES = 5000
MAX_FILE_BYTES = 100_000_000
MAX_TOTAL_BYTES = 512_000_000
FILE_ATTRIBUTE_REPARSE_POINT = 0x400
SOURCE_RE = re.compile(r'^[0-9a-fA-F]{40}$')
DLL_RE = re.compile(r'^[A-Za-z0-9_.-]+\.dll$')
STATICWEBASSETS_RE = re.compile(r'^[A-Za-z0-9_.-]*staticwebassets[A-Za-z0-9_.-]*\.json$')
SENSITIVE_JSON_KEY_RE = re.compile(r'(?i)(password|secret|api[_-]?key|token|connection|credential)')
CONNECTION_PASSWORD_RE = re.compile(rb'(?i)(?:Password|Pwd)\s*=\s*[^;\s\r\n]{4,}')
PRIVATE_KEY_MARKERS = (
    b'-----BEGIN PRIVATE KEY-----',
    b'-----BEGIN RSA PRIVATE KEY-----',
    b'-----BEGIN EC PRIVATE KEY-----',
    b'-----BEGIN OPENSSH PRIVATE KEY-----',
)

AGENT_FILES = (
    'agent/package.json',
    'agent/package-lock.json',
    'agent/catalog-batch2a.mjs',
    'agent/catalog-batch2b.mjs',
    'agent/catalog-queries.mjs',
    'agent/catalog.mjs',
    'agent/channel-routes.mjs',
    'agent/channel-store.mjs',
    'agent/mcp.mjs',
    'agent/model-catalog.mjs',
    'agent/pi.mjs',
    'agent/queries.mjs',
    'agent/report-document.mjs',
    'agent/runtime.mjs',
    'agent/server.mjs',
    'agent/session-files.mjs',
    'agent/settings.mjs',
    'agent/task-events.mjs',
    'agent/packages/handler.mjs',
    'agent/packages/report.mjs',
    'agent/packages/schema.mjs',
    'agent/packages/store.mjs',
    'agent/packages/examples/inventory-aging.json',
    'agent/packages/examples/order-time.json',
    'agent/research/document.mjs',
    'agent/research/handler.mjs',
    'agent/research/mcp-data.mjs',
    'agent/research/mcp-plan.mjs',
    'agent/research/metrics.mjs',
    'agent/research/narrative.mjs',
    'agent/research/sessions.mjs',
    'agent/research/snapshot.mjs',
    'agent/research/uk-snapshot.json',
    'agent/research/skills/category-research/SKILL.md',
    'agent/research/skills/specified-product-research/SKILL.md',
    'agent/voc/document.mjs',
    'agent/voc/handler.mjs',
    'agent/voc/label.mjs',
    'agent/voc/sessions.mjs',
)
AGENT_REQUIRED_ASSETS = {
    'agent/packages/examples/inventory-aging.json',
    'agent/packages/examples/order-time.json',
    'agent/research/skills/category-research/SKILL.md',
    'agent/research/skills/specified-product-research/SKILL.md',
    'agent/research/uk-snapshot.json',
}
BACKEND_REQUIRED = {
    'backend/Yfn.Workbench.Api.dll',
    'backend/Yfn.Workbench.Api.runtimeconfig.json',
    'backend/Yfn.Workbench.Api.deps.json',
    'backend/appsettings.json',
}
FRONTEND_EXTENSIONS = {
    '.html', '.js', '.mjs', '.css', '.json', '.txt', '.xml', '.webmanifest',
    '.ico', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif',
    '.woff', '.woff2', '.ttf', '.otf', '.eot', '.wasm',
    '.mp4', '.webm', '.mp3', '.wav', '.ogg',
}


class PackagingError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def fail(code: str) -> None:
    raise PackagingError(code)


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def is_reparse(info: os.stat_result) -> bool:
    return bool(getattr(info, 'st_file_attributes', 0) & FILE_ATTRIBUTE_REPARSE_POINT)


def forbidden_segment(segment: str) -> bool:
    lower = segment.lower()
    return (segment in ('', '.', '..') or '\\' in segment or lower == 'private' or lower == '.git'
            or lower == '.env' or lower.startswith('.env.') or lower == 'node_modules'
            or lower in ('.ds_store', 'thumbs.db'))


def lstat_plain(path: Path, code: str = 'UNSAFE_PATH') -> os.stat_result:
    try:
        info = path.lstat()
    except OSError:
        fail(code)
    if stat.S_ISLNK(info.st_mode) or is_reparse(info):
        fail('LINK_OR_REPARSE_REJECTED')
    return info


def ensure_plain_dir(path: Path, code: str = 'INPUT_DIRECTORY_MISSING') -> os.stat_result:
    info = lstat_plain(path, code)
    if not stat.S_ISDIR(info.st_mode):
        fail(code)
    return info


def ensure_plain_file(path: Path, code: str = 'FILE_MISSING') -> os.stat_result:
    info = lstat_plain(path, code)
    if not stat.S_ISREG(info.st_mode):
        fail('UNEXPECTED_FILE_TYPE')
    if info.st_nlink != 1:
        fail('HARDLINKED_FILE_REJECTED')
    return info


def resolve_explicit(root: Path, relative: str) -> Path:
    if '\\' in relative:
        fail('INVALID_RELATIVE_PATH')
    pure = PurePosixPath(relative)
    if pure.is_absolute() or not pure.parts or any(forbidden_segment(part) for part in pure.parts):
        fail('PATH_TRAVERSAL_OR_FORBIDDEN_PATH')
    current = root
    for index, part in enumerate(pure.parts):
        current = current / part
        info = lstat_plain(current, 'REQUIRED_FILE_MISSING')
        if index < len(pure.parts) - 1:
            if not stat.S_ISDIR(info.st_mode):
                fail('UNEXPECTED_FILE_TYPE')
        else:
            if not stat.S_ISREG(info.st_mode):
                fail('UNEXPECTED_FILE_TYPE')
            if info.st_nlink != 1:
                fail('HARDLINKED_FILE_REJECTED')
    return current


def scan_text_secrets(data: bytes) -> None:
    if any(marker in data for marker in PRIVATE_KEY_MARKERS) or CONNECTION_PASSWORD_RE.search(data):
        fail('SECRET_CONTENT_REJECTED')


def read_checked(path: Path, expected: os.stat_result | None = None, limit: int = MAX_FILE_BYTES) -> bytes:
    info = expected if expected is not None else ensure_plain_file(path)
    if info.st_size > limit:
        fail('FILE_TOO_LARGE')
    try:
        data = path.read_bytes()
    except OSError:
        fail('FILE_UNREADABLE')
    if len(data) != info.st_size:
        fail('FILE_CHANGED_WHILE_PACKAGING')
    scan_text_secrets(data)
    return data


def check_json_secrets(value: object) -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str) or SENSITIVE_JSON_KEY_RE.search(key):
                fail('SENSITIVE_CONFIG_REJECTED')
            check_json_secrets(item)
    elif isinstance(value, list):
        for item in value:
            check_json_secrets(item)
    elif isinstance(value, str):
        encoded = value.encode('utf-8')
        if any(marker in encoded for marker in PRIVATE_KEY_MARKERS) or CONNECTION_PASSWORD_RE.search(encoded):
            fail('SENSITIVE_CONFIG_REJECTED')


class PayloadBuilder:
    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}
        self.total_bytes = 0

    def add(self, relative: str, data: bytes) -> None:
        if relative in self.files:
            fail('DUPLICATE_ARCHIVE_PATH')
        if len(self.files) >= MAX_FILES:
            fail('TOO_MANY_FILES')
        if len(data) > MAX_FILE_BYTES:
            fail('FILE_TOO_LARGE')
        self.total_bytes += len(data)
        if self.total_bytes > MAX_TOTAL_BYTES:
            fail('PAYLOAD_TOO_LARGE')
        scan_text_secrets(data)
        self.files[relative] = data


def collect_agent(root: Path, builder: PayloadBuilder) -> None:
    resolve_fixed_dir(root, 'agent', 'AGENT_DIRECTORY_MISSING')
    for relative in AGENT_FILES:
        path = resolve_explicit(root, relative)
        info = ensure_plain_file(path, 'REQUIRED_AGENT_FILE_MISSING')
        data = read_checked(path, info)
        if data.startswith((b'MZ', b'\x7fELF')):
            fail('BINARY_OUTSIDE_PUBLISH')
        builder.add(relative, data)
    if not AGENT_REQUIRED_ASSETS.issubset(builder.files):
        fail('REQUIRED_AGENT_ASSET_MISSING')


def collect_frontend(root: Path, builder: PayloadBuilder) -> None:
    dist = resolve_fixed_dir(root, 'frontend/dist', 'FRONTEND_DIST_MISSING')
    for directory, dirnames, filenames in os.walk(dist, followlinks=False):
        base = Path(directory)
        dirnames.sort()
        filenames.sort()
        for name in dirnames + filenames:
            if forbidden_segment(name) or name.startswith('.'):
                fail('FORBIDDEN_FRONTEND_PATH')
            current = base / name
            info = lstat_plain(current, 'FRONTEND_PATH_CHANGED')
            if stat.S_ISLNK(info.st_mode) or is_reparse(info):
                fail('LINK_OR_REPARSE_REJECTED')
            if name in dirnames:
                if not stat.S_ISDIR(info.st_mode):
                    fail('UNEXPECTED_FILE_TYPE')
                continue
            if not stat.S_ISREG(info.st_mode):
                fail('UNEXPECTED_FILE_TYPE')
            if name.lower().endswith('.map'):
                fail('FRONTEND_SOURCE_MAP_REJECTED')
            if name.lower().endswith(('.dll', '.exe', '.so', '.dylib', '.node', '.pdb')):
                fail('BINARY_OUTSIDE_PUBLISH')
            if PurePosixPath(name).suffix.lower() not in FRONTEND_EXTENSIONS:
                fail('UNEXPECTED_FRONTEND_FILE')
            ensure_plain_file(current)
            data = read_checked(current, info)
            if data.startswith((b'MZ', b'\x7fELF')):
                fail('BINARY_OUTSIDE_PUBLISH')
            relative = PurePosixPath(current.relative_to(dist)).as_posix()
            builder.add('frontend/' + relative, data)
    if 'frontend/index.html' not in builder.files:
        fail('FRONTEND_INDEX_MISSING')


def validate_appsettings(data: bytes) -> None:
    try:
        parsed = json.loads(data.decode('utf-8-sig'))
    except (UnicodeDecodeError, json.JSONDecodeError):
        fail('INVALID_APPSETTINGS_JSON')
    if not isinstance(parsed, dict):
        fail('INVALID_APPSETTINGS_JSON')
    check_json_secrets(parsed)


def validate_web_config(data: bytes) -> None:
    try:
        text = data.decode('utf-8-sig')
        root = ET.fromstring(text)
    except (UnicodeDecodeError, ET.ParseError):
        fail('INVALID_WEB_CONFIG')
    if root.tag != 'configuration':
        fail('NON_NEUTRAL_WEB_CONFIG')
    node = root.find('.//aspNetCore')
    if node is None or node.attrib.get('processPath') != 'dotnet' or 'Yfn.Workbench.Api.dll' not in node.attrib.get('arguments', ''):
        fail('NON_NEUTRAL_WEB_CONFIG')
    if node.attrib.get('stdoutLogEnabled', 'false').lower() != 'false':
        fail('NON_NEUTRAL_WEB_CONFIG')


def validate_json_file(data: bytes, error_code: str) -> None:
    try:
        parsed = json.loads(data.decode('utf-8-sig'))
    except (UnicodeDecodeError, json.JSONDecodeError):
        fail(error_code)
    check_json_secrets(parsed)


def collect_backend(root: Path, builder: PayloadBuilder) -> None:
    publish = resolve_fixed_dir(root, 'tmp/agent-b3-20261226/backend-publish', 'BACKEND_PUBLISH_MISSING')
    for directory, dirnames, filenames in os.walk(publish, followlinks=False):
        base = Path(directory)
        dirnames.sort()
        filenames.sort()
        for name in dirnames + filenames:
            if forbidden_segment(name):
                fail('FORBIDDEN_BACKEND_PATH')
            current = base / name
            info = lstat_plain(current, 'BACKEND_PATH_CHANGED')
            if stat.S_ISLNK(info.st_mode) or is_reparse(info):
                fail('LINK_OR_REPARSE_REJECTED')
            if name in dirnames:
                if not stat.S_ISDIR(info.st_mode):
                    fail('UNEXPECTED_FILE_TYPE')
                continue
            if not stat.S_ISREG(info.st_mode):
                fail('UNEXPECTED_FILE_TYPE')
            lower = name.lower()
            if lower.endswith(('.pdb', '.xml')):
                continue
            relative_inside = PurePosixPath(current.relative_to(publish)).as_posix()
            if relative_inside == 'global.json':
                ensure_plain_file(current)
                data = read_checked(current, info)
                tracked = resolve_explicit(root, 'backend/global.json')
                tracked_info = ensure_plain_file(tracked, 'TRACKED_GLOBAL_JSON_MISSING')
                if data != read_checked(tracked, tracked_info):
                    fail('UNEXPECTED_BACKEND_FILE')
                continue
            if name == 'appsettings.json':
                if relative_inside != 'appsettings.json':
                    fail('UNEXPECTED_BACKEND_FILE')
                ensure_plain_file(current)
                data = read_checked(current, info)
                validate_appsettings(data)
            elif DLL_RE.fullmatch(name) or name.endswith('.runtimeconfig.json') or name.endswith('.deps.json'):
                ensure_plain_file(current)
                data = read_checked(current, info)
                if name.endswith(('.runtimeconfig.json', '.deps.json')):
                    try:
                        json.loads(data.decode('utf-8-sig'))
                    except (UnicodeDecodeError, json.JSONDecodeError):
                        fail('INVALID_BACKEND_JSON')
            elif STATICWEBASSETS_RE.fullmatch(name):
                ensure_plain_file(current)
                data = read_checked(current, info)
                validate_json_file(data, 'INVALID_STATICWEBASSETS_JSON')
            elif name == 'web.config':
                if relative_inside != 'web.config':
                    fail('UNEXPECTED_BACKEND_FILE')
                ensure_plain_file(current)
                data = read_checked(current, info)
                validate_web_config(data)
            else:
                fail('UNEXPECTED_BACKEND_FILE')
            builder.add('backend/' + relative_inside, data)
    if not BACKEND_REQUIRED.issubset(builder.files):
        fail('REQUIRED_BACKEND_ASSET_MISSING')


def resolve_fixed_dir(root: Path, relative: str, code: str) -> Path:
    pure = PurePosixPath(relative)
    if pure.is_absolute() or any(forbidden_segment(part) for part in pure.parts):
        fail('PATH_TRAVERSAL_OR_FORBIDDEN_PATH')
    current = root
    for part in pure.parts:
        current = current / part
        info = lstat_plain(current, code)
        if not stat.S_ISDIR(info.st_mode):
            fail(code)
    return current


def build_manifest(source: str, files: dict[str, bytes]) -> tuple[dict, bytes]:
    entries: dict[str, dict[str, object]] = {}
    for relative in sorted(files):
        data = files[relative]
        entries[relative] = {'sha256': sha256_hex(data), 'bytes': len(data)}
    manifest = {'release': RELEASE, 'source': source, 'files': entries}
    manifest_bytes = (json.dumps(manifest, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
    if len(manifest_bytes) > 20_000_000:
        fail('MANIFEST_TOO_LARGE')
    return manifest, manifest_bytes


def tar_info(name: str, size: int) -> tarfile.TarInfo:
    info = tarfile.TarInfo(name)
    info.size = size
    info.mtime = 0
    info.mode = 0o644
    info.type = tarfile.REGTYPE
    info.uid = 0
    info.gid = 0
    info.uname = ''
    info.gname = ''
    return info


def write_archive(path: Path, files: dict[str, bytes], manifest_bytes: bytes) -> None:
    ordered = [(relative, files[relative]) for relative in sorted(files)]
    ordered.append(('payload-manifest.json', manifest_bytes))
    created = False
    success = False
    try:
        try:
            raw = path.open('xb')
        except FileExistsError:
            fail('OUTPUT_ALREADY_EXISTS')
        except OSError:
            fail('ARCHIVE_WRITE_FAILED')
        created = True
        try:
            with raw:
                with gzip.GzipFile(filename='', mode='wb', compresslevel=9, fileobj=raw, mtime=0) as gz:
                    with tarfile.open(fileobj=gz, mode='w', format=tarfile.PAX_FORMAT) as tar:
                        for relative, data in ordered:
                            tar.addfile(tar_info(relative, len(data)), io.BytesIO(data))
            success = True
        except (OSError, tarfile.TarError):
            fail('ARCHIVE_WRITE_FAILED')
    finally:
        if created and not success:
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass


def verify_archive(path: Path, files: dict[str, bytes], manifest_bytes: bytes) -> None:
    expected = {relative: {'sha256': sha256_hex(data), 'bytes': len(data)} for relative, data in files.items()}
    expected['payload-manifest.json'] = {'sha256': sha256_hex(manifest_bytes), 'bytes': len(manifest_bytes)}
    seen: set[str] = set()
    total = 0
    try:
        with tarfile.open(path, mode='r:gz') as tar:
            members = tar.getmembers()
            if len(members) != len(expected) or len(members) > MAX_FILES + 1:
                fail('ARCHIVE_MEMBER_COUNT_MISMATCH')
            for entry in members:
                name = entry.name
                if name not in expected or name in seen:
                    fail('ARCHIVE_MEMBER_UNEXPECTED')
                if entry.type not in (tarfile.REGTYPE, tarfile.AREGTYPE) or not entry.isfile():
                    fail('ARCHIVE_MEMBER_TYPE_INVALID')
                if entry.size != expected[name]['bytes']:
                    fail('ARCHIVE_MEMBER_SIZE_MISMATCH')
                stream = tar.extractfile(entry)
                if stream is None:
                    fail('ARCHIVE_MEMBER_UNREADABLE')
                data = stream.read()
                total += len(data)
                if total > MAX_TOTAL_BYTES + len(manifest_bytes):
                    fail('PAYLOAD_TOO_LARGE')
                if len(data) != entry.size or sha256_hex(data) != expected[name]['sha256']:
                    fail('ARCHIVE_MEMBER_DIGEST_MISMATCH')
                if name == 'payload-manifest.json' and data != manifest_bytes:
                    fail('ARCHIVE_MANIFEST_MISMATCH')
                seen.add(name)
    except tarfile.TarError:
        fail('ARCHIVE_INVALID')
    if seen != set(expected):
        fail('ARCHIVE_MEMBER_COUNT_MISMATCH')


def write_manifest_copy(path: Path, manifest_bytes: bytes) -> None:
    created = False
    success = False
    try:
        try:
            stream = path.open('xb')
        except FileExistsError:
            fail('OUTPUT_ALREADY_EXISTS')
        except OSError:
            fail('MANIFEST_WRITE_FAILED')
        created = True
        try:
            with stream:
                stream.write(manifest_bytes)
            success = True
        except OSError:
            fail('MANIFEST_WRITE_FAILED')
    finally:
        if created and not success:
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass


def sha256_file(path: Path) -> tuple[str, int]:
    digest = hashlib.sha256()
    size = 0
    try:
        with path.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(chunk)
                size += len(chunk)
    except OSError:
        fail('ARCHIVE_READ_FAILED')
    return digest.hexdigest(), size


USAGE = 'python -B deploy/server-workbench/package-agent-20261226.py --source <40hex-candidate-tree>'


def parse_args(argv: list[str]) -> str:
    source = None
    index = 0
    while index < len(argv):
        arg = argv[index]
        if arg == '--source':
            if source is not None or index + 1 >= len(argv):
                fail('INVALID_ARGUMENTS')
            source = argv[index + 1]
            index += 2
        elif arg.startswith('--source='):
            if source is not None:
                fail('INVALID_ARGUMENTS')
            source = arg.split('=', 1)[1]
            index += 1
        else:
            fail('INVALID_ARGUMENTS')
    if source is None or not SOURCE_RE.fullmatch(source):
        fail('INVALID_SOURCE')
    return source.lower()


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if args in (['-h'], ['--help']):
        print(USAGE)
        return 0
    source = parse_args(args)
    root = Path(__file__).resolve().parents[2]
    out_dir = resolve_fixed_dir(root, 'tmp/agent-b3-20261226', 'OUTPUT_DIRECTORY_MISSING')
    archive_path = out_dir / 'payload.tar.gz'
    manifest_path = out_dir / 'payload-manifest.json'
    if os.path.lexists(archive_path) or os.path.lexists(manifest_path):
        fail('OUTPUT_ALREADY_EXISTS')
    builder = PayloadBuilder()
    collect_backend(root, builder)
    collect_frontend(root, builder)
    collect_agent(root, builder)
    _, manifest_bytes = build_manifest(source, builder.files)
    write_archive(archive_path, builder.files, manifest_bytes)
    manifest_created = False
    try:
        verify_archive(archive_path, builder.files, manifest_bytes)
        write_manifest_copy(manifest_path, manifest_bytes)
        manifest_created = True
        archive_sha, archive_bytes = sha256_file(archive_path)
        if archive_bytes != archive_path.stat().st_size:
            fail('ARCHIVE_SIZE_CHANGED')
        summary = {
            'ok': True,
            'release': RELEASE,
            'source': source,
            'fileCount': len(builder.files),
            'archiveBytes': archive_bytes,
            'archiveSha256': archive_sha,
            'manifestSha256': sha256_hex(manifest_bytes),
        }
        print(json.dumps(summary, ensure_ascii=False, separators=(',', ':'), sort_keys=True))
        return 0
    except Exception:
        if manifest_created:
            try:
                manifest_path.unlink(missing_ok=True)
            except OSError:
                pass
        try:
            archive_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except PackagingError as exc:
        print(exc.code, file=sys.stderr)
        raise SystemExit(1)
    except Exception:
        print('PACKAGING_FAILED', file=sys.stderr)
        raise SystemExit(1)
