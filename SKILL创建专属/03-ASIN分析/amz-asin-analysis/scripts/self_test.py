"""Offline unit, policy and public CLI acceptance using synthetic data only."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from html.parser import HTMLParser

from advertising import root,upper_tail,verdict
from data import ROOT,VERSION,json_text,normalize
from engine import analyze,ledger
from fetch_mart import fetch
from finance import detect_fees,shift
from fixtures import DAY,SCOPE,ad,bundle
from mart_queries import AD_PARTS,DETAIL_PARTS,QUERIES,DEPENDENCY
from render_one_pager import render
from tables import TITLES, fee_summary, report


def run(raw=None,stage='off_season',**kwargs):
    return analyze(normalize(raw or bundle(),SCOPE),stage,**kwargs)


def judgment():
    return dict(scope=SCOPE,stage='off_season',season_reason='近期订单平稳',conclusion='按明细核对')


def with_ads(*rows):
    raw=bundle()
    raw['tables']['ad_daily'].extend(rows)
    return raw


class RuleTests(unittest.TestCase):
    def test_normal(self):
        f=run(); self.assertTrue(f['compact']); self.assertEqual(len(report(f,judgment())[0]['blocks']),2)
        self.assertEqual(f['stock']['cover'],55); self.assertEqual(f['money']['be'],15)
        self.assertAlmostEqual(f['money']['target'],9.9); self.assertEqual(f['days'][-1]['price'],49.5)

    def test_pause_reference(self):
        raw=bundle(); t=raw['tables']
        for r in t['sales'][:4]: r.update(impressions=0,clicks=0,ad_orders=0,orders=4)
        for r in t['ad_daily']:
            if r['business_date']>=shift(DAY,-3): r.update(serving_status='CAMPAIGN_PAUSED',impressions=0)
        t['promotions']=[dict(source_account=SCOPE['source_account'],market_id=SCOPE['market_id'],asin=SCOPE['asin'],source_status='ENDED',starts_at=shift(DAY,-90),ends_at=shift(DAY,-5))]
        f=run(raw);self.assertFalse(f['base']['reliable']);self.assertTrue(f['ads']['all_paused']);self.assertTrue(f['base']['rows']);self.assertEqual(f['verdict'],'真出问题')

    def test_sales_coverage_fallback(self):
        raw=bundle()
        raw['meta']['adapter']='psycopg'
        raw['table_status']['coverage']=dict(state='available',reason=None)
        sales=raw['tables']['sales']
        sales.pop()
        note='覆盖表没有本账户记录，按销售表推断哪天有数'
        f=run(raw)
        self.assertEqual(f['days'][-1]['orders'],8)
        self.assertIsNone(f['days'][0]['orders'])
        self.assertIn(note,report(f,judgment())[13]['blocks'])

    def test_account_coverage_needs_market_sales(self):
        raw=bundle()
        t=raw['tables']
        account,market=SCOPE['source_account'],SCOPE['market_id']
        publication=dict(source_account=account,market_id=None,interface_code='072',dimension='asin',row_count=200)
        t['coverage']=[dict(publication,business_date=shift(DAY,-i),projected_rows=n)
                       for i,n in ((0,100),(1,None),(2,0),(3,100),(5,100))]
        t['sales']=[row for row in t['sales'] if row['business_date'] not in (DAY,shift(DAY,-3),shift(DAY,-7))]
        t['market_sales_days']=[dict(source_account=account,market_id=m,business_date=shift(DAY,-i))
                                for m,i in ((market,0),(market,2),('TEST-B',3),(market,7))]
        raw['table_status']['coverage']=dict(state='available',reason=None)
        f=run(raw)
        days={row['date']:row for row in f['days']}
        expected=(0,8,None,None,None,8,8,None)
        self.assertEqual([days[shift(DAY,-i)]['orders'] for i in range(len(expected))],list(expected))
        self.assertEqual(days[DAY]['units'],0)
        self.assertEqual(days[DAY]['sales'],0)
        note='覆盖表只有约 5 天历史，更早按销售表推断'
        self.assertEqual(report(f,judgment())[13]['blocks'].count(note),1)
        t['coverage']=[dict(publication,business_date=shift(DAY,-i),projected_rows=100) for i in range(91)]
        f=run(raw)
        self.assertIn('覆盖表有 91 天账户日记录，本站确认覆盖 90 天',report(f,judgment())[13]['blocks'])

    def test_confirmed_zero_money_and_missing_price(self):
        raw=bundle()
        tables=raw['tables']
        tables['sales'].pop(0)
        tables['sales'][0].update(sales=None,net_profit=None)
        account,market=SCOPE['source_account'],SCOPE['market_id']
        tables['coverage']=[dict(source_account=account,business_date=DAY,interface_code='072',dimension='asin',projected_rows=10)]
        tables['market_sales_days']=[dict(source_account=account,business_date=DAY,market_id=market)]
        raw['table_status']['coverage']=dict(state='available',reason=None)
        f=run(raw)
        for field in ('orders','units','sales','net_profit','ad_spend','refund_amount','refunds','actual_sales','ad_orders'):
            self.assertEqual(f['days'][-1][field],0,field)
        self.assertEqual([r['price'] for r in f['days'][-2:]],[49.5,49.5])
        self.assertNotIn(shift(DAY,-1),f['money']['dates'])
        self.assertNotIn(shift(DAY,-1),f['money']['ad_dates'])
        self.assertEqual(f['money']['be'],15)

    def test_zero_unit_fee_day(self):
        raw=bundle()
        raw['tables']['sales'][1].update(units=0,orders=0,sales=0,refund_amount=-2,ad_spend=-3,net_profit=-21)
        f=run(raw)
        day=shift(DAY,-1)
        self.assertEqual(f['money']['fees'][day],dict(unit_excess=None,amount=16))
        self.assertNotIn(day,f['money']['ad_dates'])
        self.assertIn('零销量日未解释成本 16',str(report(f,judgment())[5]))
        raw['tables']['sales'][1]['net_profit']=-20
        self.assertNotIn(day,run(raw)['money']['fees'])

    def test_parent_refund_and_zero_sales_day(self):
        raw=bundle()
        t=raw['tables']
        t['sales'].pop(2)
        account,market=SCOPE['source_account'],SCOPE['market_id']
        t['coverage']=[dict(source_account=account,business_date=shift(DAY,-i),interface_code='072',dimension='asin',projected_rows=10)
                       for i in range(3)]
        t['market_sales_days']=[dict(source_account=account,business_date=shift(DAY,-2),market_id=market)]
        raw['table_status']['coverage']=dict(state='available',reason=None)
        sibling=dict(t['sales'][1],asin='DEMOPEER',orders=4,net_profit=200,ad_spend=-16,refund_amount=-48)
        t['parent_sales']=t['sales']+[sibling,dict(sibling,currency='USD',orders=999)]
        money=run(raw,role='推广款')['money']
        self.assertIn(shift(DAY,-2),money['dates'])
        self.assertEqual(money['parent']['orders'],36)
        self.assertAlmostEqual(money['parent']['avg_refund'],760/716)
        self.assertAlmostEqual(money['be'],776/36-760/716)

    def test_verdict_without_target_cpa(self):
        self.assertEqual(verdict(None,None,0,None),'不打广告也亏')
        for cost,orders in ((30,0),(47,1),(63,2),(31,3)):
            self.assertEqual(verdict(cost,orders,10,None),'超保本')
        self.assertEqual(verdict(20,1,10,None),'数据不够')
        self.assertEqual(verdict(6,3,10,None),'数据不够')

    def test_harvest_bid_uses_own_market_currency_targets(self):
        raw=with_ads(ad(bid=.3),ad('target',target_id='ASIN-TARGET',bid=.2),
                     ad('keyword',campaign='C2',target='OTHER-GROUP',group='G2',bid=.01),
                     ad('product',campaign='C2',group='G2',asin='DEMOPEER'),
                     ad('keyword',target='WRONG-CUR',currency='USD',bid=.01),
                     ad('keyword',target='WRONG-SITE',market_id='TEST-B',bid=.01),
                     ad('product',offset=1,currency='USD',ad_orders=100,clicks=100),
                     ad('product',offset=1,market_id='TEST-B',ad_orders=100,clicks=100),
                     ad('search_keyword',term='new harvest',cost=1,ad_orders=3,clicks=3))
        f=run(raw)
        self.assertEqual(f['money']['ad_orders'],16)
        self.assertAlmostEqual(f['ads']['asin_sp_cvr'],.1)
        item,=f['ads']['harvest']
        self.assertAlmostEqual(item['bid'],.6)
        rows=raw['tables']['ad_daily']
        next(r for r in rows if r.get('keyword_id')=='K' and r['report_kind']=='keyword')['bid']=None
        item,=run(raw)['ads']['harvest']
        self.assertAlmostEqual(item['bid'],.4)
        next(r for r in rows if r['report_kind']=='target')['bid']=None
        f=run(raw)
        item,=f['ads']['harvest']
        self.assertAlmostEqual(item['bid'],9.9*6/33)
        self.assertIn('无现有出价参考',str(report(f,judgment())[10]))

    def test_paused_restart_bid(self):
        raw=with_ads(ad(cost=150,ad_orders=4,clicks=60,bid=.8))
        for row in raw['tables']['ad_daily']:
            if row['report_kind']=='campaign': row['serving_status']='CAMPAIGN_PAUSED'
        f=run(raw)
        n=next(n for n in f['ads']['nodes'] if n['kind']=='投放词')
        self.assertAlmostEqual(n['resume_bid'],.56)
        self.assertIsNone(n['action'])
        self.assertEqual(len(f['money']['ad_dates']),4)

    def test_fees(self):
        raw=bundle();raw['tables']['sales'][1]['net_profit']-=200
        f=run(raw);dt=shift(DAY,-1);self.assertNotIn(dt,f['money']['dates']);self.assertEqual(f['money']['fees'][dt]['amount'],200)
        self.assertEqual(f['money']['status'],'可用');s=report(f,judgment());self.assertIn(dt,str(s[5]));self.assertIn(dt,str(s[13]));self.assertIn('未发现',str(report(run(),judgment())[5]))
        for excess,expected in [(15,False),(15.01,True)]:
            values=[dict(date=str(i),units=1,sales=250,refund_amount=0,ad_spend=0,net_profit=150-(excess if i==1 else 0)) for i in range(90)]
            self.assertEqual(bool(detect_fees(values)[0]),expected)
            self.assertFalse(detect_fees(values,30)[0])

    def test_reliability_and_missing(self):
        raw=bundle()
        for r in raw['tables']['sales']: r['orders']=0
        self.assertEqual(run(raw)['money']['status'],'保本线不可靠')
        raw=bundle();raw['tables']['sales'][0]['net_profit']=None
        self.assertIsNone(run(raw)['days'][-1]['pre_refund'])
        raw=bundle();raw['tables']['sales'][0].update(orders=0,units=0,sales=0)
        self.assertEqual(run(raw)['days'][-1]['price'],49.5)

    def test_partial_refund_history(self):
        raw=bundle()
        raw['tables']['sales'][45]['refund_amount']=None
        f=run(raw)
        self.assertEqual(f['money']['refund_days'],89)
        self.assertEqual(f['money']['avg_refund'],1)
        self.assertIn('推断',str(report(f,judgment())[5]))

    def test_partial_pool(self):
        raw=bundle()
        raw['tables']['regional_sales']=[r for r in raw['tables']['regional_sales'] if not (r['market_id']=='TEST-B' and r['business_date']==DAY)]
        f=run(raw)
        self.assertTrue(f['stock']['partial'])
        self.assertFalse(f['stock']['scale_ok'])
        self.assertIn('可卖天数上限',str(report(f,judgment())[3]))

    def test_parent(self):
        raw=bundle(); rows=raw['tables']['sales'];raw['tables']['parent_sales']=rows+[dict(r,asin='DEMOPEER',orders=4,net_profit=200,ad_spend=-16) for r in rows]
        f=run(raw,role='推广款');self.assertEqual(f['money']['be'],28);self.assertAlmostEqual(f['money']['share'],.15)

    def test_loss_before_ads(self):
        raw=with_ads(ad(cost=6,ad_orders=4));
        for row in raw['tables']['sales']:row['net_profit']=-150
        f=run(raw,'peak');self.assertLess(f['money']['be'],0);self.assertFalse(any('加价' in a['text'] for a in f['actions']))

    def test_shared(self):
        raw=with_ads(ad('product',asin='DEMOPEER',cost=999),ad(cost=700,ad_orders=0));f=run(raw)
        nodes=f['ads']['nodes'];c=next(n for n in nodes if n['kind']=='活动');self.assertEqual(c['cost'],1200);self.assertTrue(c['shared']);self.assertFalse(f['ads']['actions'])
        self.assertIn('活动合计前十',str(report(f,judgment())[6]))

    def test_overstock_and_inventory_veto(self):
        raw=with_ads(ad(cost=4,ad_orders=6,clicks=10));raw['tables']['inventory'][0]['available']=900
        f=run(raw);self.assertTrue(f['stock']['overstock']);self.assertTrue(any('加价 20%' in a['text'] for a in f['actions']))
        self.assertFalse(run(raw,peak_in=30)['stock']['overstock']);raw['tables']['inventory'][0]['available']=5
        f=run(raw,'pre_peak');self.assertTrue(f['stock']['risk']);self.assertFalse(any('加价' in a['text'] for a in f['actions']))

    def test_low_order_thresholds(self):
        for k,factor in enumerate((3,4.7,6.3)):
            self.assertEqual(verdict(factor*10,k,10,7),'超保本');self.assertNotEqual(verdict(factor*10-.01,k,10,7),'超保本')
        self.assertEqual(verdict(24,3,10,7),'偏贵')

    def test_head(self):
        raw=with_ads(ad(cost=1500,ad_orders=61,clicks=600));f=run(raw);g=run(raw,previous=f['entry']);t=next(n for n in g['ads']['nodes'] if n['kind']=='投放词');self.assertIn('大词',t['tags']);self.assertNotIn('停',t['advice']);self.assertIn('降',t['advice'])

    def test_confirmations_and_protection(self):
        raw=with_ads(ad(term='Core Drill'),ad('search_keyword',term='core drill discard',cost=60,ad_orders=0),ad('search_keyword',term='core unwanted',cost=70,ad_orders=0))
        f=run(raw);self.assertFalse(any('否定' in a['text'] for a in f['actions']));g=run(raw,previous=f['entry'])
        neg=[n for n in g['ads']['nodes'] if n['kind']=='搜索词'];self.assertTrue(all(n['confirm']==2 and n['advice']=='广告组精准否定' for n in neg))

    def test_mixed_positions(self):
        rows=[ad(term='alpha'),ad(target='J',term='beta'),ad('search_keyword',term='portable',target='K',cost=90,ad_orders=0),ad('search_keyword',term='portable',target='J',cost=2,ad_orders=4),ad('product',group='G2',cost=0,ad_orders=0),ad('search_keyword',group='G2',target='T',term='portable',cost=600,ad_orders=0)]
        raw=with_ads(*rows);g=run(raw,previous=run(raw)['entry']);x=g['ads']['cross'];self.assertTrue(any('整体差' in n['advice'] for n in x));self.assertTrue(any('同组' in n['advice'] for n in x));self.assertTrue(any('精准否定' in n['advice'] for n in x));self.assertTrue(any('坏位置投放词' in a['text'] for a in g['actions']))

    def test_harvest_two_lists(self):
        raw=with_ads(ad(term='battery'),ad('search_keyword',term='portable alpha',cost=6.99,ad_orders=3,clicks=12),ad('search_keyword',term='compact beta',cost=5.42,ad_orders=2),ad('search_keyword',offset=1,term='recent',cost=1,ad_orders=12),ad('search_keyword',term='battery',cost=1,ad_orders=8))
        f=run(raw);h,w=f['ads']['harvest'],f['ads']['watch'];self.assertEqual([x['term'] for x in h],['portable alpha']);self.assertEqual([x['term'] for x in w],['compact beta']);self.assertAlmostEqual(h[0]['bid'],9.9*(3+30*.1)/(12+30))
        self.assertLess(h[0]['p'],.05);self.assertGreater(w[0]['p'],.05);self.assertFalse(any(a['subject']==w[0]['term'] for a in f['actions']));self.assertGreater(upper_tail(2,1000),.99)
        s=report(f,judgment())[10];self.assertIn(h[0]['term'],str(s));self.assertIn('好词候选',str(s));self.assertIn(w[0]['term'],str(s))

    def test_missing_term_clicks(self):
        raw=with_ads(ad(bid=1),ad('search_keyword',term='light attachment',cost=6.99,ad_orders=3,clicks=None))
        item,=run(raw)['ads']['harvest']
        self.assertAlmostEqual(item['bid_cvr'],.1)
        self.assertAlmostEqual(item['bid'],.99)

    def test_historical_registry(self):
        raw=with_ads(ad('search_keyword',term='older term',cost=1,ad_orders=4))
        raw['tables']['target_registry']=[dict(source_account=SCOPE['source_account'],market_id=SCOPE['market_id'],keyword_text='Older Term',match_type='BROAD')]
        self.assertFalse(run(raw)['ads']['harvest'])

    def test_confirmed_good_minimum(self):
        self.assertEqual(verdict(.45,1,15,9.9),'数据不够')
        self.assertEqual(verdict(1,2,15,9.9),'数据不够')
        self.assertEqual(verdict(6.99,3,15,9.9),'好')
        self.assertEqual(verdict(24,3,15,9.9),'数据不够')

    def test_harvest_cap_and_other_campaign(self):
        raw=with_ads(ad(bid=.3),ad('search_keyword',term='B0ABC12345',cost=1,ad_orders=3,clicks=3))
        raw['tables']['target_registry']=[dict(source_account=SCOPE['source_account'],market_id=SCOPE['market_id'],
                                              keyword_text='B0ABC12345',match_type='0',campaign_id='other')]
        item,=run(raw,'clearance')['ads']['harvest']
        self.assertAlmostEqual(item['bid_cvr'],6/33)
        self.assertAlmostEqual(item['bid'],.6)
        self.assertEqual((item['store_count'],item['match'],item['hold']),(1,'商品定投','季末不加'))

    def test_target_cpa_window(self):
        raw=bundle()
        for row in raw['tables']['ad_daily']:
            if row['report_kind']=='product' and row['business_date']==shift(DAY,-1):
                row.update(cost=0,ad_orders=20)
        raw['tables']['sales'][2]['net_profit']-=200
        money=run(raw)['money']
        self.assertEqual(money['ad_dates'],[shift(DAY,-i) for i in (6,5,4,3)])
        self.assertEqual((money['ad_total_orders'],money['ad_orders']),(32,16))
        raw['tables']['promotions']=[dict(source_account=SCOPE['source_account'],market_id=SCOPE['market_id'],asin=SCOPE['asin'],
                                        source_status='ENDED',starts_at=shift(DAY,-90),ends_at=shift(DAY,-1))]
        self.assertEqual(run(raw)['money']['ad_note'],'目标窗口含促销日')
        raw['tables']['sales'][0]['sales']=1000
        self.assertEqual(run(raw)['money']['ad_note'],'目标窗口价位不同，仅参考')

    def test_target_cpa_same_price_promo_fallback(self):
        raw=bundle()
        sales=raw['tables']['sales']
        sales[3]['net_profit']-=200
        for row in raw['tables']['ad_daily']:
            if row['report_kind']=='product' and row['business_date']<shift(DAY,-6):
                row['cost']=0
        raw['tables']['promotions']=[dict(source_account=SCOPE['source_account'],market_id=SCOPE['market_id'],asin=SCOPE['asin'],
                                         source_status='ENDED',starts_at=shift(DAY,-6),ends_at=shift(DAY,-1))]
        f=run(raw)
        self.assertIn(shift(DAY,-3),detect_fees(f['days'][:-1])[0])
        money=f['money']
        self.assertEqual(money['ad_note'],'目标窗口含促销日')
        self.assertEqual(money['ad_dates'],[shift(DAY,-i) for i in (5,4,2,1)])
        self.assertEqual((money['ad_total_orders'],money['ad_orders']),(32,16))
        self.assertAlmostEqual(money['target'],9.9)

        sales[0]['sales']=1000
        money=run(raw)['money']
        self.assertEqual(money['ad_note'],'目标窗口价位不同，仅参考')
        self.assertEqual(money['ad_dates'],[shift(DAY,-i) for i in (5,4,2,1)])

    def test_target_fallback_requires_minimum_ad_orders(self):
        raw=bundle()
        for row in raw['tables']['ad_daily']:
            if row['report_kind']=='product':
                row['ad_orders']=0
        money=run(raw)['money']
        self.assertIsNone(money['ad_note'])
        self.assertEqual(money['ad_dates'],[])
        self.assertIsNone(money['target'])

    def test_clearance_inventory(self):
        for remaining,status,clear in ((None,'季末清货；季末天数未知，判断不了能否卖完',False),
                                       (54,'过季前卖不完',True),(55,'按季清货节奏正常',False)):
            f=run(stage='clearance',remaining=remaining)
            self.assertEqual(f['stock']['status'],status)
            self.assertFalse(f['stock']['risk'])
            ids={a['id'] for a in f['actions']}
            self.assertNotIn('stock',ids)
            self.assertEqual('clear' in ids,clear)
        raw=bundle()
        raw['tables']['inventory'][0]['available']=5
        self.assertTrue(run(raw)['stock']['risk'])
        self.assertFalse(run(raw,'clearance',remaining=20)['stock']['risk'])

    def test_abnormal_cpa(self):
        raw=with_ads(*(ad(target=str(i),term='name '+str(i),cost=cost,ad_orders=orders)
                       for i,(cost,orders) in enumerate(((24,3),(44,4),(40,4),(48,4),(66,3),(45,0),(44,0)))))
        targets={n['term']:n for n in run(raw)['ads']['nodes'] if n['kind']=='投放词'}
        self.assertNotIn('异常高',targets['name 0']['tags'])
        self.assertIn('异常高',targets['name 4']['tags'])
        self.assertIn('超保本 ×1.5',targets['name 4']['tags'][0])
        self.assertIn('异常高',targets['name 5']['tags'])
        self.assertNotIn('异常高',targets['name 6']['tags'])

    def test_stop_events_require_spend_and_impressions(self):
        raw=with_ads(ad('product',offset=2,campaign='B'),ad('product',offset=1,campaign='B',
                      cost=0,impressions=0,serving_status='CAMPAIGN_PAUSED'))
        for row in raw['tables']['ad_daily']:
            if row['business_date'] in (DAY,shift(DAY,-1)):
                row['serving_status']='CAMPAIGN_PAUSED'
            if row['report_kind']=='product' and row['business_date']==DAY:
                row.update(cost=0,impressions=0)
        events=run(raw)['base']['events']
        self.assertIn('停 1 个活动',events[shift(DAY,-1)])
        self.assertNotIn('广告全停',events[shift(DAY,-1)])
        self.assertIn('广告全停',events[DAY])

    def test_root(self):
        raw=with_ads(ad(term='20v tool tool'),ad(term='tools 20-volt',target='K2'))
        merged=[n for n in run(raw)['ads']['nodes'] if n['kind']=='投放词']
        self.assertEqual(len(merged),1);self.assertEqual(merged[0]['cost'],20)
        self.assertEqual(root('TOOLS 20-volt tool'),root('20v tool'))

    def test_ledger(self):
        a=dict(id='a',subject='demo');state=dict(id='a',confirm=1,bid=1,budget=30,state='ENABLED',adjust=0)
        prior,_=ledger([dict(a)],[state],{},shift(DAY,-2));_,changes=ledger([dict(a)],[state],prior,DAY);self.assertIn('2 天',changes[0]['status'])
        _,changes=ledger([],[dict(state,bid=.8)],prior,DAY);self.assertIn('已执行',changes[0]['status'])

    def test_current_snapshots_use_shanghai_date(self):
        raw = bundle()
        utc = shift(DAY, 1) + 'T16:14:00Z'
        raw['tables']['inventory'][0]['published_at'] = utc
        raw['tables']['domestic'][0]['published_at'] = shift(DAY, 1) + 'T15:59:00Z'
        raw['tables']['listings'] = [dict(SCOPE, published_at=utc, title='Demo')]
        facts = run(raw)
        self.assertEqual(facts['stock']['cover'], 55)
        self.assertEqual(facts['stock']['domestic'], 500)
        self.assertEqual(facts['snapshot_times']['listings'], shift(DAY, 2) + 'T00:14:00+08:00')
        self.assertEqual(facts['snapshot_times']['inventory'], facts['snapshot_times']['listings'])
        sections = report(facts, judgment())
        label = f'快照时点 {shift(DAY, 2)}，晚于分析日，仅作参考'
        self.assertIn('可售库存 · ' + label, sections[3]['blocks'])
        self.assertEqual(sum(isinstance(b, str) and '晚于分析日' in b for b in sections[3]['blocks']), 1)
        self.assertIn('商品快照 · ' + label + ' · Demo', sections[4]['blocks'])

    def test_successful_empty_tables_and_legacy_bundles(self):
        with patch('fetch_mart.capability', return_value=object()), patch(
                'fetch_mart.run_driver', return_value=dict.fromkeys(QUERIES, '[]')):
            raw = fetch(SCOPE, 'psycopg', {})
        for name in ('sales', 'shops', 'inventory', 'regional_sales', 'coverage'):
            self.assertEqual(raw['table_status'][name]['state'], 'empty')
        raw['table_status']['shops']['state'] = 'available'
        missing = report(run(raw), judgment())[-1]['blocks']
        for label in ('销售', '店铺', '可售库存', '共享池销量', '数据覆盖'):
            self.assertIn(label + ' 本次 0 行', missing)

    def test_fee_ranges_and_promotion_overlap(self):
        fees = {shift(DAY, offset): dict(unit_excess=25, amount=100)
                for offset in (-9, -8, -7, -5, -4, -3, -1)}
        promotions = [dict(kind='秒杀', starts_at=shift(DAY, -10), ends_at=shift(DAY, -8))]
        summary = fee_summary(dict(fees=fees, median_cost=10), promotions, 'EUR')
        self.assertIn('成本异常日（推断，已从保本和目标窗口剔除）', summary)
        self.assertIn(f'{shift(DAY, -9)}～{shift(DAY, -7)}，3 天，合计 €300', summary)
        self.assertIn(f'连续 3 天，与促销 秒杀 {shift(DAY, -10)}~{shift(DAY, -8)} 重叠，可能是促销费用', summary)
        self.assertIn('连续 3 天，可能是成本上调，请核对', summary)
        self.assertIn(f'{shift(DAY, -1)} 每件超出 25', summary)
        self.assertEqual(fee_summary(dict(fees={}, median_cost=10), [], 'EUR'),
                         '一次性费用：没有逐笔数据，按每单成本异常日检测，未发现')

    def test_sql(self):
        for name,query in QUERIES.items():
            if name in ('shops', 'inventory', 'domestic', 'listings'):
                self.assertNotIn('@end', query, name)
                self.assertNotIn('@start', query, name)
            else:
                self.assertIn('@end', query, name)
            self.assertNotIn('published_at <', query, name)
            self.assertNotIn('published_at BETWEEN', query, name)
            if name=='coverage':
                self.assertIn('@account',query)
                self.assertNotIn('@market',query)
                self.assertNotIn('mart.shops',query)
            else:
                self.assertIn('@market',query,name)
            if name in AD_PARTS+['campaign_keys','store_targets','history_keys','target_registry']:
                self.assertIn('report_kind=',query);self.assertIn('business_date BETWEEN',query)
            if name in DETAIL_PARTS:
                self.assertIn("report_kind='placement'",query)
                self.assertIn('t.business_date BETWEEN CAST(@end AS date)-',query)
        plan=json.loads((ROOT/'scripts'/'mart-query-program.json').read_text(encoding='utf-8'));self.assertEqual(plan['queries'],[[k,DEPENDENCY.get(k,k),q] for k,q in QUERIES.items()]);self.assertIn('READ ONLY',plan['start'][0])


class Sections(HTMLParser):
    def __init__(self): super().__init__();self.ids=[]
    def handle_starttag(self,tag,attrs):
        if tag=='section': self.ids.append(dict(attrs).get('id'))


def end_to_end(work):
    work.mkdir(parents=True,exist_ok=True)
    raw=with_ads(ad(term='drill'),ad('search_keyword',term='synthetic alpha',cost=6.99,ad_orders=3),ad('search_keyword',term='synthetic beta',cost=5.42,ad_orders=2))
    raw['tables']['sales'][1]['net_profit']-=200
    path=work/'bundle.json';path.write_text(json_text(raw),encoding='utf-8')
    def cli(script,*args):
        subprocess.run([sys.executable,'-B',str(ROOT/'scripts'/script),*map(str,args)],check=True)
    judge=work/'judgment.json'
    judge.write_text(json_text(dict(judgment(),days_to_season_end=40)),encoding='utf-8')
    cli('engine.py','--source-account',SCOPE['source_account'],'--market',SCOPE['market_id'],'--asin',SCOPE['asin'],'--as-of',DAY,'--bundle',path,'--out-dir',work,'--overwrite','--judgment',judge)
    h,m=work/'report.html',work/'report.md'
    cli('render_one_pager.py','--facts',work/'facts.json','--judgment',judge,'--out-html',h,'--out-md',m,'--overwrite')
    html,md=(x.read_text(encoding='utf-8') for x in (h,m));parser=Sections();parser.feed(html)
    assert parser.ids==['s'+str(i) for i in range(14)]
    assert [l[3:] for l in md.splitlines() if l.startswith('## ')]==list(TITLES)
    for value in ('好词候选（还不够确认）','synthetic alpha','synthetic beta','每件超出 25','距季末 40 天（估计）'):
        assert value in html and value in md,value
    assert len(list(work.glob('ledger-*.json')))==1 and len(list(work.glob('snapshots/*/*.json')))==1
    print('Offline CLI: bundle -> facts -> judgment -> HTML + Markdown; 14/14 sections; both harvest lists, fee exclusion, snapshot and ledger PASS')


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--sample-dir',type=Path);args=p.parse_args()
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(RuleTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful(): sys.exit(1)
    if args.sample_dir: end_to_end(args.sample_dir)
    else:
        with tempfile.TemporaryDirectory() as tmp: end_to_end(Path(tmp))
