// Display labels for the data browser: schema columns, preview headers and the value inspector.
// Only the DISPLAYED label is translated. The stored field key, the row values, the query/sort keys and the raw
// payload stay exactly as the database and the collector produce them; unknown keys fall back to the key itself,
// so a new column is shown under its real name instead of an invented Chinese one.

/**
 * Base label per stored field key. Keys are the PostgreSQL column names exposed by mart.dataset_fields
 * (raw page columns, core/mart shared scope columns, shops, listings, advertising facts, sales facts).
 */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  // Raw page columns (every raw.dataset is one interface page table with this fixed column set).
  batch_id: '批次ID',
  dataset: '数据集',
  page_no: '页码',
  request_parameters: '请求参数',
  payload: '响应原文',
  fetched_at: '抓取时间',
  http_status: 'HTTP状态码',
  response_code: '响应码',
  source_row_count: '源行数',
  next_cursor: '下一页游标',
  redacted_paths: '脱敏字段路径',

  // Published-scope and position columns shared by core and mart datasets.
  source_account: '来源账号',
  scope_key: '范围键',
  published_at: '发布时间',
  row_no: '行号',
  raw_path: '原始记录路径',
  interface_code: '接口代码',
  interface_name: '接口名称',
  update_policy: '更新策略',
  business_date: '业务日期',
  market_id: '站点ID',
  currency: '币种',

  // Shops.
  market_name: '站点名称',
  store_name: '店铺名称',
  seller_id: '卖家ID',
  country_id: '国家ID',
  country_code: '国家代码',
  country_name: '国家名称',
  area_id: '区域ID',
  area_name: '区域名称',
  warehouse_id: '仓库ID',
  warehouse_name: '仓库名称',
  market_state: '站点状态',
  api_state: '接口状态',
  ads_state: '广告状态',

  // Listings.
  listing_id: 'Listing ID',
  parent_listing_id: '父Listing ID',
  asin: 'ASIN',
  parent_asin: '父ASIN',
  sku: 'SKU',
  msku: 'MSKU',
  fnsku: 'FNSKU',
  title: '标题',
  image_url: '主图地址',
  brand: '品牌',
  category: '类目',
  category_id: '类目ID',
  category_name: '类目名称',
  sales_state: '销售状态',
  asin_type: 'ASIN类型',
  fulfillment: '配送方式',
  sales_manager: '销售负责人',
  sales_manager_ids: '销售负责人ID列表',
  product_manager: '产品负责人',
  product_manager_id: '产品负责人ID',
  sale_price: '售价',
  avg_seven_units: '7日均销量',
  avg_fifteen_units: '15日均销量',
  avg_thirty_units: '30日均销量',
  fba_quantity: 'FBA库存数量',
  fbm_quantity: 'FBM库存数量',
  review_quantity: '评论数',
  rating_quantity: '评分数',
  average_star: '平均星级',

  // Advertising facts.
  ad_type: '广告类型',
  report_kind: '报表类型',
  campaign_id: '广告活动ID',
  campaign_name: '广告活动名称',
  group_id: '广告组ID',
  group_name: '广告组名称',
  portfolio_id: '广告组合ID',
  portfolio_name: '广告组合名称',
  source_id: '来源记录ID',
  target_id: '投放ID',
  keyword_id: '关键词ID',
  keyword_text: '关键词',
  match_type: '匹配方式',
  expression: '投放表达式',
  search_term: '搜索词',
  placement: '广告位',
  targeting_type: '投放方式',
  serving_status: '投放状态',
  state: '状态',
  currency_source: '币种来源',
  daily_budget: '每日预算',
  bid: '竞价',
  impressions: '曝光',
  clicks: '点击',
  cost: '广告花费',
  ad_orders: '广告订单',
  ad_sales: '广告销售额',
  ad_spend: '广告花费',

  // Sales facts.
  source_key: '来源报表',
  dimension: '统计维度',
  owner: '负责人',
  orders: '订单',
  units: '销量',
  sales: '销售额',
  actual_sales: '实际销售额',
  net_profit: '净利润',
  refunds: '退款数',
  refund_amount: '退款金额',
  returns: '退货数',

  // Coverage.
  currency_mode: '币种模式',
  row_count: '行数',
  projected_at: '投影时间',
  projected_rows: '投影行数',
  warnings: '警告项',
}

/**
 * Same stored key, different business meaning in a specific dataset. Ads facts carry the campaign state and the
 * advertised product title; the coverage dataset counts collection rows and groups by the requested dimension.
 */
const DATASET_FIELD_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'core.reporting_ad_daily': { state: '广告活动状态', title: '广告商品标题' },
  'mart.reporting_ad_daily': { state: '广告活动状态', title: '广告商品标题' },
  'mart.reporting_coverage': { dataset: '覆盖数据集', dimension: '分组维度', row_count: '采集行数' },
}

/** Chinese label for a stored field key inside one dataset; the key itself when no business label is known. */
export function dataFieldLabel(datasetId: string | null, fieldName: string): string {
  const scoped = datasetId === null ? undefined : DATASET_FIELD_LABELS[datasetId]
  return scoped?.[fieldName] ?? FIELD_LABELS[fieldName] ?? fieldName
}
