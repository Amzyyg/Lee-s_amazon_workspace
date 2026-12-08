"""One-shot guarded installer. Payload only through stdin; never print secrets."""
import copy
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import yaml

HOME=Path('/opt/data')
ROOT=HOME/'yfn-readonly-team'
ROLES={'amazon-director':'amazon-daily-director','amazon-operations':'amazon-product-operations',
       'amazon-advertising':'amazon-ad-analysis','amazon-inventory':'amazon-stock-logistics',
       'amazon-profit':'amazon-profit-diagnosis','amazon-experience':'amazon-product-experience',
       'amazon-intelligence':'amazon-market-intelligence'}
COMMON=['amazon-readonly-foundation','amazon-data-quality','amazon-recommendation-followup']
TOOLS=['catalog','schema','query','aggregate','business_reference']

def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def write_new(p,data):
    if p.exists() or p.is_symlink():raise RuntimeError('TARGET_EXISTS')
    p.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    fd=os.open(str(p),os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())

p=json.load(sys.stdin)
if set(p)!={'database','ca','query_skill','expected_hashes'}:raise RuntimeError('PAYLOAD_SHAPE')
db=p['database']
if db.get('user')!='hermes_reader' or db.get('dbname')!='yfn_data' or db.get('port')!=25432 or len(db.get('password',''))<32:raise RuntimeError('READONLY_CREDENTIAL_GUARD')
if 'PRIVATE KEY' in p['ca'] or not p['ca'].startswith('-----BEGIN CERTIFICATE-----'):raise RuntimeError('INVALID_CA')
if not (ROOT/'offline-check.sdk.log').is_file() or '"status": "PASS"' not in (ROOT/'offline-check.sdk.log').read_text():raise RuntimeError('OFFLINE_TEST_REQUIRED')
if os.environ.get('HERMES_MANAGED_DIR') or Path('/etc/hermes/config.yaml').exists():raise RuntimeError('MANAGED_OVERRIDE_REQUIRES_REVIEW')
global_cfg=HOME/'config.yaml';global_hash=digest(global_cfg);global_data=yaml.safe_load(global_cfg.read_text())
model=global_data.get('model')
if not isinstance(model,dict) or not all(isinstance(model.get(k),str) and model[k] and '${' not in model[k] for k in ['default','base_url','api_key']):raise RuntimeError('MODEL_CONFIG_NOT_SELF_CONTAINED')
# Copy only the current primary model routing, not channel/MCP/plugin settings.
model_keys={'default','provider','base_url','api_key','api_mode','context_length'}
model_copy={k:copy.deepcopy(v) for k,v in model.items() if k in model_keys}
tracked={global_cfg:global_hash}
for item in ['.env','auth.json','active_profile']:
    f=HOME/item
    if f.is_file():tracked[f]=digest(f)
for role,special in ROLES.items():
    d=HOME/'profiles'/role
    if not d.is_dir() or (d/'config.yaml').exists() or (d/'config.yaml').is_symlink():raise RuntimeError('PROFILE_CONFIG_CONFLICT')
    if any((d/'hooks').glob('*')):raise RuntimeError('PROFILE_HOOKS_REQUIRE_REVIEW')
    for f in [d/'SOUL.md',d/'.env']:
        if not f.is_file():raise RuntimeError('PROFILE_BASELINE_MISSING')
        tracked[f]=digest(f)
    for sid in COMMON+[special]:
        f=d/'skills'/sid/'SKILL.md'
        if not f.is_file():raise RuntimeError('SKILL_MISSING')
        tracked[f]=digest(f)
    for f in (d/'skills/amazon-readonly-foundation/references').glob('*.md'):tracked[f]=digest(f)
    if (d/'skills/yfn-readonly-queries').exists():raise RuntimeError('QUERY_SKILL_EXISTS')
for rel,h in p['expected_hashes'].items():
    target=HOME/rel
    if not str(target).startswith(str(HOME/'profiles')+'/') or '..' in Path(rel).parts or not target.is_file() or digest(target)!=h:raise RuntimeError('EXPECTED_PROFILE_CONTENT_CHANGED')
# Builtin module only, no Hermes runtime/CLI import.
sys.path.insert(0,'/opt/hermes')
from toolsets import TOOLSETS
builtins=sorted(TOOLSETS)
platforms=set((global_data.get('platform_toolsets') or {}).keys())|{'cli','feishu','cron','desktop','api_server','acp','telegram','discord','slack','webhook'}
for n in builtins:
    if n.startswith('hermes-'):platforms.add(n[7:])
