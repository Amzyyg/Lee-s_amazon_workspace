"""Project existing complete raw batches on Qinglong. Never makes an ERP request."""
import argparse
import json
import os
import sys
from pathlib import Path

import psycopg
from psycopg import sql
import simplejson

from base_project import BASE_INTERFACES, project_base
from contracts import number, text
from raw_plan import PlanError, load_contracts, records
from tunnel import postgres_tunnel

AD_SOURCES = {
    '035': ('SB','campaign'), '037': ('SB','target'), '038': ('SD','campaign'), '039': ('SD','product'),
    '040': ('SP','campaign'), '041': ('SP','placement'), '042': ('SP','product'), '043': ('SP','target'),
    '048': ('SB','keyword'), '049': ('SB','placement'), '050': ('SB','search_keyword'),
    '051': ('SP','keyword'), '052': ('SP','search_keyword'), '053': ('SP','search_target')}
COUNTRY_CURRENCY = {'US':'USD','CA':'CAD','MX':'MXN','BR':'BRL','GB':'GBP','UK':'GBP','DE':'EUR','FR':'EUR',
    'IT':'EUR','ES':'EUR','NL':'EUR','BE':'EUR','IE':'EUR','AT':'EUR','FI':'EUR','PT':'EUR','GR':'EUR','LU':'EUR',
    'JP':'JPY','AU':'AUD','SG':'SGD','SE':'SEK','PL':'PLN','TR':'TRY','IN':'INR','AE':'AED','SA':'SAR','EG':'EGP','ZA':'ZAR'}
AD_TEXT = {'campaign_name':'campaignName','group_id':'groupId','group_name':'groupName','source_id':'id',
    'portfolio_id':'portfolioId','portfolio_name':'portfolioName','state':'state','serving_status':'servingStatus',
    'targeting_type':'targetingType','target_id':'targetId','keyword_id':'keywordId','keyword_text':'keywordText',
    'match_type':'matchType','search_term':'query','placement':'placement','asin':'asin','msku':'msku',
    'title':'listingTitle','image_url':'imageUrl'}
AD_NUMBERS = {'daily_budget':'dailyBudget','bid':'bid','impressions':'impressions','clicks':'clicks',
    'cost':'cost','ad_orders':'adsOrders','ad_sales':'adsSales'}
SALES_NUMBERS = {'orders':'orders','units':'unitsOrdered','ad_orders':'adsOrders','impressions':'adsImpressions',
    'clicks':'adsClicks','refunds':'refunds','returns':'returns'}
SALES_AMOUNTS = {'sales':'orderProductSales','actual_sales':'discountCostSales','net_profit':'salesNetProfit',
    'ad_sales':'adsSales','ad_spend':'adsSpend','refund_amount':'returnProductSales'}
# One finite pass per schedule slot: at most `batch_cap` projected batches and at most 2*batch_cap
# attempts. The cap is a resource bound for the slot, not a throughput claim; the operator sets it
# from the real backlog. A small progress cursor walks the pending batches in batch_id order and
# wraps at the end, so persistent failures cannot hide later arrivals and are still revisited.
DEFAULT_BATCH_CAP = 5
PROJECTION_CONFIG = 'reporting_runtime.json'
PROGRESS_FILE = 'reporting_progress.json'
# Candidates: published raw pointer, published collection batch, no reporting_batch row yet.
# mart.* views read raw.current_batch, so superseded snapshots stay out of reporting totals.
_SELECT = ('SELECT DISTINCT i.interface_code,b.batch_id,b.business_date FROM raw.current_batch p '
    'JOIN raw.collection_batch b USING(batch_id) JOIN raw.interface_catalog i ON i.dataset=b.dataset '
    'LEFT JOIN core.reporting_batch r USING(batch_id) '
    "WHERE i.interface_code=ANY(%s) AND b.source_account=%s AND b.status='published' AND r.batch_id IS NULL ")
CANDIDATE_SQL = _SELECT + 'AND b.batch_id>%s ORDER BY b.batch_id LIMIT %s'
WRAP_SQL = _SELECT + 'AND b.batch_id<=%s ORDER BY b.batch_id LIMIT %s'
COUNTRIES_SQL = 'SELECT market_id,country_code FROM mart.shops WHERE source_account=%s'
PENDING_SQL = ('SELECT count(DISTINCT b.batch_id) FROM raw.current_batch p '
    'JOIN raw.collection_batch b USING(batch_id) JOIN raw.interface_catalog i ON i.dataset=b.dataset '
    'LEFT JOIN core.reporting_batch r USING(batch_id) '
    "WHERE i.interface_code=ANY(%s) AND b.source_account=%s AND b.status='published' AND r.batch_id IS NULL")


