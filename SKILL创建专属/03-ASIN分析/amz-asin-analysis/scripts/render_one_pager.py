"""Render both formats from one validated business judgment and one facts document."""
import argparse
import json
from html import escape
from pathlib import Path
import re

from data import ROOT, VERSION, json_text, preflight, write_outputs
from engine import STAGES, scope_id
from finance import display
from tables import report


def cell(x):
    if x is None: return '拿不到'
    if isinstance(x,float): return display(x)
    return str(x)


def safe(x):
    return escape(cell(x))


def markdown(x):
    return re.sub(r'([\\|*#_\[\]~])',r'\\\1',safe(x)).replace('\n','<br>')


def paint(block, html):
    encode=safe if html else markdown
    if isinstance(block,str):
        return '<p>'+encode(block)+'</p>' if html else encode(block)+'\n'
    if 'blocks' in block:
        title=encode(block['title'])
        inner=('\n' if html else '\n\n').join(paint(x,html) for x in block['blocks'])
        cls=' class="reference"' if block.get('gray') else ''
        if html:
            return f'<details{cls}><summary>{title}</summary>{inner}</details>'
        if block['title'].startswith('已停'):
            return f'<details><summary>{title}</summary>\n\n{inner}\n\n</details>'
        return f'**{title}**\n\n{inner}\n'
    columns,rows=block['columns'],block['rows']
    if html:
        head=''.join('<th>'+safe(c)+'</th>' for c in columns)
        def row(values):
            cells=[]
            for i,v in enumerate(values):
                primary, separator, extra=safe(v).partition('\n')
                value=primary+('<br><small>'+extra+'</small>' if separator else '')
                if '标识' in columns[i] and v:
                    value='<span class="tag">'+value+'</span>'
                cells.append('<td>'+value+'</td>')
            return '<tr>'+''.join(cells)+'</tr>'
        body=''.join(row(values) for values in rows) or f'<tr><td colspan="{len(columns)}">无可列记录</td></tr>'
        return '<div class="scroll"><table><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div>'
    def line(values): return '| '+' | '.join(markdown(v) for v in values)+' |'
    return '\n'.join([line(columns),line(['---']*len(columns)),*(line(v) for v in rows)])+'\n'+('' if rows else '\n无可列记录\n')


def render(facts,j):
    scope=facts['scope']
    if facts['schema_version']!=VERSION or j.get('scope')!=scope:
        raise ValueError('Judgment and facts must have the same scope')
    stage=j.get('stage')
    if stage not in facts['scenarios'] or facts['requested_stage'] not in (stage,None):
        raise ValueError('Season differs from supplied stage')
    for k in ('conclusion','season_reason','warning'):
        if k=='warning' and not j.get(k): continue
        if not isinstance(j.get(k),str) or not j[k].strip() or re.search(r'[0-9€$£¥]',j[k]):
            raise ValueError('Narrative must be nonempty text without calculated figures: '+k)
    estimate=j.get('days_to_season_end')
    if estimate is not None and (type(estimate) is not int or estimate<0):
        raise ValueError('Season estimate must be a nonnegative integer')
    if ((facts['remaining'] is None and estimate is not None) or
            (facts.get('remaining_estimated') and facts['remaining']!=estimate)):
        raise ValueError('Regenerate facts with engine.py --judgment to apply the season estimate')
    f=facts['scenarios'][stage]
    j=dict(j,remaining_estimated=facts.get('remaining_estimated',False))
    sections=report(f,j)
    nav=''.join(f'<a href="#s{i}">{safe(s["title"])}</a>' for i,s in enumerate(sections[1:],1))
    html=[]; md=[]
    for i,s in enumerate(sections):
        title,date=s['title'],s['date']
        scope_line=s.get('scope')
        blocks=list(s['blocks'])
        if scope_line: blocks.insert(0,scope_line)
        html.append(f'<section id="s{i}"><h2>{safe(title)}</h2><small>数据截至 {safe(date)}</small>'+''.join(paint(b,True) for b in blocks)+'</section>')
        md.extend(['## '+markdown(title),'数据截至 '+markdown(date),*(paint(b,False) for b in blocks)])
    template=(ROOT/'assets'/'deliverable-one-pager.html').read_text(encoding='utf-8')
    page=template.replace('<!--NAV-->',nav).replace('<!--REPORT-->','\n'.join(html))
    return page,'\n\n'.join(md)+'\n',f['entry']


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for k in ('facts','judgment','out-html','out-md'): parser.add_argument('--'+k,required=True)
    parser.add_argument('--work-dir')
    parser.add_argument('--overwrite',action='store_true')
    args=parser.parse_args()
    try:
        facts,j=(json.loads(Path(x).read_text(encoding='utf-8-sig')) for x in (args.facts,args.judgment))
        html,md,entry=render(facts,j)
        paths=preflight([args.out_html,args.out_md],args.overwrite,[args.facts,args.judgment])
        ledger=Path(args.work_dir or Path(args.facts).parent)/('ledger-'+scope_id(facts['scope'])+'.json')
        ledger,=preflight([ledger],True,[*paths,args.facts,args.judgment])
        ledger.parent.mkdir(parents=True,exist_ok=True)
        lock=ledger.with_suffix('.lock')
        lock.open('x').close()
        try:
                entries=json.loads(ledger.read_text(encoding='utf-8')) if ledger.is_file() else {}
                day=facts['scope']['as_of']
                dates=[d for d in entries if d<day]
                if facts.get('prior_date')!=max(dates,default=None) or any(d>day for d in entries):
                    raise ValueError('Ledger advanced; regenerate facts or use an isolated replay directory')
                entries[day]=entry
                write_outputs(list(zip(paths,[html,md])),args.overwrite)
                write_outputs([(ledger,json_text(entries))],True)
        finally:
            lock.unlink()
    except (ValueError,KeyError,OSError) as exc:
        parser.exit(2,f'Rendering failed: {exc}\n')


if __name__=='__main__':
    main()
