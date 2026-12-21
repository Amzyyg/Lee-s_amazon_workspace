"""Command-line entry point for the offsite research workflow."""

import argparse
import re
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from importlib import import_module
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory
from time import monotonic

import http_client as http
from common import (ASSETS, UserError, clear_key_root, guard_output_path, key_source, load_thresholds,
                    read_json, read_youtube_key, set_key_root, write_json)
from engine import diagnose, ingest_offline, prepare, verify
from engine_ingest import PLATFORMS, STATUSES, read_collect_report, read_raw
from engine_gate import reddit_gate
from engine_prepare import _keyword_filter
from render_one_pager import render

COUNTRIES = ('GB', 'DE', 'FR', 'IT', 'ES', 'NL')
CLUES = ('places', 'retailers', 'regulations', 'units', 'plugs', 'strong_phrases', 'industry')
DEFAULT_ROOT = 'offsite-research-output'
STATUS_ZH = {'ok': '正常', 'unavailable': '不可用', 'no_key': '没有密钥', 'quota_exceeded': '额度用尽'}
KEY_SOURCE_ZH = {'env': '来源：环境变量', 'file': '来源：输出目录的 .env'}
REASON_ZH = {'deadline_exceeded': 'Reddit 接口限流，10 分钟内没抓完',
             'rate_limited': 'Reddit 接口限流',
             'upstream_unavailable': '来源暂时不可用',
             'network_unavailable': '网络不可用',
             'page_limit': '已达到最多页数',
             'no_queries': '没有可用的检索词',
             'pagination_stalled': '分页没有进展',
             'budget_limit': '已达本次额度上限',
             'comments_disabled': '视频关闭了评论',
             'resource_missing': '来源内容已不存在',
             'request_rejected': '来源拒绝了请求',
             'invalid_response': '来源返回的内容无法解析'}


def _market(country):
    if country not in COUNTRIES:
        raise UserError('不支持该国家，请选择 GB、DE、FR、IT、ES 或 NL')
    return read_json(ASSETS / 'markets' / f'{country}.json')


def _slug(product, supplied):
    if supplied is None:
        ascii_text = unicodedata.normalize('NFKD', product).encode('ascii', 'ignore').decode()
        supplied = re.sub(r'[^a-z0-9]+', '-', ascii_text.lower()).strip('-')
    if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', supplied):
        raise UserError('无法生成有效产品短名，请用 --slug 提供英文字母、数字和短横线组成的短名')
    return supplied


def _now():
    return datetime.now(timezone.utc)


def _stamp(now):
    return now.isoformat(timespec='seconds')


def _plan_name(plan):
    _market(plan.get('country'))
    if not isinstance(plan.get('product_slug'), str):
        raise UserError('计划缺少产品短名，请先运行 init')
    return f"{plan['country']}-{_slug('', plan['product_slug'])}"


def _window(now, market, pack):
    if not pack.get('seasonal'):
        return 90, '默认观察最近 90 天'
    month = market['peak_months'][0]
    year = now.year - (now.month <= market['peak_months'][-1])
    start = date(year, month, 1)
    days = max(180, min(365, (now.date() - start).days + 1))
    return days, f'季节性品类：以上一个旺季起点 {start.isoformat()} 为参考，观察窗口限制为 180 至 365 天'


def doctor(args):
    if sys.version_info < (3, 9):
        raise UserError('Python 版本过低，请使用 Python 3.9 或以上版本')
    root = guard_output_path(args.out_root)
    root.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=root):
        pass
    source = KEY_SOURCE_ZH.get(key_source(root), '未设置')
    return f"Python 版本符合要求；YouTube 密钥{source}；输出目录可写"