def error_code(exc):
    return str(exc) if isinstance(exc,PlanError) else type(exc).__name__


def cli_config(argv=None):
    """Optional explicit authorization file; the schedule normally relies on reporting_runtime.json."""
    parser=argparse.ArgumentParser(prog='yfn_project.py',description='Project published raw batches into reporting tables. No ERP request.')
    parser.add_argument('--config',help='path to reporting_runtime.json (default: next to this script)')
    return parser.parse_args(argv).config


def batch_cap(runtime):
    value=runtime.get('batch_cap',DEFAULT_BATCH_CAP)
    if type(value) is not int or value<1:
        raise PlanError('INVALID_BATCH_CAP')
    return value


def attempt_limit(cap):
    return cap*2


def resolve_authorization(explicit=None, folder=None):
    """Projection authorization is separate from the raw collection gate and default closed."""
    folder=Path(folder) if folder is not None else Path(__file__).resolve().parent
    path=Path(explicit) if explicit else folder/PROJECTION_CONFIG
    if not path.is_file():
        raise PlanError('PROJECTION_NOT_AUTHORIZED')
    runtime=json.loads(path.read_text(encoding='utf-8-sig'))
    if runtime.get('projection_enabled') is not True:
        raise PlanError('PROJECTION_NOT_AUTHORIZED')
    if not runtime.get('config_path'):
        raise PlanError('CONFIG_PATH_REQUIRED')
    config_path=Path(runtime['config_path'])
    if not config_path.is_file():
        raise PlanError('CONFIG_FILE_MISSING')
    return {'config_path':config_path,'batch_cap':batch_cap(runtime)}


def load_cursor(path):
    path=Path(path)
    if not path.is_file():
        return 0
    state=json.loads(path.read_text(encoding='utf-8'))
    value=state.get('last_batch_id',0) if isinstance(state,dict) else None
    if type(value) is not int or value<0:
        raise PlanError('PROGRESS_CURSOR_INVALID')
    return value


def save_cursor(path, value):
    path=Path(path); temp=path.with_name(path.name+'.tmp')
    temp.write_text(json.dumps({'last_batch_id':value}),encoding='utf-8')
    os.replace(temp,path)


def pass_window(after_rows, wrap_rows, limit):
    """Forward window from the cursor, then a bounded wrap that starts again at the oldest batch."""
    chosen=list(after_rows)[:limit]; seen={row[1] for row in chosen}
    for row in wrap_rows:
        if len(chosen)>=limit:
            break
        if row[1] in seen:
            continue
        chosen.append(row); seen.add(row[1])
    return chosen


def next_cursor(summary, cursor):
    """Resume after the last attempted batch, never past a candidate the pass did not reach."""
    return summary['last_batch_id'] if summary['attempts'] else cursor


def run_pass(candidates, project, cap, log=lambda event: None):
    """One finite pass over already ordered candidates; the next pass resumes at the cursor."""
    limit=attempt_limit(cap); processed=failed=skipped=consumed=last=0
    for code,batch,day in candidates[:limit]:
        if processed>=cap:
            break
        consumed+=1; last=batch
        try:
            count=project((code,batch,day))
        except Exception as exc:
            failed+=1
            log({'interface':code,'batch':batch,'status':'projection_failed','error':error_code(exc)})
            continue
        if count is None:
            skipped+=1
            log({'interface':code,'batch':batch,'status':'skipped','records':None})
            continue
        processed+=1
        log({'interface':code,'batch':batch,'status':'projected','records':count})
    return {'processed':processed,'skipped':skipped,'failed':failed,'attempts':consumed,'last_batch_id':last}


def report_date(row, field, expected):
    value = row.get(field)
    if value not in (None, '') and str(value)[:10] != expected.isoformat():
        raise PlanError('REPORT_DATE_MISMATCH_' + field)


def ad_row(interface, row, day, market_scope, countries):
    report_date(row, 'createDate', day)
    market, campaign = text(row.get('marketId')), text(row.get('campaignId'))
    if not market or not campaign or market not in market_scope:
        raise PlanError('AD_IDENTITY_OR_SCOPE_INVALID')
    currency = text(row.get('currency'))
    origin = 'upstream' if currency else 'market_country_mapping'
    if not currency:
        currency = COUNTRY_CURRENCY.get((countries.get(market) or '').upper())
    if not currency:
        origin = 'unknown'
    ad_type, kind = AD_SOURCES[interface]
    result = {'interface_code':interface,'ad_type':ad_type,'report_kind':kind,'business_date':day,
              'market_id':market,'campaign_id':campaign,'currency':currency,'currency_source':origin}
    result.update({k:text(row.get(v)) for k,v in AD_TEXT.items()})
    result.update({k:number(row.get(v)) for k,v in AD_NUMBERS.items()})
    expression = row.get('expressionValue', row.get('targetingText'))
    result['expression'] = simplejson.dumps(expression, ensure_ascii=False, use_decimal=True) if isinstance(expression,(dict,list)) else text(expression)
    return result


