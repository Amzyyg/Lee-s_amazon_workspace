"""Trusted built-in workflow entry only. Audit restrictions are not a hostile-code OS sandbox."""
import builtins
import io
import json
import os
from pathlib import Path
import sys

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
import question_stats
import insight

MAX_OUTPUT = 32 * 1024 * 1024

def restrict(root):
    inputs = (root / 'in').resolve()
    outputs = (root / 'out').resolve()
    reads = [inputs, outputs, BASE, Path(sys.base_prefix).resolve()]
    def inside(path, roots):
        if isinstance(path, int):
            return False
        p = Path(os.fsdecode(path)).resolve()
        return any(p == r or r in p.parents for r in roots)
    def audit(event, args):
        if event == 'open':
            path, mode, flags = args
            writing = bool(flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND))
            if not inside(path, [outputs] if writing else reads):
                raise PermissionError('workflow file boundary')
        elif event in ('os.listdir', 'os.scandir'):
            if not inside(args[0] or os.getcwd(), reads):
                raise PermissionError('workflow directory boundary')
        elif event in ('os.mkdir', 'os.remove', 'os.rmdir', 'os.rename', 'os.chmod', 'os.truncate'):
            if not inside(args[0], [outputs]) or (event == 'os.rename' and not inside(args[1], [outputs])):
                raise PermissionError('workflow write boundary')
        elif event.startswith(('socket.', 'subprocess.', 'ctypes.')) or event in ('os.system', 'os.fork', 'os.forkpty', 'os.posix_spawn', 'os.exec', 'os.spawn', 'os.link', 'os.symlink', 'os.chdir', 'os.putenv'):
            raise PermissionError('workflow capability denied')
        elif event == 'import' and args[0].split('.')[0] in ('ctypes', 'socket', 'subprocess', 'multiprocessing'):
            raise PermissionError('workflow import denied')
    sys.addaudithook(audit)
    total = [0]
    class LimitedFile:
        def __init__(self, handle): self.handle = handle
        def __getattr__(self, name): return getattr(self.handle, name)
        def __enter__(self): return self
        def __exit__(self, *args): return self.handle.__exit__(*args)
        def write(self, text):
            size = len(text.encode('utf-8')) if isinstance(text, str) else len(text)
            if total[0] + size > MAX_OUTPUT: raise ValueError('workflow output limit')
            total[0] += size
            return self.handle.write(text)
        def writelines(self, lines):
            for line in lines: self.write(line)
    original_open, original_io_open = builtins.open, io.open
    def bounded(fn):
        def opening(file, mode='r', *args, **kwargs):
            handle = fn(file, mode, *args, **kwargs)
            return LimitedFile(handle) if any(x in mode for x in 'wax+') else handle
        return opening
    builtins.open = bounded(original_open)
    io.open = bounded(original_io_open)