def init(args):
    market = _market(args.country.upper())
    product = args.product.strip()
    if not product:
        raise UserError('产品名不能为空，请用 --product 指定产品')
    slug = _slug(product, args.slug)
    root = guard_output_path(args.out_root)
    now = _now()
    saved = root / '_plans' / f'{market["country"]}-{slug}.json'
    plan = read_json(saved) if saved.is_file() else {}
    reused = (isinstance(plan, dict) and plan.get('confirmed') is True and plan.get('country') == market['country']
              and plan.get('product_slug') == slug and str(plan.get('product', '')).casefold() == product.casefold())
    if not reused:
        packs = (read_json(path) for path in sorted((ASSETS / 'category-packs').glob('*.json')))
        pack = next((p for p in packs if any(k.casefold() in product.casefold() for k in p['match_keywords'])), {})
        days, reason = _window(now, market, pack)
        plan = dict(primary='reddit', window_days=days, window_reason=reason, synonyms=[],
                    subreddits=market['default_subreddits'], youtube_queries=[], form_buckets=[],
                    themes=pack.get('default_themes', []), category_pack=pack.get('key'), notes='',
                    locality_clues=dict(market['locality_clues'], industry=pack.get('industry_clues', [])))
    plan.update(country=market['country'], product=product, product_slug=slug,
                focus=args.focus if args.focus is not None else plan.get('focus', ''),
                created_at=_stamp(now), reused=reused, confirmed=False, confirmed_at=None)
    base = f'{_plan_name(plan)}-{now:%Y%m%d}'
    root.mkdir(parents=True, exist_ok=True)
    serial = 1
    while True:
        run = guard_output_path(root / (base if serial == 1 else f'{base}-{serial}'))
        try:
            run.mkdir()
        except FileExistsError:
            serial += 1
        else:
            break
    write_json(run / 'plan.json', plan)
    return f"{'已载入旧计划，请重新确认' if reused else '已建立计划，请补全并确认'}：{run}"


def _text_list(value):
    return isinstance(value, list) and all(isinstance(item, str) and item.strip() for item in value)


def _validate_plan(plan):
    _plan_name(plan)
    synonyms = plan.get('synonyms')
    if not _text_list(synonyms) or not 3 <= len({term.strip().casefold() for term in synonyms}) == len(synonyms) <= 6:
        raise UserError('请在 plan.json 填写 3 至 6 个不同的当地叫法')
    subs, queries = plan.get('subreddits'), plan.get('youtube_queries')
    if not _text_list(subs) or not _text_list(queries) or not (subs or queries):
        raise UserError('请在 plan.json 填写至少一个 Reddit 社区或 YouTube 查询词')
    for key, name in (('form_buckets', '形态分桶'), ('themes', '主题')):
        items = plan.get(key)
        if not isinstance(items, list) or not items or any(
            not isinstance(item, dict) or not all(isinstance(item.get(k), str) and item[k].strip()
                                                  for k in ('key', 'label_zh'))
            or (key == 'form_buckets' and not _text_list(item.get('patterns'))) for item in items
        ) or len({item['key'] for item in items}) != len(items) or any(';' in item['key'] for item in items):
            raise UserError(f'请在 plan.json 填写至少一个有效且编号不重复的{name}')
    clues = plan.get('locality_clues')
    if not isinstance(clues, dict) or any(not _text_list(clues.get(k, [])) for k in CLUES) or not any(clues.get(k) for k in CLUES):
        raise UserError('请在 plan.json 填写至少一条当地线索')
    if type(plan.get('window_days')) is not int or plan['window_days'] < 1:
        raise UserError('请在 plan.json 填写正整数的时间窗天数')
    _keyword_filter(plan)


def _read_plan(run):
    plan = read_json(run / 'plan.json')
    if not isinstance(plan, dict):
        raise UserError('请将 plan.json 写成一个 JSON 对象')
    return plan


def confirm(args):
    plan = _read_plan(args.run)
    _validate_plan(plan)
    primary = args.primary or plan.get('primary', 'reddit')
    if primary not in PLATFORMS:
        raise UserError('请用 --primary 选择 reddit 或 youtube 作为主力平台')
    plan.update(confirmed=True, confirmed_at=_stamp(_now()), primary=primary)
    write_json(args.run.parent / '_plans' / f'{_plan_name(plan)}.json', plan)
    write_json(args.run / 'plan.json', plan)
    return f'计划已确认；主力平台：{primary}'


def _collectors():
    try:
        return import_module('collect_reddit'), import_module('collect_youtube')
    except ImportError as exc:
        raise UserError('缺少 Reddit 或 YouTube 采集模块，请安装完整技能，或改用离线输入') from exc


def _probe_site(result, counters, samples=False):
    status = result.get('status')
    if status not in STATUSES:
        raise UserError('试探返回了未知的来源状态，请检查采集模块')
    out = {'status': status}
    if status == 'ok':
        for name in counters:
            count = result.get(name)
            if type(count) is not int or count < 0:
                raise UserError('试探返回的预估数量不合法，请检查采集模块')
            out[name] = count
        if samples:
            out['sample_titles'] = result['sample_titles']
    return out