def sales_row(interface, row, day, request, markets):
    if interface == '070':
        report_date(row,'statisticsDate',day)
    source = 'salesAnalysis' if interface == '072' else 'productAnalyzeMultiIndex'
    market = text(row.get('marketId'))
    dimension = request.get('groupByType') or 'source'
    if market is not None and market not in markets:
        return None  # Some aggregate ERP reports ignore site filters; raw stays complete, core is scoped.
    # 072 publishes the row's category as a top-level string for the day it reports. Only a real string is
    # kept: a missing, blank or nested shape stays NULL instead of being stringified into a fake category.
    category = row.get('category')
    result = {'interface_code':interface,'source_key':source,'dimension':dimension,'business_date':day,
              'market_id':market,'asin':text(row.get('asin')),'parent_asin':text(row.get('variationAsin')),
              'sku':text(row.get('sku')),'msku':text(row.get('msku')),'owner':text(row.get('sellingManagerName')),
              'category':category.strip() if isinstance(category,str) and category.strip() else None}
    result.update({k:number(row.get(v)) for k,v in SALES_NUMBERS.items()})
    currencies=set()
    for target, field in SALES_AMOUNTS.items():
        amount=row.get(field+'Amount')
        if isinstance(amount,dict) and amount.get('currencyAmount') is not None:
            result[target]=number(amount['currencyAmount'])
            code=amount.get('currencyCode')
        else:
            result[target]=number(row.get(field))
            code=row.get('currency')
        if result[target] is not None:
            if code:
                currencies.add(str(code))
            else:
                currencies.add('UNKNOWN')
    result['currency']=next(iter(currencies)) if len(currencies)==1 and 'UNKNOWN' not in currencies else None
    if len(currencies)>1:
        raise PlanError('SALES_MIXED_ROW_CURRENCY')
    return result


def project_one(conn, spec, batch, day, account, markets, countries):
    if not day:
        raise PlanError('BUSINESS_DAY_REQUIRED')
    interface=spec['id']
    table='reporting_ad_daily' if interface in AD_SOURCES else 'reporting_sales_daily'
    with conn.transaction():
        # Lock the publication pointer while reading its pages, preventing snapshot deletion mid-read.
        current=conn.execute('SELECT scope_key FROM raw.current_batch WHERE batch_id=%s FOR SHARE',(batch,)).fetchone()
        if not current or conn.execute('SELECT 1 FROM core.reporting_batch WHERE batch_id=%s',(batch,)).fetchone():
            return None
        count=0; warnings=set()
        with conn.cursor(name='projection_pages') as pages:
            pages.itersize=1
            pages.execute(sql.SQL('SELECT page_no,request_parameters::text,payload::text FROM raw.{} WHERE batch_id=%s ORDER BY page_no').format(sql.Identifier(spec['table'])),(batch,))
            for page, request_json, payload_json in pages:
                request=simplejson.loads(request_json,use_decimal=True)
                payload=simplejson.loads(payload_json,use_decimal=True)
                page_values=[]; statement=None
                for index,(row,record_path) in enumerate(records(spec,payload),start=1):
                    values=ad_row(interface,row,day,markets,countries) if interface in AD_SOURCES else sales_row(interface,row,day,request,markets)
                    if values is None:
                        warnings.add('ROWS_OUTSIDE_SELECTED_MARKETS_SKIPPED')
                        continue
                    if values.get('currency') is None:
                        warnings.add('UNKNOWN_CURRENCY')
                    values={'batch_id':batch,'page_no':page,'row_no':index,'raw_path':record_path,**values}
                    statement=sql.SQL('INSERT INTO core.{} ({}) VALUES ({})').format(sql.Identifier(table),
                        sql.SQL(',').join(map(sql.Identifier,values)),sql.SQL(',').join(sql.Placeholder() for _ in values))
                    page_values.append(list(values.values()));count+=1
                if page_values:
                    with conn.cursor() as writer:
                        writer.executemany(statement,page_values)
        conn.execute('INSERT INTO core.reporting_batch(batch_id,interface_code,row_count,warnings) VALUES(%s,%s,%s,%s)',(batch,interface,count,sorted(warnings)))
    return count


