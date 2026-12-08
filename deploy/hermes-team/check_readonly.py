"""Offline tests only: no DB/model/network. Run in isolated deployment directory."""
import asyncio
import contextlib
import decimal
import importlib.util
import json
from pathlib import Path
import sys
from types import SimpleNamespace

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'deps'))
def audit(event,args):
    if event=='socket.connect':raise AssertionError('NETWORK_FORBIDDEN_IN_OFFLINE_CHECK')
sys.addaudithook(audit)
spec=importlib.util.spec_from_file_location('erp_readonly',ROOT/'erp_readonly.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
checks=0

def expect_error(fn,*args):
    global checks
    try:fn(*args)
    except m.InputError:checks+=1
    else:raise AssertionError('EXPECTED_INPUT_REJECTION')

def check(v):
    global checks
    assert v;checks+=1

check(len(m.DATASETS)==30)
for bad in ['raw.collection_batch','ops.service_credential','shops;DELETE FROM mart.shops','../private/database.json','pg_authid','unknown']:
    expect_error(m.dataset_info,bad)
for a,b in [('2026-02-30','2026-03-01'),('2026-11-01','2026-10-01'),('2026-01-01','2026-12-31'),('', '')]:
    expect_error(m.window,a,b)
check(m.window('2026-10-01','2026-10-31')[0].day==1)
for bad in [{'order_id':'x'},{'secret':'x'},{'country_code;DROP':'DE'},{'asin':['x']*21},{'asin':[]},{'asin':'x'*251},{'asin':1}]:expect_error(m.clean_filters,bad)
attack="DE'; DELETE FROM mart.shops; --"
check(m.clean_filters({'country_code':attack})=={'country_code':[attack]})
for name in ['reporting_sales_daily','reporting_ad_daily','reporting_ad_details','top100_product']:expect_error(m.validate_grain,name,{})
expect_error(m.validate_grain,'reporting_sales_daily',{'interface_code':['070','072'],'dimension':['asin']})
check(m.validate_grain('reporting_sales_daily',{'interface_code':['072'],'dimension':['asin']}) is None)
for fields in [['secret'],['a','a'],[],[['a']],['a;DROP']]:expect_error(m.validate_fields,fields,{'a':'text'})
check(m.encode(decimal.Decimal('123456789012345.123456'),set())=='123456789012345.123456')
check(m.encode(None,set()) is None)
check(m.encode(0,set())==0)
check(m.encode('test@example.com',set())=='[email-redacted]')
f=set();check(len(m.encode('x'*2500,f))==2000 and bool(f))
check('password' not in m.encode({'password':'abc','value':2},set()))
for p in ['../../private/database.json','SOUL.md','unknown.md']:expect_error(m.reference,p)
r=m.guarded(lambda:(_ for _ in ()).throw(RuntimeError('PASSWORD-SENTINEL')))
check('PASSWORD-SENTINEL' not in json.dumps(r) and r['error']=='readonly_source_unavailable')

schema={'country_code':'text','source_account':'text','market_id':'text','asin':'text','business_date':'date','interface_code':'text','dimension':'text','currency':'text','sales':'numeric','units':'numeric','rank':'integer','row_count':'bigint','order_id':'text'}
class Cursor:
    description=[SimpleNamespace(name='sales')]
    def __enter__(self):return self
    def __exit__(self,*a):return False
    def execute(self,q,params):
        global last_sql,last_params
        last_sql=q.as_string();last_params=params
    def fetchmany(self,n):return [(decimal.Decimal('12.34'),)]
class Conn:
    def cursor(self):return Cursor()
@contextlib.contextmanager
def fake_connection():yield Conn()
m.connection=fake_connection;m.schema_for=lambda conn,name:{k:v for k,v in schema.items() if k not in m.DENIED_FIELDS}
base=('reporting_sales_daily',['sales'],{'interface_code':'072','dimension':'asin','asin':attack},'2026-10-01','2026-10-07','',False,10,0)
r=m.query_rows(*base)
check(last_sql.startswith('SELECT ') and attack not in last_sql and [attack] in last_params)
check('"mart"."reporting_sales_daily"' in last_sql and 'LIMIT %s OFFSET %s' in last_sql)
check(r['rows'][0]['sales']=='12.34' and r['business_operations_executed'] is False)
for limit in [0,101,True]:expect_error(m.query_rows,*base[:7],limit,0)
expect_error(m.query_rows,*base[:8],10001)
expect_error(m.query_rows,'shops',['order_id'],{},'','','',False,10,0)
expect_error(m.query_rows,'shops',['country_code'],{},'2026-10-01','2026-10-02','',False,10,0)
filters={'interface_code':'072','dimension':'asin'}
expect_error(m.aggregate_rows,'reporting_sales_daily',['asin'],['sales'],filters,'2026-10-01','2026-10-07',10)
expect_error(m.aggregate_rows,'reporting_sales_daily',['currency'],['rank'],filters,'2026-10-01','2026-10-07',10)
expect_error(m.aggregate_rows,'reporting_sales_daily',['row_count'],[],filters,'2026-10-01','2026-10-07',10)
expect_error(m.aggregate_rows,'top100_product',['currency'],['sales'],{'snapshot_id':'x'},'','',10)
r=m.aggregate_rows('reporting_sales_daily',['currency'],['sales'],filters,'2026-10-01','2026-10-07',10,20)
check('GROUP BY "currency"' in last_sql and 'sum("sales")::text' in last_sql and last_params[-2:]==[11,20])
check('count("sales")' in last_sql and r['offset']==20)
schema.update({'report_date':'date','starting_balance':'numeric','ending_balance':'numeric','receipts':'numeric'})
expect_error(m.aggregate_rows,'fba_daily_ledger',['country_code'],['ending_balance'],{},'2026-10-01','2026-10-07',10)
m.aggregate_rows('fba_daily_ledger',['country_code','report_date'],['ending_balance'],{},'2026-10-01','2026-10-07',10)
check('GROUP BY "country_code","report_date"' in last_sql)
m.aggregate_rows('fba_daily_ledger',['country_code'],['starting_balance'],{},'2026-10-01','2026-10-01',10)
check('sum("starting_balance")' in last_sql)
m.aggregate_rows('fba_daily_ledger',['country_code'],['receipts'],{},'2026-10-01','2026-10-07',10)
check('sum("receipts")' in last_sql)
pub_schema={'dataset':'text','business_date':'date'}
q,p=m.predicates('fba_publications',pub_schema,{'dataset':'api_107'},'','')
check('BETWEEN' not in q.as_string() and p==[['api_107']])
expect_error(m.predicates,'fba_publications',pub_schema,{'dataset':'api_177'},'','')
expect_error(m.predicates,'fba_publications',pub_schema,{'dataset':['api_107','api_177']},'','')
expect_error(m.predicates,'fba_publications',pub_schema,{},'','')
expect_error(m.predicates,'fba_publications',pub_schema,{'dataset':'api_107'},'2026-10-01','')
q,p=m.predicates('fba_publications',pub_schema,{'dataset':'api_177'},'2026-10-01','2026-10-07')
check('BETWEEN' in q.as_string() and len(p)==3)
async def protocol():
    app=m.build_mcp();tools=await app.list_tools();check({x.name for x in tools}=={'catalog','schema','query','aggregate','business_reference'})
    for tool in tools:
        check(tool.annotations.readOnlyHint is True)
        check('sql' not in tool.inputSchema.get('properties',{}))
asyncio.run(protocol())
print(json.dumps({'offline_checks':checks,'status':'PASS','network_connections':0,'business_writes':0}))
