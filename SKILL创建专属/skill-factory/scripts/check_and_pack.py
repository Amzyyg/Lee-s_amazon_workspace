"""检查技能文件，可选生成并复查分发包。"""
import argparse
from io import BytesIO
from pathlib import Path, PurePosixPath
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile, is_zipfile

sys.dont_write_bytecode = True

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
from render_one_pager import SIGNATURE, VERSION, metadata, newest_version

PATTERNS = {
    'path': re.compile(r'''(?i)\b[A-Z]:[\\/]|\\\\[\w.-]+\\|(?:^|[\s"'`(=：])(?:~[/\\]|/(?![/*])(?=[\w.-]))|file://'''),  # check-ignore[path] 检测本机路径的表达式
    'link': re.compile(r'''(?i)(?:https?|ftp)://|\bwww\.[\w-]+\.|(?:href|src)\s*=\s*["']//'''),
    'secret': re.compile(r'''(?i)-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[\w]{20,}|sk-[\w-]{16,})|\b(?:api[_-]?key|password|token|secret)\s*["']?\s*[:=]\s*["']?[\w/+.-]{8,}'''),  # check-ignore[secret] 检测密钥的表达式
    'host': re.compile(r'(?i)\b(?:mcp__[\w_]+|exec_command|apply_patch|multi_tool_use|TodoWrite|WebFetch|EditFile|read_file|write_file)\b'),  # check-ignore[host] 检测宿主工具的词表
}
LABELS = {'empty': '空文件', 'env': '环境文件', 'path': '本机路径', 'link': '外链',
          'secret': '密钥', 'host': '宿主工具', 'zip': '压缩包条目'}


def excluded(name):
    parts = PurePosixPath(name.replace('\\', '/')).parts
    return any(p.startswith('.') or p == '__pycache__' for p in parts) or name.lower().endswith('.zip')


def scan(name, data, findings, location=None):
    label = location or name
    parts = PurePosixPath(name.replace('\\', '/')).parts
    if any(p.lower().startswith('.env') for p in parts):
        findings['env'].append(f'{label}:1')
    if not data:
        findings['empty'].append(f'{label}:1')
    if PATTERNS['path'].search(name) or '..' in parts:
        findings['path'].append(f'{label}:1')
    if name.lower().endswith('.zip') or data.startswith(b'PK\x03\x04'):
        stream = BytesIO(data)
        if not is_zipfile(stream):
            findings['zip'].append(f'{label}:1')
            return
        with ZipFile(stream) as archive:
            for entry in archive.infolist():
                if not entry.is_dir():
                    scan(entry.filename, archive.read(entry), findings, f'{label}!{entry.filename}')
        return
    for number, line in enumerate(data.decode('utf-8-sig', errors='replace').splitlines(), 1):
        for rule, pattern in PATTERNS.items():
            if pattern.search(line):
                where = f'{label}:{number}'
                if re.search(rf'check-ignore\[{rule}\]\s+\S+', line):
                    print(f'REVIEW {where} {LABELS[rule]}')
                else:
                    findings[rule].append(where)


def report(label, where, ok):
    print(f'{"PASS" if ok else "FAIL"} {where} {label}')
    return ok


def scan_files(files, origin):
    findings = {rule: [] for rule in LABELS}
    for name, data in files.items():
        scan(name, data, findings)
    for rule, places in findings.items():
        for where in places or [origin]:
            report(LABELS[rule], where, not places)
    return not any(findings.values())


