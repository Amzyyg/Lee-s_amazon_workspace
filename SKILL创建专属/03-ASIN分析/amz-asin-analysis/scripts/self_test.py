"""Offline acceptance of C01–C21 and both public report entry points."""
from __future__ import annotations

import argparse
from copy import deepcopy
from datetime import datetime
from decimal import Decimal as D
from html import unescape
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode=True
from data import (TABLES, VERSION, TZ, normalize, normalize_table, enrich_ad, number, to_optional_float, relay_plan,
                  recent_actions, json_text, json_read, identity, load_inputs, preflight)
from fixtures import SCOPE, END, ad, bundle, coverage, day, facts, plan, sale, sample_tables, setup
from engine import analyze, bridge, poisson
from advertising import heuristic
from render_one_pager import ACTIONS, NOTE, render
import fetch_mart as fetch

ROOT=Path(__file__).resolve().parents[1]
TESTS={}

def case(id):
    def register(func): TESTS[id]=func; return func
    return register


def rejects(func, message):
    try: func()
    except (ValueError, FileExistsError, fetch.FetchError) as error: assert message in str(error),str(error)
    else: raise AssertionError('Expected rejection: '+ message)


def judgment(f, **changes):
    j=dict(schema_version=VERSION,scope={k:f['meta'][k] for k in SCOPE},status=f['business_lines'][0],
           core_conclusion=f['business_lines'][1],actions=[],factor_comments={})
    return dict(j,**changes)


def action(kind,target,reason,**changes):
    return dict(dict(kind=kind,target=target,reason_code=reason,comment=ACTIONS[kind][1],review_after='下次可比日报'),**changes)


@case('C01')
def account(_):
    t=setup(include_coverage=True)
    t['sales'] += [dict(sale(),source_account='other',sales=99999)]
    f=analyze(normalize(bundle(t,file=False),SCOPE))
    assert f['periods']['d']['totals']['sales']==100 and f['inventory']['pool']['markets']==['DE','FR']
    rejects(lambda:facts(t),'conflicting source_account')


@case('C02')
def nullable(work):
    assert [number(x) for x in ('',None,'N/A','0','0.0010000000000001')]==[None,None,None,0,D('0.0010000000000001')]
    for value in (True,'NaN','Infinity','seven'):
        rejects(lambda:to_optional_float(value),'numeric')
    path=work/'utf8.csv'; path.write_text('market_id,asin,business_date,units\nDE,SAMPLEASIN,'+day(0)+',0\n',encoding='utf-8-sig')
    data=load_inputs(cli_inputs(sales=str(path)),SCOPE)
    assert data['tables']['sales'][0]['source_account']==SCOPE['source_account'] and data['tables']['sales'][0]['units']==0
    rows=normalize_table([ad(cost=None,ad_spend='1.005')],'ad_daily',SCOPE,True)
    assert rows[0]['cost']==D('1.005')
    rejects(lambda:normalize_table([ad(cost=0,ad_spend=1)],'ad_daily',SCOPE,True),'conflicts')


@case('C03')
def replay(_):
    s=sale()
    assert len(normalize_table([s,s,dict(s,row_no=2)],'sales',SCOPE,True))==2
    rejects(lambda:normalize_table([s,dict(s,units=7)],'sales',SCOPE,True),'conflicting duplicate')
    p=dict(source_account=SCOPE['source_account'],market_id='DE',asin=SCOPE['asin'],kind='deal',entity_key='example',batch_id='99',page_no='1',product_ordinal='2')
    assert len(normalize_table([dict(p,shop_name='X'),dict(p,shop_name='Y'),dict(p,product_ordinal=3)],'promotions',SCOPE,True))==2
    a=ad(kind='target',asin=SCOPE['asin'],target_id='A')
    left=normalize_table([a],'ad_daily',SCOPE,True); right=normalize_table([dict(a,source_expression='matched')],'ad_details',SCOPE,True)
    enriched=enrich_ad(left,right,SCOPE['asin'],True)
    assert len(enriched)==1 and enriched[0]['cost']==85 and enriched[0]['source_expression']=='matched'
    rejects(lambda:enrich_ad(left*2,right,SCOPE['asin'],True),'Ambiguous')


