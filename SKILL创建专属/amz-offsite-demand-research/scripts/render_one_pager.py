"""Validate research judgments and render a self-contained HTML/CSV handoff."""

import csv
import json
import re
from collections import defaultdict
from html import escape
from string import Template

from common import ASSETS, UserError, guard_output_path, read_json, reject_key
from engine_rows import EVIDENCE_COLUMNS, build_evidence_rows
from engine_labels import SCENE_FIELDS

GROUPS = ('themes', 'brands', 'battery_platforms', 'scenes', 'local_terms')
SITES = {'reddit': 'Reddit', 'youtube': 'YouTube'}
TIERS = {'L1_explicit': 'L1-明说', 'L1_context': 'L1-上下文', 'L2_language': 'L2-仅同语言',
         'not_local': '非当地', 'unknown': '不确定'}
CONSEQUENCES = {'critical': '致命', 'major': '影响使用', 'minor': '小毛病', 'none': '无'}
STANCES = {'positive': '好评', 'negative': '差评', 'mixed': '有褒有贬', 'neutral': '中立'}
ACTION_NAMES = {'test': '拿样测试', 'listing': '页面与素材', 'risk': '风险或待验证'}
REASONS = {'no_key': '没有密钥', 'quota_exceeded': '额度用尽', 'unavailable': '来源不可用'}
EMPTY = '本次样本未提及'
NUM_OPEN = '<script id="report-numbers" type="application/json">'
NUM_CLOSE = '</script>'
URLS = {
    'reddit': re.compile(r'https://www\.reddit\.com/r/[A-Za-z0-9_%.-]+/comments/[A-Za-z0-9_%.-]+/(?:[A-Za-z0-9_%./-]+)?'),  # check-ignore[link] 校验证据链接格式
    'youtube': re.compile(r'https://www\.youtube\.com/watch\?v=[A-Za-z0-9_%.-]+&lc=[A-Za-z0-9_%.-]+'),  # check-ignore[link] 校验证据链接格式
}


def valid_url(row):
    pattern = URLS.get(row['platform'])
    return pattern is not None and bool(pattern.fullmatch(row['thread_url']))


def output_paths(run, plan):
    country, slug = plan.get('country'), plan.get('product_slug')
    if country not in ('GB', 'DE', 'FR', 'IT', 'ES', 'NL') or not isinstance(slug, str) or not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug):
        raise UserError('计划的国家或产品短名不合法，请检查 plan.json')
    prefix = f'{country}-{slug}'
    return run / f'{prefix}_one_pager.html', run / f'{prefix}_evidence.csv'


def fact_index(facts):
    return {f['id']: (group, f) for group in GROUPS for f in facts[group]}