def main(argv=None):
    os.umask(0o077)
    runtime=resolve_authorization(cli_config(argv))
    config_path=runtime['config_path']; cap=runtime['batch_cap']
    progress=Path(__file__).resolve().parent/PROGRESS_FILE
    config=json.loads(config_path.read_text(encoding='utf-8-sig'))
    contracts=load_contracts(); codes=[*BASE_INTERFACES,*AD_SOURCES,'070','072']
    with postgres_tunnel(config_path.parent/'tunnel.json',local_port=16990),psycopg.connect(**{**config['postgres'],'port':16990},autocommit=True) as conn:
        if conn.execute('SELECT max(version) FROM core.schema_version').fetchone()[0] != 3:
            raise PlanError('REPORTING_SCHEMA_NOT_READY')
        # migration 0008 adds the source category to sales facts; refuse to write before it is applied instead
        # of failing on the first page. schema_version deliberately does not track migration numbers.
        if not conn.execute("SELECT 1 FROM information_schema.columns WHERE table_schema='core' "
                            "AND table_name='reporting_sales_daily' AND column_name='category'").fetchone():
            raise PlanError('REPORTING_SCHEMA_NOT_READY')
        if not conn.execute("SELECT pg_try_advisory_lock(hashtextextended('yfn-reporting-project',0))").fetchone()[0]:
            raise PlanError('PROJECTION_ALREADY_RUNNING')
        countries=dict(conn.execute(COUNTRIES_SQL,(config['source_account'],)))
        # One finite pass. The cursor walks forward in batch_id order and wraps to the oldest pending
        # batch, so persistent failures are revisited without hiding later arrivals. It is written
        # only after the pass, so a crash simply re-runs the same window (projection is idempotent).
        cursor=load_cursor(progress); limit=attempt_limit(cap)
        after=conn.execute(CANDIDATE_SQL,(codes,config['source_account'],cursor,limit)).fetchall()
        wrap=conn.execute(WRAP_SQL,(codes,config['source_account'],cursor,limit)).fetchall() if len(after)<limit else []
        candidates=pass_window(after,wrap,limit)
        pending=conn.execute(PENDING_SQL,(codes,config['source_account'])).fetchone()[0]
        def project(candidate):
            nonlocal countries
            code,batch,day=candidate
            if code in BASE_INTERFACES:
                count=project_base(conn,contracts[code],batch,config['source_account'],config['market_ids'])
                if code=='009' and count is not None:
                    # A new shops snapshot brings new country rows for later ad currency fallback.
                    countries=dict(conn.execute(COUNTRIES_SQL,(config['source_account'],)))
                return count
            return project_one(conn,contracts[code],batch,day,config['source_account'],config['market_ids'],countries)
        summary=run_pass(candidates,project,cap,log=lambda event: print(json.dumps(event)))
        following=next_cursor(summary,cursor)
        if summary['attempts']:
            save_cursor(progress,following)
        print(json.dumps({'status':'projection_complete','processed':summary['processed'],'failed':summary['failed'],
            'skipped':summary['skipped'],'attempts':summary['attempts'],'batch_cap':cap,
            'capped':pending>summary['attempts'],'pending_before':pending,'cursor':cursor,
            'cursor_next':following,'erp_requests':0}))
        # The Product Reviews module projects its own raw datasets inside this same pass, with its own ledger
        # and cursor: entity heads whose batch is no longer the current batch are invisible to the reporting
        # candidate scan above, so they cannot be projected by that scan. A missing 0013 is reported here,
        # never patched around by falling back to raw at request time.
        # Imported here, not at module scope, so a problem in this newer module cannot stop the reporting
        # projections above from running and committing: both run inside this one scheduled pass.
        from product_reviews_project import run as run_product_reviews

        reviews = run_product_reviews(conn, config['source_account'], cap,
                                      log=lambda event: print(json.dumps(event)))
        print(json.dumps(reviews))
        # The FBA transit module projects its own two raw datasets in this same pass. It rebuilds the whole
        # current head set of this account inside one transaction, so it keeps no cursor of its own; a
        # missing 0015 is reported as skipped and never patched around by falling back to raw.
        from fba_transit_project import run as run_fba_transit

        transit=run_fba_transit(conn, config['source_account'], cap, log=lambda event: print(json.dumps(event)))
        print(json.dumps(transit))
        return 1 if summary['failed'] or reviews['failed'] or transit['failed'] else 0


if __name__=='__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        print(json.dumps({'status':'failed','error':error_code(exc)}))
        sys.exit(1)