def probe(args):
    plan = _read_plan(args.run)
    market, limits = _market(plan.get('country')), load_thresholds()
    rmod, ymod = _collectors()
    key = read_youtube_key(args.run.parent)
    jobs = {'reddit': lambda: rmod.probe(plan, limits)}
    if key:
        jobs['youtube'] = lambda: ymod.probe(plan, market, limits, key)
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {name: pool.submit(job) for name, job in jobs.items()}
        results = {name: future.result() for name, future in futures.items()}
    reddit = _probe_site(results['reddit'], ('est_relevant_threads',), samples=True)
    youtube = (_probe_site(results['youtube'], ('est_videos', 'est_comments', 'units_used'))
               if key else {'status': 'no_key'})
    r_est, y_est = reddit.get('est_relevant_threads', 0), youtube.get('est_comments', 0)
    if r_est < limits['probe_reddit_min_threads'] and y_est > r_est:
        recommendation, reason = 'youtube', 'Reddit 预估未达门槛，YouTube 预估评论更多，建议由用户确认是否切换'
    else:
        recommendation, reason = 'reddit', 'YouTube 未达到切换条件，保留默认主力平台，请用户确认'
    if max(r_est, y_est) < limits['min_local_threads_for_full_report']:
        reason += '；两边预估都较少，本次可能只能出原话清单'
    write_json(args.run / 'probe.json', dict(reddit=reddit, youtube=youtube, recommendation=recommendation, reason_zh=reason))
    r_desc = f'{r_est} 个相关讨论串' if reddit['status'] == 'ok' else STATUS_ZH[reddit['status']]
    y_desc = (f"{youtube['est_videos']} 个视频、{y_est} 条评论" if youtube['status'] == 'ok'
              else STATUS_ZH[youtube['status']])
    return (f"{plan['country']} · {plan['product']}；近 {plan['window_days']} 天（{plan['window_reason']}）；"
            f"当地叫法：{'、'.join(plan['synonyms']) or '未填'}；Reddit 社区：{'、'.join(plan['subreddits']) or '未填'}；"
            f"YouTube 查询：{'、'.join(plan['youtube_queries']) or '未填'}；"
            f'Reddit 预估：{r_desc}；YouTube 预估：{y_desc}；建议主力平台：{recommendation}，{reason}')


def _status(result):
    return {key: result[key] for key in ('status', 'partial', 'stop_reason')}


def _collect_online(run, plan):
    from engine_ingest import project_raw
    from common import write_jsonl

    market, limits = _market(plan.get('country')), load_thresholds()
    rmod, ymod = _collectors()
    key = read_youtube_key(run.parent)
    budget = http.Budget(rmod.COLLECT_BUDGET_SECONDS)
    queries = plan['synonyms']
    with TemporaryDirectory(prefix='.collect-', dir=run) as temp:
        stage = Path(temp)
        write_json(stage / 'plan.json', plan)
        (stage / 'raw').mkdir()
        youtube_stage = stage / 'youtube'
        (youtube_stage / 'raw').mkdir(parents=True)

        def reddit_job():
            reddit = _status(rmod.collect(plan, limits, stage, 'full', plan['window_days'], queries, budget))
            gate = {'before': None, 'after': None}
            if reddit['status'] == 'ok':
                gate['before'] = reddit_gate(plan, project_raw(read_raw(stage)), limits)
                if gate['before']['triggered']:
                    extra = _status(rmod.collect(plan, limits, stage, 'supplement',
                                                limits['supplement_window_days'], queries, budget))
                    sampled = project_raw(read_raw(stage))
                    gate['after'] = reddit_gate(plan, sampled, limits, include_supplement=True)
                    if extra['partial'] or extra['status'] != 'ok':
                        if sampled['reddit_posts.jsonl'] or sampled['reddit_comments.jsonl']:
                            reason = extra['stop_reason'] or extra['status']
                            reddit.update(partial=True, stop_reason=reason)
                        elif extra['status'] != 'ok':
                            reddit = extra
                            gate = {'before': None, 'after': None}
            return reddit, gate

        def youtube_job():
            return (_status(ymod.collect(plan, market, limits, key, youtube_stage)) if key
                    else dict(status='no_key', partial=False, stop_reason=None))

        with ThreadPoolExecutor(max_workers=2) as pool:
            reddit_future = pool.submit(reddit_job)
            youtube_future = pool.submit(youtube_job)
            reddit, gate = reddit_future.result()
            youtube = youtube_future.result()
        for source in (youtube_stage / 'raw').iterdir():
            source.replace(stage / 'raw' / source.name)
        report = dict(platforms=dict(reddit=reddit, youtube=youtube), gate=gate,
                      collected_date=_now().date().isoformat())
        raw = project_raw(read_raw(stage))
        write_json(stage / 'collect_report.json', report)
        read_collect_report(stage, raw)
        for filename, rows in raw.items():
            write_jsonl(run / 'raw' / filename, rows)
        write_json(run / 'collect_report.json', report)
    return report