def check_documents(files):
    names = ('SKILL.md', '使用说明.md', 'SKILL-ONE-PAGER.html')
    docs = {name: files.get(name, b'').decode('utf-8-sig').replace('\r\n', '\n') for name in (*names, 'CHANGELOG.md')}
    ok = True
    try:
        metadata(docs['SKILL.md'])
    except ValueError as error:
        ok = report('文件头', str(error), False)
    else:
        report('文件头', 'SKILL.md:1', True)
    version = ''
    try:
        version = newest_version(docs['CHANGELOG.md'])
    except ValueError as error:
        ok = report('基准版本', str(error), False)
    else:
        line = next(i for i, s in enumerate(docs['CHANGELOG.md'].splitlines(), 1) if s.startswith('## ' + version))
        report('基准版本 ' + version, f'CHANGELOG.md:{line}', True)
    for name in names:
        text = docs[name].rstrip()
        html = name.endswith('.html')
        footer = (re.search(r'<footer>\s*' + re.escape(SIGNATURE) + r'\s*</footer>\s*</body>\s*</html>$', text)
                  if html else text.splitlines()[-1:] == [SIGNATURE])
        line = max(1, text[:text.rfind(SIGNATURE)].count('\n') + 1 if footer else len(text.splitlines()))
        ok &= report('页脚署名', f'{name}:{line}', bool(footer))
        pattern = rf'>版本：({VERSION})<' if html else rf'^版本：({VERSION})$'
        matches = list(re.finditer(pattern, text, re.MULTILINE))
        line = text[:matches[0].start()].count('\n') + 1 if matches else 1
        ok &= report('版本一致', f'{name}:{line}', len(matches) == 1 and matches[0][1] == version)
    return ok


def check_factory(files):
    lines = 0
    for data in files.values():
        try:
            lines += len(data.decode('utf-8-sig').splitlines())
        except UnicodeDecodeError:
            continue
    size = sum(map(len, files.values()))
    ok = report(f'文本 {lines}/1100 行', 'SKILL.md:1', lines <= 1100)
    ok &= report(f'目录 {size}/120000 字节', 'SKILL.md:1', size <= 120000)
    length = len(files.get('SKILL.md', b'').splitlines())
    ok &= report(f'入口 {length}/200 行', 'SKILL.md:1', length <= 200)
    name = 'references/type-cards.md'
    cards = files.get(name, b'').decode('utf-8-sig').replace('\r\n', '\n')
    sections = list(re.finditer(r'^## (.+)$', cards, re.MULTILINE))
    ok &= report('四类卡片', f'{name}:1', {m[1] for m in sections} == {'业务', '工具', '流程', '知识'} and len(sections) == 4)
    for i, heading in enumerate(sections):
        end = sections[i + 1].start() if i + 1 < len(sections) else len(cards)
        tips = re.search(r'^心得：\s*\n(.*?)^典型验收样例：', cards[heading.end():end], re.MULTILINE | re.DOTALL)
        count = len(re.findall(r'^\s*(?:[-*+] |\d+[.)] )', tips[1], re.MULTILINE)) if tips else 0
        line = cards[:heading.start()].count('\n') + 1
        ok &= report(f'{heading[1]}心得 {count}/5 条', f'{name}:{line}', tips is not None and count <= 5)
    return ok


def pack(root, files):
    target = root.parent / (root.name + '.zip')
    with ZipFile(target, 'w', ZIP_DEFLATED) as archive:
        for name, data in files.items():
            if not excluded(name):
                archive.writestr(f'{root.name}/{name}', data)
    with ZipFile(target) as archive:
        entries = {item.filename: archive.read(item) for item in archive.infolist()}
    ok = report('分发包条目', f'{target.name}:1', not any(excluded(name) for name in entries))
    ok &= scan_files(entries, f'{target.name}:1')
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('skill_dir', type=Path)
    parser.add_argument('--self', action='store_true')
    parser.add_argument('--pack', action='store_true')
    args = parser.parse_args()
    root = args.skill_dir.resolve()
    files = {path.relative_to(root).as_posix(): path.read_bytes()
             for path in sorted(root.rglob('*')) if path.is_file()}
    ok = scan_files(files, 'SKILL.md:1')
    ok &= check_documents(files)
    if args.self:
        ok &= check_factory(files)
    if ok and args.pack:
        ok &= pack(root, files)
    report('检查完成', f'{root.name}/SKILL.md:1', ok)
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
