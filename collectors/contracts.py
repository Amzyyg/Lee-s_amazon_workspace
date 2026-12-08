"""Explicit JIJIA contracts. Reference implementations are not imported."""
from datetime import date
from decimal import Decimal

ENDPOINTS = {
    'shops': '/middle/base/market/page',
    'listings': '/operation/sale/selling/page',
    'product_performance': '/operation/sts/productAnalyzeMultiIndex/page',
    'sp_campaign': '/operation/ads/adsSpCampaigns/query',
    'sp_product': '/operation/ads/adsSpProduct/query',
    'sp_keyword': '/operation/ads/spKeywordsPage/query',
    'sp_target': '/operation/ads/adsSpProductTargeting/query',
    'sp_placement': '/operation/ads/adsSpPlacement/page',
    'sp_search_keyword': '/operation/ads/spSearchKeywordsReport/page',
    'sp_search_target': '/operation/ads/spSearchTargetingReport/page',
}
TABLES = {'shops': 'shop', 'listings': 'listing', 'product_performance': 'product_performance_daily',
          **{name: name + '_daily' for name in ENDPOINTS if name.startswith('sp_')}}


class ContractError(ValueError):
    pass


def text(value):
    return None if value is None else str(value)


def integer(value):
    if value is None or value == '':
        return None
    number = Decimal(str(value))
    if not number.is_finite() or number != number.to_integral_value():
        raise ContractError('INVALID_INTEGER')
    return int(number)


def number(value):
    if value is None or value == '':
        return None
    result = Decimal(str(value))
    if not result.is_finite():
        raise ContractError('INVALID_NUMBER')
    return result


def day(value):
    if value is None or value == '':
        return None
    return date.fromisoformat(str(value))


def required_id(row, key):
    value = text(row.get(key))
    if value is None or not value.strip():
        raise ContractError('MISSING_' + key)
    return value


def map_fields(row, mapping, convert=text):
    return {target: convert(row.get(source)) for target, source in mapping.items()}


def pagination_count(dataset, rows):
    if not isinstance(rows, list):
        raise ContractError('ROWS_NOT_ARRAY')
    if dataset != 'shops':
        return len(rows)
    # /market/page total counts nested markets, not outer seller groups.
    count = 0
    for row in rows:
        markets = row.get('marketListVos') if isinstance(row, dict) else None
        if not isinstance(markets, list):
            raise ContractError('MARKETS_NOT_ARRAY')
        count += len(markets)
    return count


def rows_at(dataset, payload):
    """Yield every source row with a PostgreSQL JSON path; keep raw untouched."""
    data = payload.get('data')
    rows = data if dataset.startswith('sp_') else data.get('rows') if isinstance(data, dict) else None
    if not isinstance(rows, list):
        raise ContractError('ROWS_NOT_ARRAY')
    prefix = ['data'] if dataset.startswith('sp_') else ['data', 'rows']
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise ContractError('ROW_NOT_OBJECT')
        path = prefix + [str(index)]
        if dataset == 'shops':
            markets = row.get('marketListVos')
            if not isinstance(markets, list):
                raise ContractError('MARKETS_NOT_ARRAY')
            for j, market in enumerate(markets):
                if not isinstance(market, dict):
                    raise ContractError('MARKET_NOT_OBJECT')
                yield {**{k: row.get(k) for k in ('sellerId', 'areaId', 'areaName')}, **market}, path + ['marketListVos', str(j)]
        elif dataset == 'listings':
            yield from listing_nodes(row, path)
        else:
            yield row, path


def listing_nodes(row, path, parent_id=None):
    # Never manufacture child fields from a parent: unresolved shapes block publication.
    yield {**row, '_parent_listing_id': parent_id}, path
    children = row.get('childList')
    if children is not None:
        if not isinstance(children, list):
            raise ContractError('CHILDREN_NOT_ARRAY')
        for index, child in enumerate(children):
            if not isinstance(child, dict):
                raise ContractError('CHILD_NOT_OBJECT')
            yield from listing_nodes(child, path + ['childList', str(index)], text(row.get('id')))