@case('C04')
def coverage_modes(_):
    no_d=[sale(n,m) for n in range(1,36) for m in ('DE','FR')]
    p=setup(sales=no_d,include_coverage=True)
    result=facts(p); assert result['periods']['d']['totals']['units']==0 and result['coverage']['confirmed_zero_dates']==[day(0)]
    p['coverage'][0]['projected_at']=None; assert not facts(p)['action_gates']['core_judgment_allowed']
    p['coverage']=[]; assert not facts(p)['action_gates']['core_judgment_allowed']
    del p['coverage']; assert not facts(p)['action_gates']['core_judgment_allowed']
    p['sales'].append(sale()); assert facts(p)['action_gates']['core_judgment_allowed']
    rejects(lambda:normalize(bundle(p,file=False),SCOPE),'core coverage')


@case('C05')
def clean_window(_):
    p=setup(sales=[sale(0,units=300)]+[sale(n) for n in range(2,36) if n!=7]); f=facts(p)
    assert f['periods']['prev_7d']['daily_avg']['units']==5 and f['periods']['prev_14d']['state']=='partial'
    assert f['periods']['prev_day']['totals']['units'] is None and f['periods']['same_weekday']['totals']['units'] is None
    assert set(f['periods']['prior_7d']['dates']).isdisjoint(f['periods']['recent_7d']['dates'])


@case('C06')
def seasons(_):
    assert poisson(D(2))==(0,5)
    t=setup(); t['sales']=[dict(r,units=2) for r in t['sales']]; t['sales'][0]['units']=1
    assert facts(t)['business_lines'][2]=='今日正常，不用动'
    for change in (dict(units=0),dict(orders=0)):
        t=setup(); t['sales'][0].update(change)
        assert facts(t,stage='peak')['sales_profit']['peak_zero']
    t=setup(sales=[sale(n,m,units=0,orders=0) for n in range(36) for m in ('DE','FR')])
    assert facts(t)['inventory']['consumption_triggers']['over_60']


@case('C07')
def stock_pressure(_):
    assert not facts(setup(available=600))['inventory']['consumption_triggers']['over_60']
    assert facts(setup(available=601))['inventory']['consumption_triggers']['over_60']
    t=setup(ledger=[]); t['inventory'][0].update(age_91_180=1,age_over_180=None)
    inv=facts(t,remaining=0)['inventory']
    assert inv['active_velocity'] is None and inv['age_buckets']['age_over_180'] is None and inv['consumption_triggers']['aged']
    assert facts(remaining=0)['inventory']['consumption_triggers']['season_end']


@case('C08')
def shared_pool(_):
    t=setup(available=100,include_coverage=True)
    t['inventory'] += [dict(t['inventory'][0],region='UK',warehouse_id='UK1',available=300)]
    assert facts(t)['inventory']['dos']==10
    t['sales']=[r for r in t['sales'] if (r['market_id'],r['business_date'])!=('FR',day(1))]
    assert facts(t)['inventory']['active_velocity']==D(65)/7
    next(r for r in t['coverage'] if (r['market_id'],r['business_date'])==('FR',day(1)))['projected_at']=None
    assert facts(t)['inventory']['active_velocity'] is None
    assert 'market_regions' in fetch.QUERIES['coverage']


@case('C09')
def ledger_country(_):
    t=setup()
    for row in t['ledger'][:3]: row.update(ending_balance=0,warehouse_id='FC123')
    t['ledger'][3]['warehouse_id']=None
    inv=facts(t)['inventory']; assert inv['active_days']==4 and inv['active_velocity']==10
    t['ledger'][0]['country']='PL'; inv=facts(t)['inventory']; assert inv['active_velocity'] is None and inv['unresolved_ledger']
    assert 'warehouse_id' not in fetch.QUERIES['ledger'].split(' WHERE ',1)[1]


def cli_inputs(**changes):
    from data import FILE_TABLES
    args=dict.fromkeys((*FILE_TABLES,'bundle','relay_plan'))
    return SimpleNamespace(**dict(args,**changes))


