"""Pure mapping checks; no DB, SSH, ERP, or collector entry execution."""
import ast
import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from contracts import number, text
from raw_plan import PlanError

source=ast.parse(Path(__file__).with_name('reporting_project.py').read_text())
nodes=[n for n in source.body if isinstance(n,(ast.Assign,ast.FunctionDef)) and (not isinstance(n,ast.FunctionDef) or n.name in ('report_date','ad_row','sales_row'))]
namespace={'number':number,'text':text,'PlanError':PlanError,'simplejson':SimpleNamespace(dumps=lambda v,**kw:json.dumps(v))}
exec(compile(ast.Module(body=nodes,type_ignores=[]),'<pure-projection-mapping>','exec'),namespace)
day=date(2026,8,24)
ad=namespace['ad_row']('040',{'marketId':1,'campaignId':9223372036854775806,'cost':'1.2300','createDate':'2026-08-24'},day,['1'],{'1':'US'})
assert ad['campaign_id']=='9223372036854775806'
assert ad['cost']==Decimal('1.2300') and ad['currency']=='USD' and ad['currency_source']=='market_country_mapping'
assert ad['ad_sales'] is None
assert namespace['sales_row']('070', {'marketId':9},day,{},['1']) is None
unknown=namespace['ad_row']('040',{'marketId':1,'campaignId':2},day,['1'],{})
assert unknown['currency'] is None
sales=namespace['sales_row']('072',{'marketId':1,'currency':'USD','orders':8,'adsOrders':10,'discountCostSales':12,'returnProductSales':4},day,{'groupByType':'asin'},['1'])
assert sales['source_key']=='salesAnalysis' and sales['dimension']=='asin'
assert sales['actual_sales']==12 and sales['refund_amount']==4 and sales['returns'] is None
product=namespace['sales_row']('070',{'marketId':1,'statisticsDate':'2026-08-24','orderProductSalesAmount':{'currencyAmount':'20.50','currencyCode':'USD'}},day,{},['1'])
assert product['source_key']=='productAnalyzeMultiIndex' and product['currency']=='USD'
for bad in ({'marketId':9,'campaignId':2},{'marketId':1,'campaignId':2,'createDate':'2026-08-23'}):
    try:namespace['ad_row']('040',bad,day,['1'],{'1':'US'})
    except PlanError:pass
    else:raise AssertionError('Invalid scope/date accepted')
try:namespace['sales_row']('070',{'marketId':1,'orderProductSalesAmount':{'currencyAmount':1,'currencyCode':'USD'},'adsSalesAmount':{'currencyAmount':2,'currencyCode':'EUR'}},day,{},['1'])
except PlanError:pass
else:raise AssertionError('Mixed row currency accepted')
print(json.dumps({'mapping_checks':'passed','erp_requests':0,'database_connections':0}))
