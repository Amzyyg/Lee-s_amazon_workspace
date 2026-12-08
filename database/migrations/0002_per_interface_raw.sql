-- v2: one physical raw page table per selected business query endpoint.
-- Schema preparation only. Existing snapshots are not copied or migrated.
-- No ERP calls, no source writes, no deletion, no changes to core/mart data or current collectors.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';
DO $preflight$
BEGIN
    IF (SELECT max(version) FROM core.schema_version) IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'Expected schema version 1; migration is not a replay command';
    END IF;
END
$preflight$;

CREATE TABLE raw.interface_catalog (
    interface_code text PRIMARY KEY CHECK (interface_code ~ '^[0-9]{3}$'),
    interface_name text NOT NULL,
    endpoint text NOT NULL UNIQUE,
    documented_method text NOT NULL,
    dataset text NOT NULL UNIQUE,
    raw_table_name name NOT NULL UNIQUE,
    update_policy text NOT NULL CHECK (update_policy IN ('D','E','S','M','L'))
);
COMMENT ON TABLE raw.interface_catalog IS 'Selected read-only business sources and raw physical tables. Metadata only; no token, secrets, automatic scheduling or ERP writes. Policies: D day replacement, E entity change, S latest snapshot, M month, L dependent detail.';
INSERT INTO raw.interface_catalog
    (interface_code, interface_name, endpoint, documented_method, dataset, raw_table_name, update_policy)