@case('C10')
def provenance(work):
    t=setup(include_coverage=True)
    files={}
    for k in ('sales','shops','inventory','domestic','ledger','coverage'):
        path=work/(k+'.json'); path.write_text(json_text(t[k]),encoding='utf-8'); files[k]=str(path)
    plan_path=work/'plan.json'; bundle_path=work/'bundle.json'
    def both(rows):
        plan_path.write_text(json_text(rows),encoding='utf-8'); bundle_path.write_text(json_text(bundle(t,rows,file=False)),encoding='utf-8')
        f1=analyze(load_inputs(cli_inputs(**files,relay_plan=str(plan_path)),SCOPE))
        f2=analyze(load_inputs(cli_inputs(bundle=str(bundle_path),relay_plan=str(plan_path)),SCOPE))
        for k in ('relay','relay_provenance'): assert f1['inventory'][k]==f2['inventory'][k]
        return f1
    def check(rows,days,keys,reached,brake=False):
        f=both(rows); i=f['inventory']; assert i['relay']['continuous_days']==days and i['relay_provenance']['selected_plan_ids']==keys
        assert f['action_gates']['budget_expansion_allowed']==reached and f['action_gates']['stockout_brake_active']==brake
        return f
    check([],12,[],False)
    a,b=plan('A'),plan('B','fc_transfer'); f=check([a,b],42,['A'],False)
    assert f['inventory']['relay_provenance']['overlap_status']=='cross_bucket_overlap_unverified'
    check([dict(a,disjoint_confirmed=True),dict(b,disjoint_confirmed=True)],42,['A'],False)
    check([dict(a,lot_id='LA'),dict(b,lot_id='LB')],42,['A'],False)
    av,bv=dict(a,lot_id='LA',disjoint_confirmed=True),dict(b,lot_id='LB',disjoint_confirmed=True)
    check([bv,av],72,['A','B'],True)
    c=plan('C','fc_transfer',qty=100); check([c,av,bv],72,['A','B'],True)
    check([dict(a,quantity=600),b],72,['A'],True)
    po,purchase=plan('P','domestic_po'),plan('Q','domestic_purchase')
    check([po,purchase],42,['P'],False)
    check([dict(po,lot_id='P',disjoint_confirmed=True),dict(purchase,lot_id='Q',disjoint_confirmed=True)],72,['P','Q'],True)
    check([plan('D','domestic_available',qty=400)],52,['D'],True)
    check([plan('Z',n=30,qty=600)],12,[],False,True)
    s1=plan('S1',qty=150,lot_id='S',split_delivery=True); s2=plan('S2',n=20,qty=150,lot_id='S',split_delivery=True)
    check([s1,s2],42,['S1','S2'],False)
    for rows in ([av,dict(bv,lot_id='LA')],[s1,dict(s2,split_delivery=False)],[s1,dict(s2,available_date=s1['available_date'])],
                 [s1,dict(s2,region='UK')],[a,a]): rejects(lambda:both(rows),'uplicate')
    rejects(lambda:both([plan('L',qty=601)]),'source-bucket balance')
    rejects(lambda:both([plan('D1','domestic_po',qty=400),plan('D2','domestic_po',qty=300,region='UK')]),'source-bucket balance')
    rejects(lambda:both([dict(a,split_delivery=True)]),'requires lot_id')
    rejects(lambda:both([dict(a,lot_id=' ')]),'non-empty string')
    rejects(lambda:both([dict(a,disjoint_confirmed='true')]),'JSON boolean')
    unavailable=setup(); unavailable['inventory'][0]['inbound']=None
    assert not facts(unavailable,[a])['action_gates']['budget_expansion_allowed']


@case('C11')
def clearance(_):
    f=facts(plan=[plan('Late',n=30)],stage='clearance')
    assert not f['action_gates']['stockout_brake_active'] and not f['action_gates']['restock_prompts_allowed'] and f['action_gates']['budget_expansion_allowed']
    for t in (setup(available=0),setup(shops=[]),setup(ledger=[])):
        assert not facts(t,stage='clearance')['action_gates']['budget_expansion_allowed']


