"""从定稿的技能入口生成可离线阅读的介绍页。"""
import argparse
from html import escape
from pathlib import Path
import re
from string import Template
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

SIGNATURE = '「观己 · 无界 · Lee」'
HEADINGS = ('什么时候用', '需要什么', '怎么做', '会得到什么', '验收样例')
VERSION = r'\d+\.\d+\.\d+'


def metadata(text):
    lines = text.splitlines()
    if lines[:1] != ['---'] or '---' not in lines[1:]:
        raise ValueError('SKILL.md:1 文件头需要两行分隔符')
    end = lines.index('---', 1)
    fields = {}
    for number, line in enumerate(lines[1:end], 2):
        key, sep, value = line.partition(':')
        if (not sep or key not in ('name', 'description') or key in fields
                or not value.strip() or SIGNATURE in line):
            raise ValueError(f'SKILL.md:{number} 文件头仅填写非空的 name 和 description，署名放页脚')
        fields[key] = value.strip()
    if set(fields) != {'name', 'description'}:
        raise ValueError('SKILL.md:1 文件头缺少 name 或 description')
    return fields, lines[end + 1:]


def newest_version(text):
    match = re.search(rf'^## ({VERSION})(?=\s|$)', text, re.MULTILINE)
    if not match:
        raise ValueError('CHANGELOG.md:1 缺少版本标题')
    return match[1]


def render_section(title, lines):
    content = [line.strip() for line in lines if line.strip()]
    if not content:
        raise ValueError(f'SKILL.md 缺少标题或内容：## {title}')
    tags = [f'<section><h2>{escape(title)}</h2>']
    in_list = False
    for line in content:
        item = re.match(r'^\d+\.\s+(.+)$', line)
        if item and not in_list:
            tags.append('<ol>')
        if in_list and not item:
            tags.append('</ol>')
        in_list = bool(item)
        tags.append(f'<li>{escape(item[1])}</li>' if item else f'<p>{escape(line)}</p>')
    if in_list:
        tags.append('</ol>')
    tags.append('</section>')
    return '\n'.join(tags)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('skill_dir', type=Path)
    root = parser.parse_args().skill_dir
    fields, body = metadata((root / 'SKILL.md').read_text(encoding='utf-8-sig'))
    sections = {}
    current = None
    for line in body:
        if line.startswith('## '):
            current = line[3:].strip()
            sections[current] = []
        elif current and line.strip() != SIGNATURE:
            sections[current].append(line)
    version = newest_version((root / 'CHANGELOG.md').read_text(encoding='utf-8-sig'))
    template = Path(__file__).resolve().parents[1] / 'assets/skill-one-pager-template.html'
    page = Template(template.read_text(encoding='utf-8')).substitute(
        name=escape(fields['name']), description=escape(fields['description']), version=escape(version),
        sections='\n'.join(render_section(title, sections.get(title, [])) for title in HEADINGS))
    (root / 'SKILL-ONE-PAGER.html').write_text(page, encoding='utf-8')
    print(f'PASS {root.name}/SKILL-ONE-PAGER.html {version}')


if __name__ == '__main__':
    main()
