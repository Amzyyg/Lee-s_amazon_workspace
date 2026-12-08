"""Offline coordination regression checks. No collector, network, SSH, database or credentials."""
import ast
import json
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from raw_coordination import endpoint_key, file_lock, tunnel_port
from raw_plan import PlanError, load_contracts

root = Path(__file__).parent
specs = load_contracts()
for name in ('raw_coordination.py', 'raw_collect.py', 'tunnel.py', 'yfn_raw.py'):
    ast.parse((root / name).read_text(encoding='utf-8'))
assert len({endpoint_key('test-account', s['endpoint']) for s in specs.values()}) == 98
assert len({tunnel_port(i) for i in specs}) == 98
assert 15432 not in {tunnel_port(i) for i in specs}
assert endpoint_key('a', '/one') != endpoint_key('b', '/one')
assert endpoint_key('a', '/one') != endpoint_key('a', '/two')
assert endpoint_key('a', '/one') == endpoint_key('a', '/one')
assert specs['020']['interval_seconds'] == 0.2
assert specs['070']['interval_seconds'] == 60
assert specs['012']['interval_seconds'] == 0.5
assert '082' not in specs
assert specs['119']['interval_seconds'] == 1
assert specs['156']['interval_seconds'] == 1
for interface, capacity in [('012',2),('119',1),('156',1)]:
    assert specs[interface]['method'] == 'POST'
    assert specs[interface]['bucket_capacity'] == capacity
    assert specs[interface]['rate_limit_type'] == 'token_bucket'
assert not {'096','140','141'} & specs.keys()
# 058 and 061 are user-excluded; no blocked contract remains in the local catalog.
assert '058' not in specs
assert not any(s['blocked'] for s in specs.values())
assert specs['119']['encoding'] == 'json'

# Simulate kernel locks by pathname; no Linux runtime or source credentials are needed.
held = {}
def flock(handle, flags):
    entries = held.setdefault(handle.name, {})
    if flags == 8:
        entries.pop(id(handle), None)
        return
    shared = bool(flags & 1)
    if entries and (not shared or not all(entries.values())):
        raise BlockingIOError()
    entries[id(handle)] = shared
fake = SimpleNamespace(LOCK_SH=1, LOCK_EX=2, LOCK_NB=4, LOCK_UN=8, flock=flock)
with tempfile.TemporaryDirectory() as directory, patch.dict(sys.modules, {'fcntl': fake}):
    a, b = Path(directory) / 'endpoint-a', Path(directory) / 'endpoint-b'
    with file_lock(a):
        with file_lock(b):  # Independent endpoint proceeds while endpoint A remains held.
            assert len([v for v in held.values() if v]) == 2
        try:
            with file_lock(a):
                raise AssertionError('Same endpoint admitted')
        except PlanError:
            pass
    with file_lock(a, shared=True):
        with file_lock(a, shared=True):  # Two dependent details can share stable parent data.
            try:
                with file_lock(a):
                    raise AssertionError('Parent replacement admitted')
            except PlanError:
                pass
    assert not any(held.values())
    try:
        with file_lock(a):
            raise ValueError('synthetic')
    except ValueError:
        pass
    assert not any(held.values())

    # Extract only the real token methods, replacing the network request with a stub.
    source = ast.parse((root / 'raw_collect.py').read_text())
    api_class = next(n for n in source.body if isinstance(n, ast.ClassDef) and n.name == 'RawApi')
    token_functions = [n for n in api_class.body if isinstance(n, ast.FunctionDef) and n.name in ('token','_token_locked')]
    calls = []
    def request(*args):
        assert held.get(str(Path(directory) / 'raw-token.lock')), 'Cache write not locked'
        calls.append(args)
        return 200, {'code': 200, 'data': {'accessToken':'synthetic-token', 'expiresOut':3600}}
    namespace = {'file_lock':file_lock, 'json':json, 'time':SimpleNamespace(time=lambda:1000),
                 'os':SimpleNamespace(chmod=lambda *args: None), 'PlanError':PlanError}
    exec(compile(ast.Module(body=token_functions, type_ignores=[]), '<token-cache-only>', 'exec'), namespace)
    api = SimpleNamespace(state=Path(directory), token_path=Path(directory)/'token.json',
                          config={'app_id':'synthetic','app_key':'synthetic'}, request=request)
    api._token_locked = lambda refresh=False: namespace['_token_locked'](api, refresh)
    assert namespace['token'](api) == 'synthetic-token'
    assert namespace['token'](api) == 'synthetic-token'
    assert len(calls) == 1, 'Valid cache refreshed unnecessarily'
    assert not any(held.values())

# Exercise GET transport using an in-memory opener; scalar arrays are repeated parameters, not JSON strings.
from urllib.request import Request
from urllib.parse import urlencode, parse_qs, urlsplit
from urllib.error import HTTPError
api_source = ast.parse((root / 'raw_collect.py').read_text())
api_definition = next(n for n in api_source.body if isinstance(n,ast.ClassDef) and n.name=='RawApi')
request_fn = next(n for n in api_definition.body if isinstance(n,ast.FunctionDef) and n.name=='request')
class Response:
    status=200
    def __enter__(self): return self
    def __exit__(self,*args): return None
    def read(self): return b'{"code":200,"data":{"rows":[]}}'
class Opener:
    def open(self,request,timeout):
        values=parse_qs(urlsplit(request.full_url).query)
        assert values['marketIds']==['101','202']
        assert values['page']==['1'] and values['enabled']==['false']
        assert request.data is None and request.method=='GET'
        return Response()
transport={'Request':Request,'urlencode':urlencode,'HTTPError':HTTPError,'dumps':json.dumps,
           'PlanError':PlanError,'simplejson':SimpleNamespace(loads=lambda value,**kw:json.loads(value))}
exec(compile(ast.Module(body=[request_fn],type_ignores=[]),'<get-transport-only>','exec'),transport)
api=SimpleNamespace(config={'base_url':'https://synthetic.invalid'},opener=Opener())
assert transport['request'](api,'/read',{'marketIds':[101,202],'page':1,'enabled':False},'GET')[0]==200
class JsonBodyOpener:
    def open(self,request,timeout):
        assert not urlsplit(request.full_url).query
        assert request.method=='GET' and json.loads(request.data)['marketIds']==[101,202]
        assert timeout==180
        return Response()
api.opener=JsonBodyOpener()
assert transport['request'](api,'/read',{'marketIds':[101,202]},'GET','json-body',timeout=180)[0]==200

entry = (root/'yfn_raw.py').read_text()
assert "'all'" not in entry
assert entry.index("runtime.get('execution_enabled')") < entry.index('from raw_collect import run')
engine = (root/'raw_collect.py').read_text()
assert 'collection.lock' not in engine
assert "'yfn-collection:'" not in engine
assert 'yfn-raw-endpoint:' in engine
assert 'PARENT_NOT_READY_TODAY' in engine
assert 'local_port=port' in engine
assert "'port': port" in engine
assert 'api.token(refresh=True)' not in engine
assert 'local_port=15432' in (root/'tunnel.py').read_text()  # Legacy caller remains compatible.
print(json.dumps({'coordination_checks':'passed','independent_endpoints':98,'unique_ports':98,
                  'same_endpoint_excluded':True,'siblings_can_overlap':True,'token_refresh_locked':True,
                  'network_calls':0,'collector_executions':0}))