@case('C12')
def break_even(_):
    p=setup(); a=facts(p)['advertising']; assert a['operational_acoas_band']==[D('.1'),D('.2')]
    assert a['breakeven_acoas']==D('.3') and a['effective_acoas_ceiling']==D('.2')
    assert facts(p,stage='pre_peak')['advertising']['effective_acoas_ceiling']==D('.3')
    assert facts(setup(available=601))['advertising']['effective_acoas_ceiling']==D('.3')
    p['sales']=[dict(r,net_profit=-10) for r in p['sales']]; assert facts(p)['advertising']['effective_acoas_ceiling']==D('.08')
    p['sales']=[dict(r,sales=0) for r in p['sales']]; assert facts(p)['advertising']['effective_acoas_ceiling'] is None


@case('C13')
def adaptive(_):
    def data(clicks,orders):
        hist=[sale(n,clicks=clicks if n==1 else 0,ad_orders=orders if n==1 else 0) for n in range(31)]
        return setup(sales=hist,ad_rows=[ad(n,'product',asin=SCOPE['asin']) for n in range(1,31)])
    assert facts(data(4,3))['advertising']['baseline']['review_clicks'] is None
    assert facts(data(30,30))['advertising']['baseline']['review_clicks'] is None
    assert facts(data(15,3))['advertising']['baseline']['review_clicks']==14
    assert facts(data(15,6))['advertising']['baseline']['review_clicks']==10
    assert facts(data(120,1))['advertising']['baseline']['review_clicks']>80
    t=data(35,0); t['sales'][20].update(clicks=15,ad_orders=7)
    assert facts(t)['advertising']['baseline']['window']==30 and facts(t)['advertising']['baseline']['qualified']
    t=data(0,0)
    for r in t['sales']: r['clicks']=None
    assert facts(t)['advertising']['baseline']['source']=='072'
    for r in t['sales']: del r['clicks']
    assert facts(t)['advertising']['baseline']['source']=='product' and facts(t)['advertising']['baseline']['qualified']


@case('C14')
def cooldown(_):
    def m(offset=0, clicks=2, base=3, cost='1.6', **changes):
        return normalize_table([ad(offset,'target',target_id='X',clicks=clicks,cost=cost,**changes)]+
                               [ad(n,'target',target_id='X',clicks=base,cost=base) for n in range(offset+1,offset+8)],'ad_daily',SCOPE,True)
    assert heuristic(m(1),END,'target','EUR')['action_date']==day(1)
    assert heuristic(m(clicks=1,base=1,cost='.8'),END,'target','EUR') is None
    assert heuristic(m(clicks=1,base=3,cost='2.4'),END,'target','EUR')['kind']=='suspected_spend'
    assert heuristic(m(clicks=1,base=1,cost='.8',state='paused'),END,'target','EUR')['kind']=='suspected_spend'
    candidate=dict(action_date=day(-1),action_type='budget_change',description='changed',executed=True,campaign_id='A')
    t=sample_tables(); f=facts(t, actions=recent_actions([candidate],END)); assert f['advertising']['campaigns'][0]['cooldown']['review_after']==day(-4)
    r=dict(candidate,action_date=day(3),review_after=day(0)); assert not facts(t,actions=recent_actions([r],END))['advertising']['cooldowns']
    r=dict(candidate,executed=False); assert not facts(t,actions=recent_actions([r],END))['advertising']['cooldowns']


@case('C15')
def complete_ads(_):
    d=ad(0,'product',asin=SCOPE['asin']); rows=[d,ad(group=None),ad(kind='placement',group=None,placement='unknown')]
    rows += [ad(kind='target',target_id=str(i),cost=i,ad_orders=0) for i in range(1,40)]
    rows += [ad(kind='target',group='Other',target_id='excluded'),ad(kind='target',asin='OTHER',target_id='excluded')]
    rows += [ad(kind=k,target_id='X',search_term='Same') for k in ('search_keyword','search_target','search_term')]
    f=facts(setup(ad_rows=rows)); a=f['advertising']
    assert len(a['targets'])==39 and a['targets'][0]['target_id']=='39' and len(a['search_terms'])==3 and len(a['placements'])==1 and len(a['campaigns'])==1
    assert {r['source_report_kind'] for r in a['search_terms']}=={'search_keyword','search_target','search_term'}