VALUES
    ('009', '查询亚马逊店铺信息', '/middle/base/market/page', 'Post', 'shops', 'api_009_market_page', 'S'),
    ('012', '查询汇率设置', '/middle/base/rate/page', 'Post', 'api_012', 'api_012_rate_page', 'S'),
    ('017', '查询FBA配送信息列表', '/operation/sale/fbaShipment/page', 'Post', 'api_017', 'api_017_fbashipment_page', 'E'),
    ('018', '查询推广费用列表', '/operation/sale/openPromotionFee/page', 'Post', 'api_018', 'api_018_openpromotionfee_page', 'E'),
    ('019', '查询订单详情', '/operation/sale/order/detail', 'Get', 'api_019', 'api_019_order_detail', 'L'),
    ('020', '查询订单列表', '/operation/sale/order/page', 'Post', 'api_020', 'api_020_order_page', 'E'),
    ('021', '查询订单发货信息', '/operation/sale/orderFbaShipmentInfo/detail', 'Get', 'api_021', 'api_021_orderfbashipmentinfo_detail', 'L'),
    ('022', '查询订单费用明细详情', '/operation/sale/orderFee/detail', 'Get', 'api_022', 'api_022_orderfee_detail', 'L'),
    ('023', '查询退款订单列表', '/operation/sale/refundOrder/page', 'Post', 'api_023', 'api_023_refundorder_page', 'E'),
    ('024', '查询换货订单列表', '/operation/sale/replaceOrder/page', 'Post', 'api_024', 'api_024_replaceorder_page', 'E'),
    ('025', '查询推广资源列表', '/operation/sale/resource/page', 'Post', 'api_025', 'api_025_resource_page', 'S'),
    ('027', '查询退货订单列表', '/operation/sale/returnOrder/page', 'Post', 'api_027', 'api_027_returnorder_page', 'E'),
    ('028', '查询商品信息列表', '/operation/sale/selling/page', 'Post', 'listings', 'api_028_selling_page', 'S'),
    ('029', '查询FBA移除订单详情', '/purchase/sale/storageRemovalOrder/detail', 'Post', 'api_029', 'api_029_storageremovalorder_detail', 'L'),
    ('030', '查询FBA移除订单列表', '/purchase/sale/storageRemovalOrder/page', 'Post', 'api_030', 'api_030_storageremovalorder_page', 'E'),
    ('031', '查询FBA移除订单-物流信息', '/purchase/sale/storageRemovalOrderWithShipment/page', 'Post', 'api_031', 'api_031_storageremovalorderwithshipment_page', 'E'),
    ('032', 'ASIN分析', '/operation/ads/adsAsinAnalytical/page', 'Post', 'api_032', 'api_032_adsasinanalytical_page', 'D'),
    ('033', '关键词表现', '/operation/ads/adsKeywordAnalytical/page', 'Post', 'api_033', 'api_033_adskeywordanalytical_page', 'D'),
    ('034', '搜索词表现', '/operation/ads/adsKeywordAnalytical/query', 'Post', 'api_034', 'api_034_adskeywordanalytical_query', 'D'),
    ('035', '品牌广告-广告活动(V3)', '/operation/ads/adsSbCampaign/query', 'Post', 'api_035', 'api_035_adssbcampaign_query', 'D'),
    ('036', '品牌广告-广告创意(V3)', '/operation/ads/adsSbCreative/page', 'Post', 'api_036', 'api_036_adssbcreative_page', 'D'),
    ('037', '品牌广告-商品投放报表(V3)', '/operation/ads/adsSbTargeting/query', 'Post', 'api_037', 'api_037_adssbtargeting_query', 'D'),
    ('038', '展示广告-广告活动(V3）', '/operation/ads/adsSdCampaigns/query', 'Post', 'api_038', 'api_038_adssdcampaigns_query', 'D'),
    ('039', '展示广告-商品报表(V3)', '/operation/ads/adsSdProduct/query', 'Post', 'api_039', 'api_039_adssdproduct_query', 'D'),
    ('040', '商品广告-广告活动(V3)', '/operation/ads/adsSpCampaigns/query', 'Post', 'sp_campaign', 'api_040_adsspcampaigns_query', 'D'),
    ('041', '商品广告-广告位(V3)', '/operation/ads/adsSpPlacement/page', 'Post', 'sp_placement', 'api_041_adsspplacement_page', 'D'),
    ('042', '商品广告-商品报表(V3)', '/operation/ads/adsSpProduct/query', 'Post', 'sp_product', 'api_042_adsspproduct_query', 'D'),
    ('043', '商品广告-投放(V3)', '/operation/ads/adsSpProductTargeting/query', 'Post', 'sp_target', 'api_043_adsspproducttargeting_query', 'D'),
    ('044', '优惠券', '/operation/ads/coupon/query', 'Post', 'api_044', 'api_044_coupon_query', 'E'),
    ('045', '秒杀', '/operation/ads/deal/query', 'Post', 'api_045', 'api_045_deal_query', 'E'),
    ('046', '查询管理促销列表', '/operation/ads/openManagePromotion/query', 'Post', 'api_046', 'api_046_openmanagepromotion_query', 'E'),
    ('047', '查询会员折扣列表', '/operation/ads/openPrimeDiscount/query', 'Post', 'api_047', 'api_047_openprimediscount_query', 'E'),
    ('048', '品牌广告-关键词报表(V3)', '/operation/ads/sbKeywordsPage/query', 'Post', 'api_048', 'api_048_sbkeywordspage_query', 'D'),
    ('049', '品牌广告-广告位(V3)', '/operation/ads/sbPlacementPage/query', 'Post', 'api_049', 'api_049_sbplacementpage_query', 'D'),
    ('050', '品牌广告-用户搜索词(V3)', '/operation/ads/sbSearchKeywordsReport/page', 'Post', 'api_050', 'api_050_sbsearchkeywordsreport_page', 'D'),
    ('051', '商品广告-关键词报表(V3)', '/operation/ads/spKeywordsPage/query', 'Post', 'sp_keyword', 'api_051_spkeywordspage_query', 'D'),
    ('052', '商品广告-用户搜索词-关键词(V3)', '/operation/ads/spSearchKeywordsReport/page', 'Post', 'sp_search_keyword', 'api_052_spsearchkeywordsreport_page', 'D'),
    ('053', '商品广告-用户搜索词-投放(V3)', '/operation/ads/spSearchTargetingReport/page', 'Post', 'sp_search_target', 'api_053_spsearchtargetingreport_page', 'D'),
    ('054', '分时策略NEW', '/operation/ads/strategyTemplate/page', 'Post', 'api_054', 'api_054_strategytemplate_page', 'S'),
    ('057', '买家之声列表', '/operation/crm/customerVoice/page', 'Post', 'api_057', 'api_057_customervoice_page', 'S'),
    ('058', 'Feedback', '/operation/crm/feedback/page', 'Get', 'api_058', 'api_058_feedback_page', 'E'),
    ('059', 'Review', '/operation/crm/review/page', 'Post', 'api_059', 'api_059_review_page', 'E'),
    ('060', '查询标签管理信息', '/operation/crm/tags/page', 'Get', 'api_060', 'api_060_tags_page', 'S'),
    ('061', '财务利润分析-分摊记录', '/finance/sts/allocationDetail/page', 'Get', 'api_061', 'api_061_allocationdetail_page', 'M'),
    ('062', '查询财务利润分析V2-自定义字段', '/finance/sts/colData/query', 'Get', 'api_062', 'api_062_coldata_query', 'S'),
    ('063', '查询财务利润分析V2', '/finance/sts/financialAnalysis/page/V2', 'Post', 'api_063', 'api_063_page_v2', 'D'),
    ('064', '财务利润分析-月度查询V2', '/finance/sts/financialAnalysisMonth/query/V2', 'Post', 'api_064', 'api_064_query_v2', 'M'),
    ('065', '财务利润分析-结算明细', '/finance/sts/financialProfitAnalysis/page', 'Post', 'api_065', 'api_065_financialprofitanalysis_page', 'E'),
    ('066', '采购/到库成本分析', '/finance/sts/profitCostAnalysis/page', 'Post', 'api_066', 'api_066_profitcostanalysis_page', 'E'),
    ('067', '商品统计', '/operation/sts/listingAnalyze/page', 'Post', 'api_067', 'api_067_listinganalyze_page', 'D'),
    ('068', '商品表现', '/operation/sts/listingAnalyzeMultiIndex/page', 'Post', 'api_068', 'api_068_listinganalyzemultiindex_page', 'D'),
    ('069', '店铺统计', '/operation/sts/marketAnalyze/page', 'Post', 'api_069', 'api_069_marketanalyze_page', 'D'),
    ('070', '产品表现', '/operation/sts/productAnalyzeMultiIndex/page', 'Post', 'product_performance', 'api_070_productanalyzemultiindex_page', 'D'),
    ('071', '销售利润分析', '/operation/sts/saleProfit/page', 'Post', 'api_071', 'api_071_saleprofit_page', 'D'),
    ('072', '销售表现', '/operation/sts/salesAnalysis/page', 'Post', 'api_072', 'api_072_salesanalysis_page', 'D'),
    ('073', '店铺表现', '/operation/sts/storeSalesPerformance/page', 'Post', 'api_073', 'api_073_storesalesperformance_page', 'D'),
    ('074', '流量统计-ASIN', '/operation/sts/traffic/page', 'Post', 'api_074', 'api_074_traffic_page', 'D'),
    ('075', '流量数据-ASIN', '/operation/sts/trafficAnalysis/page', 'Post', 'api_075', 'api_075_trafficanalysis_page', 'D'),
    ('076', '流量统计-msku', '/operation/sts/trafficSku/page', 'Post', 'api_076', 'api_076_trafficsku_page', 'D'),
    ('077', '流量数据-msku', '/operation/sts/trafficSkuAnalysis/page', 'Post', 'api_077', 'api_077_trafficskuanalysis_page', 'D'),
    ('080', '查询SKU关联亚马逊MSKU', '/purchase/goods/amazonMsku/page', 'Post', 'api_080', 'api_080_amazonmsku_page', 'S'),
    ('082', '查询变体属性', '/purchase/goods/attribute/detail', 'Get', 'api_082', 'api_082_attribute_detail', 'L'),
    ('084', '查询品牌资料', '/purchase/goods/brand/page', 'Post', 'api_084', 'api_084_brand_page', 'S'),
    ('087', '查询品类信息', '/purchase/goods/category/page', 'Post', 'api_087', 'api_087_category_page', 'S'),
    ('089', '查询捆绑产品列表', '/purchase/goods/kbProduct/page', 'Post', 'api_089', 'api_089_kbproduct_page', 'S'),
    ('091', '查询父产品信息', '/purchase/goods/parentProduct/page', 'Post', 'api_091', 'api_091_parentproduct_page', 'S'),
    ('093', '查询产品详情', '/purchase/goods/product/detail', 'Get', 'api_093', 'api_093_product_detail', 'L'),
    ('094', '查询产品列表', '/purchase/goods/product/page', 'Post', 'api_094', 'api_094_product_page', 'S'),
    ('096', '查询团队信息', '/fulfillment/inventory/teamManagement/query', 'Post', 'api_096', 'api_096_teammanagement_query', 'S'),
    ('097', '查询调拨单详情', '/fulfillment/inventory/transfer/detail', 'Post', 'api_097', 'api_097_transfer_detail', 'L'),
    ('098', '查询调拨单列表', '/fulfillment/inventory/transfer/page', 'Post', 'api_098', 'api_098_transfer_page', 'E'),
    ('099', '查询站点库存分布', '/purchase/inventory/marketInventory/query', 'Get', 'api_099', 'api_099_marketinventory_query', 'L'),
    ('100', '查询自营仓进销存列表(旧)', '/purchase/inventory/purchaseSaleStorageSelf/page', 'Post', 'api_100', 'api_100_purchasesalestorageself_page', 'D'),
    ('101', '出入库明细V2', '/purchase/inventory/storageInbound/detail', 'Get', 'api_101', 'api_101_storageinbound_detail', 'L'),
    ('102', '出入库记录V2', '/purchase/inventory/storageInbound/page', 'Post', 'api_102', 'api_102_storageinbound_page', 'E'),
    ('105', '查询FBA库存列表（旧）', '/purchase/store/fbaInventory/page', 'Post', 'api_105', 'api_105_fbainventory_page', 'S'),
    ('106', '查询FBA库存列表V2', '/purchase/store/fbaInventory/page/V2', 'Post', 'api_106', 'api_106_page_v2', 'S'),
    ('107', '查询产品库存', '/purchase/store/inventory/page', 'Post', 'api_107', 'api_107_inventory_page', 'S'),
    ('110', '自发货订单-配货单列表', '/fulfillment/order/foOrder/page', 'Post', 'api_110', 'api_110_foorder_page', 'E'),
    ('111', '查询自配送订单列表', '/fulfillment/order/mfnOrder/page', 'Post', 'api_111', 'api_111_mfnorder_page', 'E'),
    ('112', '自发货订单-销售订单列表', '/fulfillment/order/soOrder/page', 'Post', 'api_112', 'api_112_soorder_page', 'E'),
    ('113', '查询采购退货单列表V2', '/fulfillment/store/storageReturn/page', 'Post', 'api_113', 'api_113_storagereturn_page', 'E'),
    ('115', '查询交货单明细', '/purchase/srm/lotNo/detail', 'Get', 'api_115', 'api_115_lotno_detail', 'L'),
    ('116', '查询交货单列表', '/purchase/srm/lotno/page', 'Post', 'api_116', 'api_116_lotno_page', 'E'),
    ('119', '查询采购计划明细', '/purchase/srm/plan/detail', 'PostParam', 'api_119', 'api_119_plan_detail', 'L'),
    ('120', '查询采购计划列表', '/purchase/srm/plan/page', 'Post', 'api_120', 'api_120_plan_page', 'E'),
    ('121', '查询采购订单详情', '/purchase/srm/procure/detail', 'Get', 'api_121', 'api_121_procure_detail', 'L'),
    ('122', '查询采购订单列表', '/purchase/srm/procure/page', 'Post', 'api_122', 'api_122_procure_page', 'E'),
    ('124', '查询采购主体', '/purchase/srm/purchaseSubject/list', 'Post', 'api_124', 'api_124_purchasesubject_list', 'S'),
    ('127', '采购订单快捷入库-查询待入库列表', '/purchase/srm/quickInbound/query', 'Post', 'api_127', 'api_127_quickinbound_query', 'S'),
    ('129', '查询关联采购订单信息', '/purchase/srm/relevancePoInfo/query', 'Get', 'api_129', 'api_129_relevancepoinfo_query', 'L'),
    ('131', '查询供应商信息', '/purchase/srm/supplier/page', 'Post', 'api_131', 'api_131_supplier_page', 'S'),
    ('134', '查询供应商产品列表', '/purchase/srm/supplierSkuQuote/page', 'Post', 'api_134', 'api_134_supplierskuquote_page', 'S'),
    ('136', '查询API物流商列表', '/fulfillment/ship/apiSupplier/list', 'Post', 'api_136', 'api_136_apisupplier_list', 'S'),
    ('137', '查询物流费用金额明细', '/fulfillment/ship/cost/page', 'Post', 'api_137', 'api_137_cost_page', 'E'),
    ('138', '查询物流费用分摊明细', '/fulfillment/ship/costShare/page', 'Post', 'api_138', 'api_138_costshare_page', 'E'),
    ('139', '查询自定义物流商列表', '/fulfillment/ship/customSupplier/page', 'Get', 'api_139', 'api_139_customsupplier_page', 'S'),
    ('140', '报关资料详情', '/fulfillment/ship/declaration/detail', 'PostParam', 'api_140', 'api_140_declaration_detail', 'L'),
    ('141', '报关资料列表', '/fulfillment/ship/declaration/list', 'Post', 'api_141', 'api_141_declaration_list', 'E'),
    ('142', '查询发货单列表', '/fulfillment/ship/delivery/page', 'Post', 'api_142', 'api_142_delivery_page', 'E'),
    ('143', '查询发货单明细', '/fulfillment/ship/delivery/query', 'Post', 'api_143', 'api_143_delivery_query', 'L'),
    ('145', '发货单-查看实际费用', '/fulfillment/ship/deliveryActualFee/query', 'Get', 'api_145', 'api_145_deliveryactualfee_query', 'L'),
    ('146', '查询发货单详情-装箱清单', '/fulfillment/ship/deliveryCarton/query', 'Post', 'api_146', 'api_146_deliverycarton_query', 'L'),
    ('147', '物流-查看费用', '/fulfillment/ship/deliveryCost/page', 'Post', 'api_147', 'api_147_deliverycost_page', 'E'),
    ('148', '发货单-查看分摊费用', '/fulfillment/ship/deliveryCostShareFee/query', 'Get', 'api_148', 'api_148_deliverycostsharefee_query', 'L'),
    ('149', '发货单-查看预估费用', '/fulfillment/ship/deliveryFee/query', 'Get', 'api_149', 'api_149_deliveryfee_query', 'L'),
    ('151', '查询FBA货件列表', '/fulfillment/ship/shipment/page', 'Post', 'api_151', 'api_151_shipment_page', 'E'),
    ('152', '查询FBA货件装箱清单', '/fulfillment/ship/shipmentAttachment/query', 'Post', 'api_152', 'api_152_shipmentattachment_query', 'L'),
    ('153', '查询FBA货件看板', '/fulfillment/ship/shipmentData/page', 'Post', 'api_153', 'api_153_shipmentdata_page', 'E'),
    ('154', '查询物流方式列表', '/fulfillment/ship/transport/list', 'Get', 'api_154', 'api_154_transport_list', 'S'),
    ('155', '批量查询包裹单详情及费用', '/fulfillment/ship/units/detail', 'Post', 'api_155', 'api_155_units_detail', 'L'),
    ('156', '查询STA货件装箱清单', '/fulfillment/ship/staShipmentBoxInfo/query', 'Post', 'api_156', 'api_156_stashipmentboxinfo_query', 'L'),
    ('157', '查询库位信息', '/fulfillment/store/location/page', 'Post', 'api_157', 'api_157_location_page', 'S'),
    ('158', '查询入库单列表V2', '/fulfillment/store/selfInboundListAndDetail/page', 'Post', 'api_158', 'api_158_selfinboundlistanddetail_page', 'E'),
    ('159', '查询仓库-FBA仓', '/purchase/inventory/fbaWarehouse/page', 'Post', 'api_159', 'api_159_fbawarehouse_page', 'S'),
    ('160', '查询仓库-自营仓', '/purchase/inventory/selfWarehouse/page', 'Post', 'api_160', 'api_160_selfwarehouse_page', 'S'),
    ('161', '查询仓库-供应商仓', '/purchase/inventory/supplierWarehouse/page', 'Post', 'api_161', 'api_161_supplierwarehouse_page', 'S'),
    ('162', '查询仓库信息列表', '/purchase/store/multiTypeWarehouse/page', 'Post', 'api_162', 'api_162_multitypewarehouse_page', 'S'),
    ('163', '广告发票历史记录', '/finance/asset/adsInvoice/page', 'Post', 'api_163', 'api_163_adsinvoice_page', 'E'),
    ('164', '查询其他费用分摊列表', '/finance/asset/allocationDashboard/page', 'Post', 'api_164', 'api_164_allocationdashboard_page', 'E'),
    ('165', '查询日期范围报告', '/finance/asset/dateRangeReports/page', 'Post', 'api_165', 'api_165_daterangereports_page', 'E'),
    ('166', 'FBA进销存-成本', '/finance/asset/fbaPsi/page', 'Post', 'api_166', 'api_166_fbapsi_page', 'M'),
    ('167', 'FBA进销存-数量', '/finance/asset/fbaPsiQuantity/page', 'Post', 'api_167', 'api_167_fbapsiquantity_page', 'M'),
    ('168', '查询销售回款分析', '/finance/asset/financialEventGroup/page', 'Post', 'api_168', 'api_168_financialeventgroup_page', 'E'),
    ('169', '查询月结算', '/finance/asset/monthlyStatementAmount/query', 'Post', 'api_169', 'api_169_monthlystatementamount_query', 'D'),
    ('170', '查询付款单列表', '/finance/asset/paymentbill/page', 'Post', 'api_170', 'api_170_paymentbill_page', 'E'),
    ('171', '查询退款单列表', '/finance/asset/paymentRefund/page', 'Post', 'api_171', 'api_171_paymentrefund_page', 'E'),
    ('172', '查询仓库进销存', '/finance/asset/selfPsi/page', 'Post', 'api_172', 'api_172_selfpsi_page', 'D'),
    ('173', '查询月度仓储费', '/finance/asset/storageFee/page', 'Post', 'api_173', 'api_173_storagefee_page', 'M'),
    ('174', '查询长期仓储费', '/finance/asset/storageLongFee/page', 'Post', 'api_174', 'api_174_storagelongfee_page', 'E'),
    ('175', '查询赔偿列表', '/operation/asset/compensateInfo/page', 'Post', 'api_175', 'api_175_compensateinfo_page', 'E'),
    ('176', '查询FBA库龄列表', '/fulfillment/inventory/inventoryAge/page', 'Post', 'api_176', 'api_176_inventoryage_page', 'D'),
    ('177', 'FBA库存分类账-一览视图-按日维度列表查询', '/fulfillment/inventory/storageLedger/page', 'Post', 'api_177', 'api_177_storageledger_page', 'D'),
    ('178', 'FBA库存分类账-一览视图-按月维度列表查询', '/fulfillment/inventory/storageLedgerMonth/page', 'Post', 'api_178', 'api_178_storageledgermonth_page', 'M'),
    ('179', '查询FBA进销存列表', '/purchase/inventory/purchaseSaleStorageFba/page', 'Post', 'api_179', 'api_179_purchasesalestoragefba_page', 'M'),
    ('180', 'FBA库存分类账-详细视图列表查询', '/purchase/inventory/storageLedgerDetail/page', 'Post', 'api_180', 'api_180_storageledgerdetail_page', 'D'),
    ('181', '查询FBA盘库列表', '/purchase/store/inventoryAdjustments/page', 'Post', 'api_181', 'api_181_inventoryadjustments_page', 'D'),
    ('182', '查询库存动作列表', '/purchase/store/inventoryEvent/page', 'Post', 'api_182', 'api_182_inventoryevent_page', 'D'),
    ('183', '查询已接收库存列表', '/purchase/store/inventoryReceipts/page', 'Post', 'api_183', 'api_183_inventoryreceipts_page', 'D');

