// FBA inventory aging: the aging page, its navigation entry and the age-bucket columns of the FBA current-stock table.
// Money is always CNY, displayed as RMB W (1 W = 10,000 yuan). Counts are pieces (pcs) or SKUs.
export const enAging = {
  // navigation / page
  'nav.inventoryAging': 'FBA inventory aging',
  'aging.subtitle': 'Current FBA stock by inventory-age bucket, valued at purchase cost plus first-leg freight',

  // FBA current-stock table and inspector (age quantity columns, headers are day ranges)
  'fba.group.aging': 'Aging',
  'fba.column.age0To30': '0–30 days',
  'fba.column.age31To60': '31–60 days',
  'fba.column.age61To90': '61–90 days',
  'fba.column.age91To180': '91–180 days',
  'fba.column.ageOver180': '>180 days',
  'fba.inspector.aging': 'Inventory age',
  'fba.aging.note': 'Quantity per source age bucket. This is not an exact or an average age.',

  // filters
  'aging.filter.shop': 'Shop',
  'aging.filter.region': 'Region',
  'aging.shop.all': 'All shops',
  'aging.region.all': 'All regions',
  'aging.action.refresh': 'Refresh',

  // meta line
  'aging.meta.asOf': 'Source time',
  'aging.meta.rows': 'Source rows',
  'aging.meta.scope': 'Scope: {shop} · {region}',
  'aging.completeness.empty': 'No data',
  // snapshot info icon next to the title
  'aging.info.button': 'Snapshot and calculation notes',
  'aging.info.buttonWarn': 'Snapshot and calculation notes (data quality warning)',
  'aging.info.title': 'Snapshot details',
  'aging.info.completeness': 'Completeness',
  'aging.info.scope': 'Selected scope',
  'aging.info.mismatchRows': 'Age bucket mismatch rows',
  'aging.info.missingSkuRows': 'Rows without SKU',
  'aging.info.warnings': 'Data quality warnings',

  // units
  'aging.unit.rmbW': 'RMB · W',
  'aging.unit.sku': 'SKUs',
  'aging.unit.pcs': 'pcs',

  // about popover
  'aging.about.button': 'About this page',
  'aging.about.scope': 'Current FBA stock only (source api_107). Domestic and in-transit warehouses are excluded; each source row is counted once, never once per marketplace.',
  'aging.about.value': 'Value = quantity × (purchase cost + first-leg freight), in CNY and shown in W (1 W = 10,000 yuan). Selling = available + reserved. In transit = inbound + ERP awaiting out + ERP awaiting shipment.',
  'aging.about.buckets': 'The source reports five quantity buckets (0–30, 31–60, 61–90, 91–180, >180 days). They are not an exact or an average age, and nothing finer is estimated.',
  'aging.about.ratio': 'The >90 and >180 shares divide the aged quantity by the selling quantity (available + reserved). They are not capped, so a value above 100% means the age buckets exceed the selling quantity.',
  'aging.about.sku': 'SKU counts are distinct source account + SKU pairs with stock in the age range. The same SKU in several warehouses counts once.',

  // KPI strip
  'aging.section.kpi': 'Key figures',
  'aging.kpi.inventoryValue': 'Total inventory value',
  'aging.kpi.sellingValue': 'Selling inventory value',
  'aging.kpi.transitValue': 'Transit value',
  'aging.kpi.over90Ratio': '>90 days share',
  'aging.kpi.over90SkuCount': '>90 days SKUs',
  'aging.kpi.over180Ratio': '>180 days share',
  'aging.kpi.over180SkuCount': '>180 days SKUs',
  'aging.kpi.knownOnly': 'Known part only: {value} W · {rows} rows missing',
  'aging.kpi.sourceMissing': 'Source values are missing',
  'aging.kpi.ratioUnavailable': 'Needs a positive selling quantity and complete age data',
  'aging.kpi.ratioBasis': '{part} / {whole} pcs selling',
  'aging.kpi.countUnavailable': 'SKU identity or age data is missing',
  'aging.incomplete': 'Incomplete',
  'aging.unavailable': 'Unavailable',
  'aging.cell.knownOnly': 'Known part only: {value} {unit} · {rows} rows missing',

  // rings
  'aging.section.structure': 'Age structure',
  'aging.chart.value': 'Value by age',
  'aging.chart.quantity': 'Quantity by age',
  'aging.chart.category': '>90-day quantity by category',
  'aging.chart.total': 'Total {value} {unit}',
  'aging.chart.aria': '{title}: doughnut chart',
  'aging.ring.partial': 'Ring not drawn: {count} segment(s) or the total are incomplete, so the segments would not add up to a whole. Known values are listed.',
  'aging.ring.unavailable': 'No usable data to draw this ring.',
  'aging.ring.empty': 'No stock in this scope.',
  'aging.category.unknown': 'Unclassified',
  'aging.category.others': 'Others ({count} categories)',
  'aging.category.skuHead': 'SKUs',
  'aging.category.partial': '{count} category quantities or the total are incomplete; shares are hidden and known quantities are listed separately.',
  'aging.category.unavailable': 'No usable category data is available.',
  'aging.category.empty': 'There is no stock over 90 days in this scope.',

  // bucket table
  'aging.table.title': 'Bucket structure',
  'aging.table.bucket': 'Age bucket',
  'aging.table.quantity': 'Quantity (pcs)',
  'aging.table.quantityShare': 'Quantity share',
  'aging.table.value': 'Value (RMB · W)',
  'aging.table.valueShare': 'Value share',
  'aging.table.note': 'Buckets are source quantity ranges, not an exact or an average age. Shares appear only when all five buckets are complete.',
  'aging.bucket.notReturned': 'Not returned by the server',

  // warnings and states
  'aging.warning.missingValues': 'Some rows lack a quantity or a unit cost, so the affected values are incomplete.',
  'aging.warning.ageBalanceMismatch': '{count} rows: the age buckets do not add up to available + reserved. Nothing was forced to balance.',
  'aging.warning.missingSku': '{count} rows have no SKU identity, so SKU counts that need it are unknown.',
  'aging.warning.noPublishedSnapshot': 'No published FBA stock snapshot is available.',
  'aging.warning.other': 'Server warning: {code}',
  'aging.partial.title': 'Some figures are incomplete',
  'aging.partial.detail': 'Figures marked Incomplete are not totals, and a missing value is never counted as zero.',
  'aging.empty.title': 'No FBA stock rows in this scope',
  'aging.empty.detail': 'The selected shop and region have no published current FBA stock.',
  'aging.unavailable.title': 'FBA aging data is unavailable',
  'aging.unavailable.detail': 'There is no usable published data. Nothing is estimated or filled in.',
  'aging.error.notInstalled': 'The aging data migration (0030) is not installed on the server yet.',
  'aging.error.badQuery': 'The server rejected the shop or region filter.',
} as const