@case('C16')
def money_bridge(_):
    p=setup(); p['sales'][0].update(units=0,actual_sales=0,net_profit='-1.9981',ad_spend='17.994',refund_amount='0.9999')
    f=facts(p); a,b=f['sales_profit']['bridges'].values()
    assert list(a['raw'].values())[:2]==[D(-90),D(0)] and a['note']=='当日0件无成交单价变动'
    for result in (a,b):
        assert sum(result['display'].values())==result['display_net_delta'] and sum(result['raw'].values())==result['net_delta']
        assert isinstance(json.loads(json_text(result))['net_delta'],str)
    p['sales'][0]['actual_sales']=1; a=facts(p)['sales_profit']['bridges']['day_vs_prev_7d']
    assert not a['complete'] and list(a['raw'].values())[0] is None and a['net_residual'] is not None
    p['sales']=[dict(r,units=0) if r['business_date']!=day(0) else r for r in p['sales']]
    assert not facts(p)['sales_profit']['bridges']['day_vs_prev_7d']['complete']


@case('C17')
def placements(_):
    a=facts(sample_tables())['advertising']; assert a['budget_candidates'] and a['placements'][0]['bid_adjustment']=='10'
    assert a['placements'][0]['bid_adjustment_name']=='源单位'
    assert a['campaigns'][0]['prev_7d']['utilization']==D('.85')


@case('C18')
def render_gates(work):
    t=sample_tables(); f=facts(t); j=judgment(f)
    obj=f['advertising']['campaigns'][0]; target=dict(type='campaign',key=obj['key'])
    e=action('expand_budget',target,'budget_candidate')
    assert not f['action_gates']['stockout_brake_active']
    rejects(lambda:render(f,judgment(f,actions=[e])),'Budget expansion')
    rejects(lambda:render(f,judgment(f,actions=[action('inspect',target,'inspect',comment='建议把日预算提高')])),'Budget expansion')
    rejects(lambda:render(f,judgment(f,actions=[action('inspect',target,'inspect',comment='多拿流量，今天投两倍钱')])),'Unsupported')
    late=facts(t,plan=[plan('L',n=30)]); rejects(lambda:render(late,judgment(late,actions=[e])),'Budget expansion')
    rejects(lambda:render(f,dict(j,scope=dict(j['scope'],asin='other'))),'scope')
    rejects(lambda:render(f,dict(j,core_conclusion='证据编号')),'Forbidden')
    tbl=next(x for x in f['report_tables'] if x['key']=='metrics'); key='metrics:'+tbl['rows'][0]['key']
    rejects(lambda:render(f,dict(j,factor_comments={key:dict(comment='核对订单和每单件数是否同向变化。',claims={'d':'999999'})})),'displayed value')
    good=facts(t,plan=[plan('A',qty=600)]); assert good['action_gates']['budget_expansion_allowed']; render(good,judgment(good,actions=[e]))
    output=work/'collision'; output.write_text('keep',encoding='utf-8')
    rejects(lambda:preflight((work/'other',output),False),'exists'); assert output.read_text()=='keep'
    assert preflight((work/'other',output),True)[1]==output.resolve()
    rejects(lambda:preflight((output,),True,(output,)),'distinct')


class Extract(HTMLParser):
    def __init__(self): super().__init__(convert_charrefs=True); self.rows=[]; self.cells=None; self.cell=None; self.modules=0
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs); assert tag not in ('script','iframe','link','img')
        assert not any(k.startswith('on') or k in ('src','href') for k in attrs)
        if tag=='section': self.modules+=1
        if tag=='tr': self.cells=[]
        if tag in ('td','th'): self.cell=''
    def handle_data(self,data):
        if self.cell is not None: self.cell+=data
    def handle_endtag(self,tag):
        if tag in ('td','th'): self.cells.append(self.cell); self.cell=None
        if tag=='tr': self.rows.append(self.cells); self.cells=None


def parity(page,md):
    parser=Extract(); parser.feed(page)
    rows=[[unescape(v.strip()) for v in x.strip('|').split('|')] for x in md.splitlines() if x.startswith('| ') and not x.startswith('| ---')]
    assert parser.modules==4 and parser.rows==rows and len(rows)>20
    assert 'overflow-x:auto' in page and '@media (max-width:640px)' in page and page.count('class="summary-line"') in (3,4)
    assert 'CAVEATS_HTML' not in page and 'default-src' in page
    return len(rows)