-- Preserve all existing dataset names, batches, publication pointers and references.
ALTER TABLE raw.collection_batch DROP CONSTRAINT collection_batch_dataset_check;
ALTER TABLE raw.collection_batch ADD CONSTRAINT collection_batch_dataset_catalog_fk
    FOREIGN KEY (dataset) REFERENCES raw.interface_catalog(dataset);

DO $tables$
DECLARE
    item record;
BEGIN
    FOR item IN SELECT * FROM raw.interface_catalog ORDER BY interface_code LOOP
        EXECUTE format($ddl$
            CREATE TABLE raw.%I (
                batch_id bigint NOT NULL,
                dataset text NOT NULL DEFAULT %L CHECK (dataset = %L),
                page_no integer NOT NULL CHECK (page_no > 0),
                request_parameters jsonb NOT NULL,
                payload jsonb NOT NULL,
                fetched_at timestamptz NOT NULL DEFAULT now(),
                http_status integer NOT NULL,
                response_code text,
                source_row_count integer CHECK (source_row_count >= 0),
                next_cursor text,
                redacted_paths text[] NOT NULL DEFAULT '{}',
                PRIMARY KEY (batch_id, page_no),
                FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset)
            )
        $ddl$, item.raw_table_name, item.dataset, item.dataset);
        EXECUTE format('COMMENT ON TABLE raw.%I IS %L', item.raw_table_name,
            item.interface_code || ' ' || item.interface_name || ' ' || item.endpoint ||
            '. Complete business response per page; scope/business date/dimensions are in collection_batch. Schema prepared; collection/publication/retention integration is a separate step.');
        EXECUTE format('COMMENT ON COLUMN raw.%I.payload IS %L', item.raw_table_name,
            'All business fields including nested arrays and future fields. Credential values redacted with paths recorded. Do not truncate to a field allowlist.');
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON raw.%I TO yfn_collector', item.raw_table_name);
    END LOOP;