def validate_judgment(judgment, facts, evidence):
    index = fact_index(facts)

    def obj(value, required):
        if not isinstance(value, dict) or set(value) != set(required.split()):
            raise UserError('判断字段不完整或含未知字段，请按数据约定检查 judgment.json')
        return value

    def many(value):
        if not isinstance(value, list):
            raise UserError('判断中的清单必须是数组，请检查 judgment.json')
        return value

    def text(value):
        if not isinstance(value, str):
            raise UserError('判断中的文案必须是文本，请检查 judgment.json')
        if re.search(r'\d+\s*[/／]\s*\d+|\d+\s*[%％]', value):
            raise UserError('判断文案不能手写比例或百分比，请改为引用事实编号')

    def fact(value, group=None):
        if not isinstance(value, str) or value not in index or (group and index[value][0] != group):
            raise UserError('判断引用了不存在或类别不符的事实编号，请检查 judgment.json')

    def refs(ids, source, check=None):
        found = []
        for value in many(ids):
            if not isinstance(value, str) or value not in source:
                raise UserError('判断引用了不存在的证据或事实编号，请检查 judgment.json')
            if check:
                check(value)
            found.append(source[value])
        return found

    def texts(item, keys):
        for key in keys.split():
            text(item[key])

    minimal = 'headline leads limitations'
    full = minimal + ' dev ops actions'
    mode = facts['gates']['mode']
    obj(judgment, minimal if mode == 'quote_list' and isinstance(judgment, dict)
        and set(judgment) == set(minimal.split()) else full)
    text(judgment['headline'])
    for value in many(judgment['limitations']):
        text(value)
    for lead in many(judgment['leads']):
        obj(lead, 'text evidence_ids')
        text(lead['text'])
        refs(lead['evidence_ids'], evidence)
    if 'dev' not in judgment:
        return
    dev = obj(judgment['dev'], 'pain_points battery_platform_note competitors')
    for item in many(dev['pain_points']):
        obj(item, 'fact_id title what_to_test')
        fact(item['fact_id'], 'themes')
        texts(item, 'title what_to_test')
    items = [(item, 'brands') for item in many(dev['competitors'])]
    if dev['battery_platform_note'] is not None:
        items.append((dev['battery_platform_note'], 'battery_platforms'))
    for item, group in items:
        obj(item, 'fact_ids text')
        text(item['text'])
        refs(item['fact_ids'], index, lambda value: fact(value, group))
    ops = obj(judgment['ops'], 'scene_cards local_terms anti_return')
    for item in many(ops['scene_cards']):
        obj(item, 'title evidence_ids who where task concern listing_use anti_return_tip tier')
        texts(item, 'title who where task concern listing_use anti_return_tip')
        rows = refs(item['evidence_ids'], evidence)
        if item['tier'] not in ('listing', 'inspiration'):
            raise UserError('场景等级只能是 listing 或 inspiration，请检查 judgment.json')
        if item['tier'] == 'listing' and (not rows or any(row['locality'] != 'L1_explicit' for row in rows)):
            raise UserError('可用于 Listing 的场景必须有证据，且全部为 L1_explicit；否则请降为灵感')
    for item in many(ops['local_terms']):
        obj(item, 'term meaning_zh fact_id')
        texts(item, 'term meaning_zh')
        fact(item['fact_id'], 'local_terms')
    for item in many(ops['anti_return']):
        obj(item, 'text evidence_ids')
        text(item['text'])
        refs(item['evidence_ids'], evidence)
    actions = many(judgment['actions'])
    if len(actions) > 3:
        raise UserError('行动最多写三条，请删减 judgment.json 中的 actions')
    for item in actions:
        obj(item, 'type text basis')
        text(item['text'])
        if item['type'] not in tuple(ACTION_NAMES):
            raise UserError('行动类型不合法，请选择 test、listing 或 risk')
        refs(item['basis'], index)


def p(text):
    return f'<p>{text}</p>'


def section(title, content, css=''):
    return f'<section class="{css}"><h2>{title}</h2>{content or p(EMPTY)}</section>'


def table(headers, rows):
    if not rows:
        return ''
    head = ''.join(f'<th scope="col">{cell}</th>' for cell in headers)
    body = ''.join('<tr>' + ''.join(f'<td>{cell}</td>' for cell in row) + '</tr>' for row in rows)
    return f'<div class="table-wrap"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'


