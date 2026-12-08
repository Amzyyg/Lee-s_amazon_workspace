"""Native Hermes config/tool verification. No model calls or messaging."""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import yaml
ROOT=Path('/opt/data/yfn-readonly-team')
receipt=json.loads((ROOT/'installation-receipt.json').read_text())
checks=[]
child=r'''
import os,sys,json,pathlib,socket
# Native Hermes imports only. Do NOT add the private SDK deps into Hermes' process.
sys.path.insert(0,'/opt/hermes')
def audit(event,args):
 if event=='socket.connect':raise RuntimeError('NETWORK_NOT_ALLOWED_DURING_NATIVE_TOOL_CHECK')
sys.addaudithook(audit)
from hermes_cli.config import load_config
from tools.mcp_tool import discover_mcp_tools,shutdown_mcp_servers
from hermes_cli.tools_config import _get_platform_tools
from model_tools import get_tool_definitions
home=pathlib.Path(os.environ['HERMES_HOME']);cfg=load_config()
assert cfg['memory']['memory_enabled'] is False and cfg['memory']['user_profile_enabled'] is False
assert cfg['auxiliary']['background_review']['enabled'] is False
assert set(cfg['mcp_servers'])=={'yfn_readonly'}
assert len(cfg['skills']['auto_load'])==5
for name in cfg['skills']['auto_load']:
 assert (home/'skills'/name/'SKILL.md').is_file()
expected={'mcp__yfn_readonly__'+n for n in ['catalog','schema','query','aggregate','business_reference']}
try:
 discovered=set(discover_mcp_tools());assert discovered==expected, 'MCP_SCHEMA_SET'
 modes={}
 for platform in ['cli','feishu','cron','desktop','api_server']:
  enabled=_get_platform_tools(cfg,platform)
  defs=get_tool_definitions(enabled_toolsets=sorted(enabled),disabled_toolsets=cfg['agent']['disabled_toolsets'],quiet_mode=True)
  names={x['function']['name'] for x in defs};assert names==expected, 'UNEXPECTED_TOOL_SURFACE'
  modes[platform]=len(names)
 print(json.dumps({'profile':home.name,'native_config_loaded':True,'mcp_discovered':len(discovered),'platform_tool_counts':modes,'only_readonly_mcp':True,'skills_auto_load':cfg['skills']['auto_load'],'memory_disabled':True,'model_config_present':bool(cfg['model'].get('default')),'model_called':False}))
finally:shutdown_mcp_servers()
'''
for role in receipt['profiles']:
    env={**os.environ,'HERMES_HOME':'/opt/data/profiles/'+role,'PYTHONDONTWRITEBYTECODE':'1','HERMES_ENABLE_PROJECT_PLUGINS':'0'}
    r=subprocess.run([sys.executable,'-B','-c',child],env=env,cwd='/opt/hermes',text=True,capture_output=True,timeout=40)
    (ROOT/('verify-'+role+'.log')).write_text(r.stdout+'\n'+r.stderr)
    (ROOT/('verify-'+role+'.log')).chmod(0o600)
    if r.returncode:
        # Only return fixed exception type/guard label, never full runtime diagnostics.
        print(json.dumps({'status':'FAIL','profile':role,'reason':'native_loader_or_tools_failed','log_retained':True}))
        raise SystemExit(1)
    lines=[x for x in r.stdout.splitlines() if x.startswith('{"profile"')]
    if len(lines)!=1:raise RuntimeError('VERIFICATION_RECEIPT_MISSING')
    checks.append(json.loads(lines[0]))

# Protocol interoperability test using the isolated official client and real stdio server.
sys.path.insert(0,str(ROOT/'deps'))
from mcp import ClientSession,StdioServerParameters
from mcp.client.stdio import stdio_client
async def protocol():
    params=StdioServerParameters(command='/opt/hermes/.venv/bin/python3',args=['-B',str(ROOT/'erp_readonly.py')],env={'HERMES_HOME':'/opt/data/profiles/amazon-director','PYTHONDONTWRITEBYTECODE':'1'})
    async with stdio_client(params) as (read,write):
        async with ClientSession(read,write) as session:
            await session.initialize()
            tools=await session.list_tools()
            assert {t.name for t in tools.tools}=={'catalog','schema','query','aggregate','business_reference'}
            def unpack(r):
                if r.structuredContent is not None:return r.structuredContent
                return json.loads(next(c.text for c in r.content if getattr(c,'type',None)=='text'))
            cat=unpack(await session.call_tool('catalog',{}));assert len(cat['datasets'])==30
            ref=unpack(await session.call_tool('business_reference',{'name':'经营规则.md'}));assert '09:00' in ref['content'] and '17:00' in ref['content']
            bad=unpack(await session.call_tool('query',{'dataset':'ops.service_credential','columns':['secret'],'filters':{}}));assert bad['error']=='dataset_not_allowed'
            # One bounded real DB read attempt; no write probe or model calls.
            data=unpack(await session.call_tool('schema',{'dataset':'shops'}))
            return {'stdio_tools':len(tools.tools),'catalog_datasets':len(cat['datasets']),'business_reference_ok':True,'unauthorized_dataset_rejected':True,'database_read_succeeded':'columns' in data,'database_error':data.get('error'),'database_sqlstate':data.get('sqlstate')}
protocol_result=asyncio.run(protocol())
protected_ok=all(Path(f).is_file() and hashlib.sha256(Path(f).read_bytes()).hexdigest()==h for f,h in receipt['protected_hashes'].items())
config_ok=all(Path(f).is_file() and hashlib.sha256(Path(f).read_bytes()).hexdigest()==h for f,h in receipt['created_config_hashes'].items())
if not protected_ok or not config_ok:raise RuntimeError('PROTECTED_FILES_CHANGED')
result={'status':'PASS_CONFIG_AND_TOOL_ISOLATION' if not protocol_result['database_read_succeeded'] else 'PASS','profiles':checks,'protocol':protocol_result,'protected_files_unchanged':True,'config_files_unchanged':True,'model_calls':0,'business_writes':0,'schedules_created':0,'feishu_messages_sent':0}
(ROOT/'verification-result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');(ROOT/'verification-result.json').chmod(0o600)
print(json.dumps(result))