COMMON_ADS = {'source_id': 'id', 'source_hash': 'hash', 'market_id': 'marketId',
              'campaign_id': 'campaignId', 'campaign_name': 'campaignName',
              'portfolio_id': 'portfolioId', 'portfolio_name': 'portfolioName'}
AD_TEXT = {
    'sp_campaign': {'campaign_type': 'campaignType', 'targeting_type': 'targetingType',
                    'state': 'state', 'serving_status': 'servingStatus', 'placement': 'placement'},
    'sp_product': {'group_id': 'groupId', 'group_name': 'groupName', 'ad_id': 'adId', 'asin': 'asin',
                   'msku': 'msku', 'title': 'listingTitle', 'image_url': 'imageUrl',
                   'group_targeting_type': 'groupTargetingType', 'state': 'state', 'serving_status': 'servingStatus'},
    'sp_keyword': {'group_id': 'groupId', 'group_name': 'groupName', 'keyword_id': 'keywordId',
                   'keyword_text': 'keywordText', 'match_type': 'matchType', 'state': 'state', 'serving_status': 'servingStatus'},
    'sp_target': {'group_id': 'groupId', 'group_name': 'groupName', 'target_id': 'targetId',
                  'expression': 'expression', 'expression_value': 'expressionValue',
                  'resolved_expression': 'resolvedExpression', 'resolved_expression_value': 'resolvedExpressionValue'},
    'sp_placement': {'campaign_type': 'campaignType', 'targeting_type': 'targetingType', 'state': 'state',
                     'serving_status': 'servingStatus', 'placement': 'placement', 'bid_strategy': 'bidStrategy',
                     'bid_strategy_name': 'bidStrategyName', 'bidding': 'bidding'},
    'sp_search_keyword': {'group_id': 'groupId', 'group_name': 'groupName', 'keyword_id': 'keywordId',
                          'keyword_text': 'keywordText', 'match_type': 'matchType', 'search_term': 'query'},
    'sp_search_target': {'group_id': 'groupId', 'group_name': 'groupName', 'target_id': 'targetId',
                         'targeting_text': 'targetingText', 'targeting_type': 'targetingType', 'search_term': 'query'},
}
AD_NUMERIC = {
    'sp_campaign': {'daily_budget': 'dailyBudget'}, 'sp_keyword': {'bid': 'bid'},
    'sp_placement': {'daily_budget': 'dailyBudget', 'rule_roas': 'ruleRoas', 'bid_adjustment': 'bidAdjustment'},
}