def identity_path(value, target, path='analysis'):
    # Traverse only fixed contract keys; never echo a caller-provided field name/value.
    if not isinstance(target, (dict, list)):
        return None
    if value is target:
        return path
    if isinstance(value, list):
        children = ((item, path + '[' + str(i) + ']') for i, item in enumerate(value))
    elif isinstance(value, dict):
        keys = ('conclusions', 'sections', 'rows', 'evidence', 'record_reviews', 'qa_catalog', 'qa_assignments', 'topic_reviews', 'issue_catalog', 'issue_reviews', 'findings')
        children = ((value[key], path + '.' + key) for key in keys if key in value)
    else:
        return None
    for child, child_path in children:
        found = identity_path(child, target, child_path)
        if found:
            return found
    return None


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ('select-prepare', 'select-finish', 'report-prepare', 'report-check', 'report-finish'):
        raise ValueError('unregistered entry')
    action = sys.argv[1]
    root = Path(sys.argv[2]).resolve()
    restrict(root)
    src, out = root / 'in', root / 'out'
    load = lambda name: json.loads((src / name).read_text(encoding='utf-8-sig'))
    write = lambda name, value: insight.write_new(out / name, insight.dump(value))
    if action == 'select-prepare':
        prepared = question_stats.prepare([src / 'questions.json'])
        # Public provenance uses a file alias; never expose the host's absolute path.
        for source in prepared['sources']: source['path'] = 'questions.json'
        write('prepared.json', prepared)
    elif action == 'select-finish':
        result = question_stats.aggregate(load('prepared.json'), load('decisions.json'))
        question_stats.save_result(out / 'selection.json', result)
    elif action == 'report-prepare':
        prepared = insight.prepare([src / 'market.json'], [src / 'own.json'] if (src / 'own.json').exists() else [])
        write('prepared.json', prepared)
        insight.write_new(out / 'review.md', insight.review_text(prepared))
    else:
        prepared, analysis = load('prepared.json'), load('analysis.json')
        # The human-bound artifact, not a model-selected plan, is authoritative.
        analysis.pop('question_set', None)
        if (src / 'question-set.json').exists():
            analysis['question_set'] = load('question-set.json')
        if action == 'report-check':
            try:
                insight.validate(prepared, analysis)
                validation = {'valid': True, 'issues': [], 'errorCount': 0}
            except (ValueError, KeyError, TypeError, AttributeError) as error:
                # Only the reviewed validators' fixed messages are public. Native errors may quote input values.
                tail = error.__traceback__
                while tail.tb_next: tail = tail.tb_next
                code = tail.tb_frame.f_code
                trusted = isinstance(error, insight.DataError) or (Path(code.co_filename) == BASE/'matrices.py' and code.co_name == '_fail') or (Path(code.co_filename) == BASE/'comparison.py' and isinstance(error, ValueError))
                message = str(error) if trusted else '分析字段结构无效；请按结构化协议检查对象、数组及必需字段。'
                location = {'_qa_assignments': 'analysis.qa_assignments', '_issue_reviews': 'analysis.issue_reviews', '_catalog': 'analysis.qa_catalog/issue_catalog'}
                trace, field, source_id = error.__traceback__, 'analysis', None
                source_ids = {r.get('id') for r in prepared.get('records', []) if isinstance(r, dict)}
                frames = []
                cursor = error.__traceback__
                while cursor:
                    frames.append(cursor.tb_frame)
                    cursor = cursor.tb_next
                original = next((frame.f_locals.get('validated') for frame in frames if Path(frame.f_code.co_filename) == BASE/'insight.py' and frame.f_code.co_name == 'validate'), None)
                global_problem = message in ('问答对应关系未完整覆盖全部来源。', '问题点审核未完整覆盖全部来源。', '问题目录存在没有任何来源的问题。', '问题代表来源不存在或未归入对应问题。')
                while trace:
                    name, local = trace.tb_frame.f_code.co_name, trace.tb_frame.f_locals
                    field = location.get(name, field)
                    # Derive a safe location from the original validator frame, not a second business rule.
                    if not global_problem and name in ('_issue_reviews', '_qa_assignments') and isinstance(local.get('item'), dict) and local['item'].get('source_id') == local.get('sid') and isinstance(local.get('sid'), str) and local['sid'] in source_ids:
                        source_id = local['sid']
                        key = 'issue_reviews' if name == '_issue_reviews' else 'qa_assignments'
                        rows = analysis.get(key)
                        if isinstance(rows, list):
                            matches = [i for i, row in enumerate(rows) if isinstance(row, dict) and row.get('source_id') == source_id]
                            if len(matches) == 1:
                                i = matches[0]
                                field = 'analysis.' + key + '[' + str(i) + ']'
                                findings = rows[i].get('findings')
                                if key == 'issue_reviews' and isinstance(findings, list) and isinstance(local.get('finding'), dict):
                                    positions = [j for j, item in enumerate(findings) if item == local['finding']]
                                    if len(positions) == 1:
                                        field += '.findings[' + str(positions[0]) + ']'
                    trace = trace.tb_next
                # Locate the actual object in the validator's own deep copy, not an equal/fuzzy quote.
                for frame in frames:
                    local, name = frame.f_locals, frame.f_code.co_name
                    if Path(frame.f_code.co_filename) == BASE/'matrices.py' and name == '_catalog':
                        exact = identity_path(original, local.get('item')) or identity_path(original, local.get('value'))
                        if exact:
                            field, source_id = exact, None
                    if Path(frame.f_code.co_filename) != BASE/'insight.py':
                        continue
                    if name == 'check_evidence':
                        target = local.get('ref', local.get('item'))
                        exact = identity_path(original, target)
                        if exact:
                            field = exact
                            sid = target.get('source_id') if isinstance(target, dict) else None
                            source_id = sid if isinstance(sid, str) and sid in source_ids else None
                    elif name == 'validate' and message in ('表格列数不匹配。', '关键词来源或用途标签错误。', '关键词显示与结构化字段不一致。', '原文关键词未出现在所引原文中。', '归纳关键词必须标明非原文。'):
                        exact = identity_path(original, local.get('row'))
                        if exact:
                            field, source_id = exact, None
                issue = {'path': field, 'code': 'reportContractInvalid', 'message': message}
                if source_id is not None:
                    issue['sourceId'] = source_id
                    positions = [i for i, record in enumerate(prepared.get('records', [])) if isinstance(record, dict) and record.get('id') == source_id]
                    if len(positions) == 1:
                        issue['sourcePointer'] = '/records/' + str(positions[0])
                validation = {'valid': False, 'issues': [issue], 'errorCount': 1}
            write('validation.json', validation)
            print(json.dumps({'ok': True, 'outputs': ['validation.json']}))
            return
        md, page, evidence, validated = insight.render(prepared, analysis)
        insight.write_new(out / 'report.md', md)
        insight.write_new(out / 'report.html', page)
        write('evidence.json', evidence)
        write('analysis.json', validated)
        write('coverage.json', validated['computed_matrices'])
        for name, content in insight.export_matrix_tables(prepared, validated).items():
            insight.write_new(out / name, content)
    print(json.dumps({'ok': True, 'outputs': sorted(p.name for p in out.iterdir())}))

if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError):
        print('Workflow input/output validation failed; raw content withheld.', file=sys.stderr)
        sys.exit(2)