# Disable even bundled plugins in these profiles; keep main assistant untouched.
disabled_plugins=set()
for base in [Path('/opt/hermes/plugins'),HOME/'plugins']:
    for pattern in ['*/plugin.yaml','*/*/plugin.yaml']:
        for f in base.glob(pattern):
            d=yaml.safe_load(f.read_text()) or {}
            disabled_plugins.add(str(f.parent.relative_to(base)))
            if isinstance(d,dict) and isinstance(d.get('name'),str):disabled_plugins.add(d['name'])
configs={}
for role,special in ROLES.items():
    d=HOME/'profiles'/role
    cfg={
      'model':copy.deepcopy(model_copy),
      'toolsets':['yfn_readonly'],
      'platform_toolsets':{n:['yfn_readonly'] for n in sorted(platforms)},
      'agent':{'disabled_toolsets':builtins,'max_turns':25},
      'memory':{'memory_enabled':False,'user_profile_enabled':False,'provider':'','nudge_interval':0,'write_approval':True},
      'skills':{'auto_load':COMMON+[special,'yfn-readonly-queries'],'external_dirs':[],
                'project_discovery':False,'trusted_project_dirs':[],'inline_shell':False,'write_approval':True},
      'plugins':{'enabled':[],'disabled':sorted(disabled_plugins)},
      'auxiliary':{'background_review':{'enabled':False},'title_generation':{'enabled':False}},
      'tools':{'tool_search':{'enabled':'off'}},
      'mcp':{'auto_reload':False},
      'mcp_servers':{'yfn_readonly':{
        'command':'/opt/hermes/.venv/bin/python3','args':['-B',str(ROOT/'erp_readonly.py')],
        'cwd':str(ROOT),'env':{'HERMES_HOME':str(d),'PYTHONDONTWRITEBYTECODE':'1','PYTHONNOUSERSITE':'1'},
        'enabled':True,'timeout':25,'connect_timeout':20,'supports_parallel_tool_calls':False,
        'sampling':{'enabled':False},'elicitation':{'enabled':False},
        'tools':{'include':TOOLS,'resources':False,'prompts':False}
      }}
    }
    encoded=yaml.safe_dump(cfg,allow_unicode=True,sort_keys=False).encode('utf8')
    if db['password'].encode() in encoded:raise RuntimeError('DATABASE_SECRET_IN_PROFILE')
    configs[d/'config.yaml']=encoded
if any(digest(f)!=h for f,h in tracked.items()):raise RuntimeError('BASELINE_CHANGED_BEFORE_WRITE')
for f in [ROOT/'private/database.json',ROOT/'private/hermes-db-ca.crt',ROOT/'private/query.lock',ROOT/'installation-receipt.json']:
    if f.exists():raise RuntimeError('DEPLOYMENT_ALREADY_CONFIGURED')
write_new(ROOT/'private/database.json',(json.dumps(db,indent=2)+'\n').encode())
write_new(ROOT/'private/hermes-db-ca.crt',p['ca'].encode())
write_new(ROOT/'private/query.lock',b'')
for target,content in configs.items():
    write_new(target,content)
    write_new(target.parent/'skills/yfn-readonly-queries/SKILL.md',p['query_skill'].encode())
if any(digest(f)!=h for f,h in tracked.items()):raise RuntimeError('PROTECTED_CONTENT_CHANGED')
receipt={'status':'configured_pending_runtime_validation','profiles':list(ROLES),
 'builtin_toolsets_disabled':len(builtins),'mcp_tools':TOOLS,'credentials_transferred':'hermes_reader_only',
 'model_copied_without_echo':True,'protected_content_unchanged':True,
 'protected_hashes':{str(f):h for f,h in tracked.items()},
 'created_config_hashes':{str(f):digest(f) for f in configs},
 'schedules_created':False,'feishu_messages_sent':False,'services_restarted':False,'erp_connected':False}
write_new(ROOT/'installation-receipt.json',(json.dumps(receipt,indent=2)+'\n').encode())
print(json.dumps({k:v for k,v in receipt.items() if k not in ('protected_hashes','created_config_hashes')}))