def normalize(dataset, row, business_date, market_id):
    result = {'market_id': required_id(row, 'marketId')}
    if market_id is not None and result['market_id'] != market_id:
        raise ContractError('MARKET_MISMATCH')
    if dataset == 'shops':
        result.update(map_fields(row, {'market_name': 'marketName', 'store_name': 'store', 'seller_id': 'sellerId',
            'country_id': 'countryId', 'country_code': 'countryCode', 'country_name': 'countryName',
            'area_id': 'areaId', 'area_name': 'areaName', 'warehouse_id': 'warehouseId',
            'warehouse_name': 'warehouseName', 'market_state': 'marketState', 'api_state': 'apiState', 'ads_state': 'adsState'}))
    elif dataset == 'listings':
        result['listing_id'] = required_id(row, 'id')
        result.update(map_fields(row, {'parent_listing_id': '_parent_listing_id', 'asin': 'asin', 'parent_asin': 'variationAsin',
            'sku': 'product', 'msku': 'sellerSku', 'fnsku': 'fnsku', 'title': 'listingTitle', 'image_url': 'smallImageUrl',
            'brand': 'brand', 'category_id': 'category', 'category_name': 'categoryName', 'sales_state': 'state',
            'asin_type': 'asinType', 'fulfillment': 'fulfillment', 'sales_manager': 'sellingManagerName',
            'product_manager': 'productManagerName', 'product_manager_id': 'productManagerUserId', 'warehouse_id': 'warehouseId'}))
        manager_ids = row.get('sellingManagerId')
        if manager_ids is not None and not isinstance(manager_ids, list):
            raise ContractError('MANAGER_IDS_NOT_ARRAY')
        result['sales_manager_ids'] = None if manager_ids is None else [text(v) for v in manager_ids]
        amount = row.get('salePriceAmount')
        if amount is not None and not isinstance(amount, dict):
            raise ContractError('PRICE_NOT_OBJECT')
        result['currency'] = text((amount or {}).get('currencyCode'))
        result['sale_price'] = number((amount or {}).get('currencyAmount'))
        result.update(map_fields(row, {'avg_seven_units':'avgSevenPs','avg_fifteen_units':'avgFifteenPs',
            'avg_thirty_units':'avgThirtyPs','average_star':'averageStar'}, number))
        result.update(map_fields(row, {'fba_quantity':'fbaQuantity','fbm_quantity':'fbmQuantity',
            'review_quantity':'reviewQuantity','rating_quantity':'ratingQuantity'}, integer))
    elif dataset == 'product_performance':
        source_day = day(row.get('statisticsDate'))
        if source_day is not None and source_day != business_date:
            raise ContractError('DATE_MISMATCH')
        result['business_date'] = business_date
        result.update(map_fields(row, {'source_id':'id','warehouse_id':'warehouseId','asin':'asin',
            'parent_asin':'variationAsin','sku':'sku','msku':'msku'}))
        result.update(map_fields(row, {'orders':'orders','units':'unitsOrdered','ad_impressions':'adsImpressions',
            'ad_clicks':'adsClicks','ad_orders':'adsOrders','refunds':'refunds'}, integer))
        currencies = set()
        unidentified_currency = False
        for target, source in {'sales':'orderProductSales','actual_sales':'discountCostSales','net_profit':'salesNetProfit',
                               'ad_sales':'adsSales','ad_spend':'adsSpend','refund_sales':'returnProductSales'}.items():
            amount = row.get(source + 'Amount')
            if amount is not None and not isinstance(amount, dict):
                raise ContractError('AMOUNT_NOT_OBJECT')
            if isinstance(amount, dict) and amount.get('currencyAmount') is not None:
                value = number(amount['currencyAmount'])
                currency = amount.get('currencyCode')
            else:
                value = number(row.get(source))
                currency = row.get('currency')
            if value is not None:
                if currency:
                    currencies.add(str(currency))
                else:
                    unidentified_currency = True
            result[target] = value
        if len(currencies) > 1:
            raise ContractError('MIXED_ROW_CURRENCIES')
        result['currency'] = None if unidentified_currency else next(iter(currencies), text(row.get('currency')))
    else:
        if day(row.get('createDate')) != business_date:
            raise ContractError('DATE_MISMATCH')
        result.update(map_fields(row, COMMON_ADS))
        result['campaign_id'] = required_id(row, 'campaignId')
        result['business_date'] = business_date
        result['currency'] = text(row.get('currencyCode') or row.get('currency'))
        result.update(map_fields(row, AD_TEXT[dataset]))
        result.update(map_fields(row, AD_NUMERIC.get(dataset, {}), number))
        result.update(map_fields(row, {'impressions':'impressions','clicks':'clicks','ad_orders':'adsOrders',
            'advertised_product_orders':'adsProductOrders'}, integer))
        result.update(map_fields(row, {'spend':'cost','ad_sales':'adsSales','advertised_product_sales':'adsProductSales',
            'other_product_sales':'otherProductSales'}, number))
        if dataset == 'sp_campaign':
            result['campaign_start_date'] = day(row.get('startDate'))
            result['campaign_end_date'] = day(row.get('endDate'))
        if dataset == 'sp_target':
            result['targeting_type'] = row.get('targetingType')
    return result