@case('C19')
def safe_html(_):
    t=sample_tables(); t['listings'][0]['title']='<img src=x onerror=alert(1)> | [link](https://example.invalid)'
    f=facts(t); page,md=render(f,judgment(f)); parity(page,md)
    assert '&lt;img' in page and '&#124;' in md and '此项未提供。' in page
    assert len(f['sales_profit']['listing_rows'])==2 and f['sales_profit']['listing_rows'][1]['sale_price']==D('20.99')
    t['coverage']=[]; f=facts(t); page,md=render(f,judgment(f,data_note=NOTE)); assert page.count('class="summary-line"')==4


@case('C20')
def adapters(_):
    cfg=fetch.settings(env=dict(PGHOST='example.invalid',PGPORT='5432',PGDATABASE='sample',PGUSER='reader',PGPASSWORD='synthetic',PGSSLMODE='disable'))
    rejects(lambda:fetch.settings(env={k:v for k,v in cfg.items() if k!='PGPASSWORD'}),'PGPASSWORD')
    assert fetch.tls_context(cfg) is False
    assert not fetch.tls_context(dict(cfg,PGSSLMODE='verify-ca')).check_hostname
    c=fetch.tls_context(dict(cfg,PGSSLMODE='verify-full')); assert c.check_hostname and c.verify_mode==ssl.CERT_REQUIRED
    with patch('ssl.create_default_context', wraps=ssl.create_default_context) as mock:
        rejects(lambda:fetch.tls_context(dict(cfg,PGSSLMODE='verify-ca',PGSSLROOTCERT='absent-synthetic-ca.pem')),'PGSSLROOTCERT')
        assert mock.call_args.kwargs['cafile']=='absent-synthetic-ca.pem'
    assert len(fetch.RELATIONS)==15 and 'SELECT *' not in ' '.join(fetch.QUERIES.values())
    with patch.dict(os.environ,{'PGSERVICE':'na','PGSERVICEFILE':'na','PGPASSFILE':'na','NODE_PATH':'retained'}):
        clean=fetch.env_for(cfg); assert 'PGSERVICE' not in clean and 'PGSERVICEFILE' not in clean and clean['PGPASSFILE']==os.devnull and clean['NODE_PATH']=='retained'
    binding=fetch.scoped_bindings(bundle()['meta'])
    class Driver:
        def __init__(self,code='42501',core=False): self.log=[]; self.code=code; self.aborted=False; self.core=core
        def connect(self,**params): assert params.get('connection_timeout',params.get('connect_timeout',params.get('timeout')))==10; return self
        def close(self): self.log.append('closed')
        def cursor(self): return self
        def execute(self,cmd,args=None):
            self.log.append(cmd)
            if cmd.startswith('ROLLBACK TO SAVEPOINT'): self.aborted=False
            assert not self.aborted
            if cmd==fetch.PRIVILEGES:
                self.output=tuple(k!='listings' and not (self.core and k=='coverage') for k in fetch.RELATIONS)
            elif 'mart.reporting_ad_details' in cmd:
                self.aborted=True; e=RuntimeError({'C':self.code}); raise e
            elif args:
                self.output=('[{"value":"0.01234567890123456789","nullable":null}]',)
        def fetchone(self): return self.output
    for name in fetch.ADAPTERS[:3]:
        fake=Driver(); r=fetch.run_driver(fake,name,cfg,dict(binding)); assert r['ad_details'] is r['listings'] is None
        assert json.loads(r['transit'])==[{'value':'0.01234567890123456789','nullable':None}] and fake.log[-2:] == ['COMMIT','closed']
        for code in ('42703','57014'):
            rejects(lambda:fetch.run_driver(Driver(code),name,cfg,dict(binding)),code)
        rejects(lambda:fetch.run_driver(Driver(core=True),name,cfg,dict(binding)),'Core mart permission denied')
    script=fetch.psql_program(); assert script.count('BEGIN ISOLATION LEVEL')==1 and ':SQLSTATE' in script and 'ROLLBACK TO SAVEPOINT' in script
    output='\n'.join('UNAVAILABLE '+k if k=='ad_details' else 'ROW '+k+' []' for k in fetch.QUERIES)
    with patch('subprocess.run',return_value=SimpleNamespace(stdout=output+'\nCOMMITTED\n',stderr='',returncode=0)) as run:
        assert fetch.run_psql('offline',cfg,binding)['ad_details'] is None
        assert '-X' in run.call_args.args[0] and 'synthetic' not in run.call_args.args[0]
    with patch('subprocess.run',return_value=SimpleNamespace(stdout='FAILURE ad_details 42703\n',stderr='',returncode=3)):
        rejects(lambda:fetch.run_psql('offline',cfg,binding),'42703')
    doc=json_read(ROOT/'scripts'/'mart-query-program.json'); assert doc['queries']==[[k,fetch.DEPENDENCY.get(k,k),q] for k,q in fetch.QUERIES.items()]


