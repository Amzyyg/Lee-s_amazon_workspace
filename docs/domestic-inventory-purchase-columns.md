# 国内库存：负责人及采购数量列

## 当前状态（2026-11-20）

**2026-11-20 17:43 已完整配套云端启用。** 0035事务迁移保持8638行及所有旧字段，追加PO/采购两列，配套API已发布并仅重启API；真实样例两项均200，与独立数据库查询一致，网页生产解析器通过。准确版本/回执/保全见[本次发布](./release/server-workbench/purchase-api-20261120T094202Z/RESULT.md)。浏览器视觉/交互未验。

## 本次范围

- 国内库存按SKU、按仓库两种表格均移除ASIN/MSKU/FNSKU列；底层身份字段、精确查询和详情身份仍保留，不影响FBA页面。
- 负责人使用既有`identity.ownerName`，前移并默认显示，不再受默认关闭的分类列组控制。SKU父行从同组已返回的仓库记录去重展示全部负责人，缺失仍显示缺失。
- 新增默认显示的“PO 相关数量”`quantities.poQuantity`、“采购数量”`quantities.purchaseQuantity`，归入既有默认开启的ERP列组；详情面板同步显示。
- 两列支持仓库行排序和SKU组独立汇总/排序。沿用每个字段自己的`sum/reported/missing`，不将两项相加、不计入实体库存，也不改变原8字段的`stockPresence`判定。
- null/空源值不补0；已有decimal string传输与前端解析保持。采购数量不包含PO单号或订单状态推断。

## 数据链与启用顺序

1. `database/migrations/0035_domestic_inventory_purchase_quantities.sql`：新建`core.domestic_inventory_purchase_fields`，从已发布domestic_transit范围的api_107原始行独立提取`poQuantity/purchaseQuantity`；缺失/空字符串映射NULL。
2. 按`batch_id + page_no + ordinal`左连接到原国内库存，向`mart.domestic_inventory_current`末尾追加`po_quantity/purchase_quantity`。既有列顺序、品类关联与记录粒度保留；不改原0014或FBA视图。
3. `backend/Modules/DomesticInventoryQueries.cs`：options/columns、数量映射、排序白名单、SKU汇总字段接线。
4. `frontend/src/types/domesticInventory.ts`、`api/domesticInventory.ts`、`views/inventory/domesticColumns.ts`及SKU表/详情：类型、解析、共用列、负责人展示。

**不要只启用新版API而遗漏0035迁移**：新版SKU聚合和排序依赖两个新增数据库列。旧API不会在server columns中公布这两列，新前端会保持隐藏而不是伪造数字。

## 已执行验证

- `node tests/run.mjs --only domesticSku`：11/11通过，涵盖默认列、删除列、负责人、两数量独立、0/null/缺字段、汇总缺失计数及排序。
- 前端`npm run typecheck`通过；直接运行Vite build到会话scratch通过，只有包体积警告，未覆盖既有frontend/dist。
- 后端检查项目编译通过，0警告/0错误；`--only domestic-inventory`：20项通过、数据库连接0。编译输出隔离在会话scratch，不替换运行API。
- 迁移静态核对：原字段独立numeric映射、domestic范围、精确行关联、既有列前缀、不补0、不含业务DML。
- 上一轮已保存的真实原始记录核对：`sku4F0055O_4-JP`为poQuantity=200、purchaseQuantity=200、availableQuantity=0。本轮未重新查询数据库；不将样本核对称为新API实盘验收。

迁移、真实视图、API和前端解析已验证；尚未做浏览器视觉/交互验收。原本地专项证据保留，不将旧未授权边界当当前状态。