END
$tables$;
GRANT SELECT ON raw.interface_catalog TO yfn_collector;
-- DELETE only on new interface page tables for atomic snapshot/day replacement. No TRUNCATE/DDL or old table deletion; reader has no raw access.

-- Independent raw publication; does not alter existing core/mart publication.
CREATE TABLE raw.current_batch (
    dataset text NOT NULL,
    source_account text NOT NULL,
    scope_key text NOT NULL,
    batch_id bigint NOT NULL UNIQUE,
    status text NOT NULL DEFAULT 'published' CHECK (status = 'published'),
    published_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (dataset, source_account, scope_key),
    FOREIGN KEY (batch_id, dataset, source_account, scope_key, status)
        REFERENCES raw.collection_batch(batch_id, dataset, source_account, scope_key, status)
);
CREATE TABLE raw.entity_head (
    dataset text NOT NULL,
    source_account text NOT NULL,
    scope_base text NOT NULL,
    entity_key text NOT NULL,
    batch_id bigint NOT NULL,
    page_no integer NOT NULL CHECK (page_no > 0),
    record_path text[] NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (dataset, source_account, scope_base, entity_key),
    FOREIGN KEY (batch_id, dataset) REFERENCES raw.collection_batch(batch_id, dataset)
);
GRANT SELECT, INSERT, UPDATE ON raw.current_batch, raw.entity_head TO yfn_collector;
-- Empty tables only: no copy/migration of existing snapshots in this step.
DO $verify$
DECLARE
    item record;
    expected_count bigint;
    actual_count bigint;
BEGIN
    IF (SELECT count(*) FROM raw.interface_catalog) <> 139 THEN
        RAISE EXCEPTION 'Wrong interface catalog count';
    END IF;
    FOR item IN SELECT * FROM raw.interface_catalog LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                       WHERE n.nspname='raw' AND c.relname=item.raw_table_name AND c.relkind='r') THEN
            RAISE EXCEPTION 'Missing physical table %', item.raw_table_name;
        END IF;
    END LOOP;
END
$verify$;
INSERT INTO core.schema_version(version) VALUES (2);
COMMIT;