class Page:
    def __init__(self, plan, facts, rows, judgment):
        self.facts, self.j, self.plan = facts, judgment, plan
        self.meta = facts['meta']
        self.evidence = {row['evidence_id']: row for row in rows}
        self.index = fact_index(facts)
        self.values = {'platforms': self.meta['platforms'], 'mode': facts['gates']['mode'],
                       'prep_stats': self.meta['prep_stats'], 'numbers': {}}
        themes = plan.get('themes', [])
        self.themes = {item['key']: item.get('label_zh', item.get('name', item['key'])) for item in themes}

    def number(self, name, value):
        self.values['numbers'][name] = value
        return escape(str(value))

    def status(self, site):
        entry = self.meta['platforms'][site]
        state = entry['status']
        reason = entry['stop_reason'] or state
        if state == 'ok' and not entry['partial']:
            return '正常'
        status = '部分数据' if entry['partial'] else '不可用'
        if reason == 'unavailable' and not entry['partial']:
            return status
        label = escape(REASONS.get(reason, reason))
        return f'{status}（{label}）'

    def quotes(self, ids):
        content = []
        for evidence_id in ids:
            row = self.evidence[evidence_id]
            source = (f'<a href="{escape(row["thread_url"])}">{escape(evidence_id)} · {SITES[row["platform"]]}</a>'
                      if valid_url(row) else escape(evidence_id))
            extra = ' · 补样' if row['window'] == 'supplement' else ''
            content.append(f'<blockquote lang="und">{escape(row["original_text"])}</blockquote>'
                           f'<p class="translation">{escape(row["translation_zh"])}</p>'
                           f'<p class="source">{source} · {TIERS[row["locality"]]}{extra}</p>')
        return ''.join(f'<div class="quote">{quote}</div>' for quote in content)

    def refs(self, ids):
        return escape('、'.join(ids))

    def cards(self, source_state):
        sites, l1 = [], set()
        for site, label in SITES.items():
            if site not in self.facts['counts']:
                sites.append(p(f'{label}：{self.status(site)}'))
                continue
            windows = self.facts['counts'][site]
            tiers = [tier for window in windows.values() for tier in window.values()]
            threads = {self.evidence[eid]['thread_id'] for tier in tiers for eid in tier['evidence_ids']}
            l1.update(eid for window in windows.values() for eid in window['L1_explicit']['evidence_ids'])
            count = self.number(f'{site}.relevant_threads', len(threads))
            suffix = f' · {self.status(site)}' if self.meta['platforms'][site]['partial'] else ''
            sites.append(p(f'{label}：{count} 串{suffix}'))
        prep = self.meta['prep_stats']
        noise = self.number('prep.noise_removed', prep['noise_removed'])
        authors = self.number('prep.author_replies', prep['author_replies'])
        entries = [('有效相关讨论串', ''.join(sites)), ('确认来自当地的证据', p(self.number('L1_explicit.evidence', len(l1)) + ' 条')),
                   ('证据状态', p(source_state)), ('已剔除内容', p(f'噪声 {noise} 条 · 博主回复 {authors} 条'))]
        return '<div class="kpis">' + ''.join(f'<article class="card"><h3>{k}</h3>{v}</article>' for k, v in entries) + '</div>'

    def pain_points(self):
        rows = []
        for item in self.j['dev']['pain_points']:
            fid = item['fact_id']
            fact = self.index[fid][1]
            platforms = []
            reps = []
            for site, label in SITES.items():
                data = fact['platforms'].get(site)
                if data is None:
                    platforms.append(p(f'{label}：{self.status(site)}'))
                    continue
                full, supplement = data['full'], data['supplement']
                reps.extend(data['representative_evidence_ids'])
                if not data['representative_evidence_ids']:
                    platforms.append(p(f'{label}：{EMPTY}'))
                    continue
                num = lambda key, value: self.number(f'{fid}.{site}.{key}', value)
                n, total = num('full.n', full['n']), num('full.N', full['N'])
                outcomes = []
                for tier in ('L1_explicit', 'L1_context'):
                    counts = ' · '.join(f'{caption} {num(f"full.{tier}.{key}", full["consequences"][tier][key])}'
                                        for key, caption in CONSEQUENCES.items())
                    outcomes.append(p(f'{TIERS[tier]} {num(f"full.{tier}", full[tier])} 串：{counts}'))
                trend = {'up': '上升', 'flat': '持平', 'down': '下降', 'not_assessed': '未判断'}[data['trend']]
                platforms.append(p(f'<strong>{label}</strong> · 全量窗口 {total} 个当地讨论串中有 {n} 个提到 · 趋势{trend}')
                                 + ''.join(outcomes) + p(f'补样当地 {num("supplement.local", supplement["local"])} 串；'
                                 f'仅同语言：全量 {num("full.L2_language", full["L2_language"])} 串、'
                                 f'补样 {num("supplement.L2_language", supplement["L2_language"])} 串'))
            title = f'<strong>{escape(self.themes.get(fact["key"], fact["key"]))}</strong> · {escape(fid)}' + p(escape(item['title']))
            rows.append((title, ''.join(platforms), self.quotes(reps) or EMPTY, escape(item['what_to_test']) if reps else EMPTY))
        return table(('主题', '讨论与后果（讨论串）', '代表原话', '建议测试工况'), rows)

    def product_zone(self):
        dev = self.j['dev']
        tests = ''.join(p(f'{escape(item["title"])}：{escape(item["what_to_test"])} · {escape(item["fact_id"])}')
                        for item in dev['pain_points'] if item['what_to_test'] and any(
                            site['representative_evidence_ids'] for site in self.index[item['fact_id']][1]['platforms'].values()))
        battery_block = ''
        if self.plan.get('category_pack'):
            note = dev['battery_platform_note']
            lines = p(escape(note['text']) + ' · ' + self.refs(note['fact_ids'])) if note and note['fact_ids'] else ''
            for fact in self.facts['battery_platforms']:
                for site, data in fact['platforms'].items():
                    for window, tiers in data.items():
                        for tier, value in tiers.items():
                            count = self.number(f'{fact["id"]}.{site}.{window}.{tier}.threads', value['threads'])
                            period = '补样' if window == 'supplement' else '全量'
                            lines += p(f'{escape(fact["name"])} · {escape(fact["id"])} · {SITES[site]} · {period} · {TIERS[tier]}：{count} 串')
            battery_block = section('电池平台', lines)
        competitors = []
        for item in dev['competitors']:
            lines = []
            for fid in item['fact_ids']:
                fact = self.index[fid][1]
                for site, data in fact['explicit'].items():
                    for window, tiers in data.items():
                        for tier, value in tiers.items():
                            prefix = f'{fid}.{site}.{window}.{tier}.stances'
                            stats = ' · '.join(f'{caption} {self.number(f"{prefix}.{key}", value["stances"][key])}'
                                               for key, caption in STANCES.items())
                            period = '补样' if window == 'supplement' else '全量'
                            lines.append(p(f'{escape(fact["name"])} · {escape(fid)} · {SITES[site]} · {period} · {TIERS[tier]}：{stats}')
                                         + self.quotes(value['evidence_ids'][:2]))
            if lines:
                competitors.append(p(escape(item['text'])) + ''.join(lines))
        return section('产品开发', section('痛点与工况', self.pain_points()) + section('拿样测试清单', tests)
                       + battery_block + section('竞品原话与态度（仅原话点名）', ''.join(competitors)), 'zone')

    def ops_zone(self):
        ops = self.j['ops']
        cards = defaultdict(list)
        for item in ops['scene_cards']:
            details = ''.join(f'<dt>{caption}</dt><dd>{escape(item[key]) or EMPTY}</dd>' for key, caption in zip(
                (*SCENE_FIELDS, 'listing_use', 'anti_return_tip'), ('谁', '在哪', '做什么', '在意什么', '主图 / A+ / 视频用法', '防差评提示')))
            cards[item['tier']].append(f'<article class="card"><h3>{escape(item["title"])}</h3><dl>{details}</dl>'
                                       f'{self.quotes(item["evidence_ids"]) or p(EMPTY)}</article>')
        rows = []
        for item in ops['local_terms']:
            fid = item['fact_id']
            fact = self.index[fid][1]
            hits = []
            for site, label in SITES.items():
                windows = fact['platforms'].get(site)
                if windows is None:
                    hits.append(p(f'{label}：{self.status(site)}'))
                    continue
                for window, tiers in windows.items():
                    total = self.number(f'{fid}.{site}.{window}.hits', sum(tier['hits'] for tier in tiers.values()))
                    period = '补样' if window == 'supplement' else '全量'
                    hits.append(p(f'{label} · {period}：{total} 条'))
            rows.append((f'{escape(fact["term"])} · {escape(fid)}', escape(item['meaning_zh']), ''.join(hits)))
        tips = ''.join(p(escape(item['text'])) + self.quotes(item['evidence_ids']) for item in ops['anti_return'])
        return section('运营', section('可直接用于主图 / 视频的场景', ''.join(cards['listing']))
                       + section('仅供灵感的场景', ''.join(cards['inspiration']))
                       + section('当地叫法', table(('叫法', '中文意思', '命中数'), rows)) + section('防差评提示', tips), 'zone')

    def quote_list(self):
        by_theme = defaultdict(list)
        for row in self.evidence.values():
            for key in row['themes'].split(';') if row['themes'] else ['']:
                by_theme[key].append(row['evidence_id'])
        groups = [section(escape(self.themes.get(key, key) or '未归入主题'), self.quotes(ids)) for key, ids in by_theme.items()]
        leads = ''.join(p(escape(item['text'])) + self.quotes(item['evidence_ids']) for item in self.j['leads'])
        return section('按主题看原话', ''.join(groups)) + section('值得去测的线索', leads)

    def html(self):
        gates = self.facts['gates']
        full = gates['mode'] == 'full'
        source_state = '单边证据' if any(gates['single_sided'].values()) else '双源'
        if all(gates['single_sided'].values()):
            source_state = '未找到当地证据'
        title = f'{escape(self.meta["country"])} · {escape(self.meta["product"])} 站外需求调研'
        window = self.meta.get('window')
        if isinstance(window, (list, tuple)):
            window = dict(zip(('start', 'end'), window))
        if window:
            start = self.number('scope.start', window.get('start') or window.get('start_date') or window.get('since'))
            end = self.number('scope.end', window.get('end') or window.get('end_date') or window.get('until'))
            period = f'{start} 至 {end}'
        elif self.meta.get('window_days'):
            period = f'近 {self.number("scope.window_days", self.meta["window_days"])} 天（无带采集日期的相关证据）'
        else:
            period = '未记录'
        generated = self.number('scope.generated_date', self.meta['generated_at'][:10])
        scope = f'时间窗：{period} · 主力平台：{SITES.get(self.meta["primary"], "未记录")} · 生成日期：{generated}'
        states = '；'.join(f'{label}：{self.status(site)}' for site, label in SITES.items())
        badges = [source_state]
        gate = self.meta.get('gate') or {}
        if gate.get('after') is not None:
            badges.append('补样已执行')
        elif (gate.get('before') or {}).get('triggered'):
            badges.append('补样门禁未通过')
        if any(site['trend'] == 'not_assessed' for fact in self.facts['themes'] for site in fact['platforms'].values()):
            badges.append('趋势未判断')
        top = self.cards(source_state) if full else section('样本不足，未出完整结论', p(
            f'当地讨论串合计 {self.number("gates.local_threads_total", gates["local_threads_total"])} 串，未达到完整报告门槛。{states}。'))
        body = '' if full else self.quote_list()
        notes = [states, source_state + '；补样单列，不进入全量窗口比例。', 'L2-仅同语言：只作灵感，不能当作当地使用证据。']
        prep = self.meta['prep_stats']
        notes.append(f'候选已截断，未纳入 {self.number("prep.dropped", prep["dropped"])} 条。' if prep['truncated'] else '候选未截断。')
        if not full:
            notes.append('可以换主力平台、放宽时间窗，或补充当地叫法后再采样。')
        notes += [escape(text) for text in self.j['limitations']] + ['讨论量不代表亚马逊需求']
        caveats = section('风险、局限与数据范围', ''.join(map(p, notes)), 'caveat')
        actions = section('行动建议', ''.join(f'<article class="card"><h3>{ACTION_NAMES[item["type"]]}</h3>'
                          f'{p(escape(item["text"]))}{p("事实依据：" + self.refs(item["basis"]))}</article>'
                          for item in self.j['actions']), 'actions') if full else ''
        development, operations = (self.product_zone(), self.ops_zone()) if full else ('', '')
        payload = json.dumps(self.values, ensure_ascii=False, allow_nan=False, sort_keys=True).replace('<', '\\u003c')
        template = Template((ASSETS / 'deliverable-one-pager.html').read_text(encoding='utf-8'))
        return template.substitute(title=title, headline=escape(self.j['headline']), scope=scope,
                                   badges=''.join(f'<span class="badge">{label}</span>' for label in badges),
                                   top=top, development=development, operations=operations, body=body,
                                   caveats=caveats, actions=actions, numbers=NUM_OPEN + payload + NUM_CLOSE)


def render(run_dir):
    from io import StringIO

    run = guard_output_path(run_dir)
    plan, facts, judgment = (read_json(run / name) for name in ('plan.json', 'facts.json', 'judgment.json'))
    page_path, csv_path = (guard_output_path(path) for path in output_paths(run, plan))
    rows = build_evidence_rows(run)
    page = Page(plan, facts, rows, judgment)
    validate_judgment(judgment, facts, page.evidence)
    if any(not valid_url(row) for row in rows):
        raise UserError('证据网址格式不合法，请检查原档中的来源编号')
    html = page.html()
    buffer = StringIO(newline='')
    writer = csv.DictWriter(buffer, fieldnames=EVIDENCE_COLUMNS)
    writer.writeheader()
    writer.writerows(rows)
    csv_text = buffer.getvalue()
    reject_key(html)
    reject_key(csv_text)
    page_path.write_text(html, encoding='utf-8')
    csv_path.write_bytes(csv_text.encode('utf-8-sig'))
    return page_path, csv_path