def collect(args):
    plan = _read_plan(args.run)
    if plan.get('confirmed') is not True:
        raise UserError('计划尚未确认，请先运行 confirm')
    report = (ingest_offline(args.run, args.offline_input) if args.offline_input is not None
              else _collect_online(args.run, plan))
    sources = report['platforms']
    parts = []
    for site, state in sources.items():
        text = STATUS_ZH[state['status']]
        reason = REASON_ZH.get(state['stop_reason'])
        if state['partial']:
            text += f'（部分数据：{reason}，已保留抓到的部分）' if reason else '（部分数据）'
        elif reason:
            text += f'（{reason}）'
        parts.append(f'{site}：{text}')
    summary = '；'.join(parts)
    if all(site['status'] != 'ok' for site in sources.values()):
        raise UserError(f'两个平台都不可用（{summary}），请查看 collect_report.json，调整来源或提供离线输入')
    return f'已写入采集报告；{summary}'


class ChineseParser(argparse.ArgumentParser):
    def error(self, message):
        raise UserError('命令或参数不合法，请用 --help 查看所需参数和取值')


def main(argv=None):
    parser = ChineseParser(description='站外需求调研')
    sub = parser.add_subparsers(dest='command', required=True)
    for name, description in (('doctor', '检查本地环境'), ('init', '建立计划'), ('probe', '试探平台'),
                              ('confirm', '确认计划'), ('collect', '采集原档'), ('prepare', '清洗候选'),
                              ('diagnose', '计算事实'), ('render', '生成交付物'), ('verify', '离线核对')):
        command = sub.add_parser(name, help=description, description=description)
        if name in ('doctor', 'init'):
            command.add_argument('--out-root', default=DEFAULT_ROOT)
        else:
            command.add_argument('--run', required=True)
        if name == 'init':
            command.add_argument('--country', required=True)
            command.add_argument('--product', required=True)
            command.add_argument('--slug')
            command.add_argument('--focus')
        elif name == 'confirm':
            command.add_argument('--primary', choices=PLATFORMS)
        elif name == 'collect':
            command.add_argument('--offline-input')
        elif name == 'prepare':
            command.add_argument('--max-candidates', type=int)
    try:
        args = parser.parse_args(argv)
        if hasattr(args, 'run'):
            args.run = guard_output_path(args.run)
            if not args.run.is_dir():
                raise UserError('找不到运行文件夹，请检查 --run 路径')
        set_key_root(guard_output_path(args.out_root if args.command in ('doctor', 'init')
                                       else args.run.parent))
        handlers = dict(doctor=doctor, init=init, probe=probe, confirm=confirm, collect=collect)
        started = monotonic()
        if args.command in handlers:
            message = handlers[args.command](args)
            if args.command in ('probe', 'collect'):
                seconds = int(monotonic() - started)
                spent = f'{seconds // 60} 分 {seconds % 60} 秒' if seconds >= 60 else f'{seconds} 秒'
                message += f'；用时 {spent}'
        elif args.command == 'prepare':
            prepare(args.run, args.max_candidates)
            message = '已写入候选证据和清洗统计，请为候选贴标签'
        elif args.command == 'diagnose':
            diagnose(args.run)
            message = '已写入 facts.json，请据此编写判断'
        elif args.command == 'render':
            page, evidence = render(args.run)
            message = f'已生成报告：{page}；原话证据表：{evidence}'
        else:
            verify(args.run)
            message = '核对通过，详情见 verify_report.json'
        key = read_youtube_key()
    except (UserError, OSError, ValueError, TypeError, KeyError, AttributeError) as exc:
        if isinstance(exc, UserError):
            message = str(exc)
        elif isinstance(exc, OSError):
            message = '无法读写运行文件，请检查路径、权限及磁盘空间'
        else:
            message = '输入文件或采集结果格式不合法，请检查当前步骤所需的 JSON 和原档'
        key = read_youtube_key()
        print(message.replace(key, '［已隐藏］') if key else message, file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print('操作已取消，请按需重试', file=sys.stderr)
        return 1
    finally:
        clear_key_root()
    print(message.replace(key, '［已隐藏］') if key else message)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