@case('C21')
def package(_):
    assert TZ.utcoffset(None).total_seconds()==8*3600
    expected=(datetime.now(TZ).date()-__import__('datetime').timedelta(days=1)).isoformat()
    assert identity(SimpleNamespace(as_of=None,source_account='S',market='DE',asin='lower'))['as_of']==expected
    content=(ROOT/'SKILL.md').read_text(encoding='utf-8'); front,body=content.split('---',2)[1:]
    assert re.findall(r'^(\w+):',front,re.M)==['name','description']
    assert len(front.split('description:',1)[1].strip())<=1024 and len(body.splitlines())<=250
    manifest=(ROOT/'agents'/'openai.yaml').read_text(encoding='utf-8'); assert 'version: '+VERSION in manifest and 'dependencies: []' in manifest
    for file in ('README.md','使用说明.md'): assert '出品署名：观己 · 无界 · Lee' in (ROOT/file).read_text(encoding='utf-8')
    assert '2.0.0' in (ROOT/'SKILL-ONE-PAGER.html').read_text(encoding='utf-8')
    entries=json_read(ROOT/'evals'/'evals.json'); assert entries['version']==VERSION and [r['id'] for r in entries['cases']]==list(TESTS)


def run_cli(work):
    def call(script,args,good=True):
        p=subprocess.run([sys.executable,'-B',str(ROOT/'scripts'/script),*args],cwd=work,encoding='utf-8',capture_output=True,env=dict(os.environ,PYTHONUTF8='1'))
        assert (p.returncode==0)==good,(p.returncode,p.stderr)
        return p
    t=sample_tables(); path=work/'synthetic-sales.json'; args=[]
    for k in ('sales','ad_daily','inventory','shops','ledger','domestic','listings'):
        path=work/('synthetic-'+k+'.json'); path.write_text(json_text(t[k]),encoding='utf-8'); args+=['--'+k.replace('_','-'),str(path)]
    scope=['--source-account',SCOPE['source_account'],'--market','DE','--asin',SCOPE['asin'],'--as-of',day(0)]
    engine=scope+args+['--out-dir',str(work)]
    call('engine.py',engine); call('engine.py',engine,False); call('engine.py',engine+['--overwrite'])
    f=json_read(work/'facts.json'); judge=work/'judgment.json'; judge.write_text(json_text(judgment(f)),encoding='utf-8')
    h,m=work/'sample_one_pager.html',work/'sample_report.md'
    render_args=['--facts',str(work/'facts.json'),'--judgment',str(judge),'--out-html',str(h),'--out-md',str(m)]
    call('render_one_pager.py',render_args); call('render_one_pager.py',render_args,False); call('render_one_pager.py',render_args+['--overwrite'])
    assert parity(h.read_text(encoding='utf-8'),m.read_text(encoding='utf-8'))>60
    call('fetch_mart.py',scope+['--out',str(work/'facts.json')],False)  # collision before credentials or adapter probing
    for src in work.glob('synthetic-*.json'): src.unlink()
    return h,m


def main():
    parser=argparse.ArgumentParser(description=__doc__); parser.add_argument('--sample-dir'); args=parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='asin_offline_') as tmp:
        work=Path(tmp)
        for id, test in TESTS.items():
            test(work); print(id+' PASS')
        h,m=run_cli(work); print('CLI and full rendered table parity PASS')
        if args.sample_dir:
            sample=Path(args.sample_dir).resolve(); sample.mkdir(parents=True,exist_ok=True)
            for path in (h,m):
                out,=preflight([sample/path.name],False); out.write_bytes(path.read_bytes())


if __name__=='__main__':
    main()
