# 国内PO/采购数量与异常规则计数完整配套上线

2026-11-20 17:43云端已完成0035迁移、业务API发布与真实只读验收。current为`purchase-api-20261120T094202Z`。用户明确授权本轮数据库及云端服务配套，不再仅前端发布。

## 迁移和运行

- 0035执行前确认视图不存在。事务内记录原mart全部行JSON，新增core采购字段视图及mart末尾po_quantity/purchase_quantity，提交前EXCEPT ALL双向核对全部旧字段/行粒度一致，检查新增来源坐标不重复。迁移后8638行、原36列顺序保持、新增2列；yfn_reader SELECT保持。无业务原始表DML。
- 与上一API源码基线metadata比较，仅DomesticInventoryQueries.cs、OverviewAnomalyContracts.cs、OverviewAnomalyEvaluator.cs有差异。原有ASIN等功能保持。Release构建0警告0错误，不升级依赖。
- 包19运行文件＋manifest，7,339,294字节，SHA256 `0d947218c657aa34b6bc775d0696321ee631e741fdf7a34984f16f15fc8bb0b9`；按deps清单打包，独立解包哈希通过，服务器内存秘密排除通过，无private上传。
- 独立候选264公共文件核对，当前前端和Agent从云端原样复制，不回退17:33前端/附件删除。
- 仅API从986139切至2122811并健康；Agent2113608/Web559403及启动时间、三个数据容器身份保持。91个Agent私有文件和保护配置摘要一致。Agent保持旧cwd正常运行，旧目录不删除。
- 01预检、02迁移、03上传、04候选、05切换、06只读核验均在执行前提供本地TXT；回执位于tmp同批目录。无重复写入，代码回退未触发。数据库为向后兼容追加迁移，若代码回退不删除新列、不恢复旧私有数据。

## 真实证据

- `/api/inventory/domestic/options`公开poQuantity、purchaseQuantity字段。
- SKU `sku4F0055O_4-JP`、账号jijia-main：独立数据库读取PO=200、采购=200、1行；实际仓库查询API对应值一致，SKU分组API也返回成功。没有把两项加进现货。
- 三类异常真实API返回ruleMatchCounts：周转all59（slowStock34/noSales4d13/lowStock24），净利润all211（netLoss199/lowNetMargin80/marginDrop22），广告all253（clicksNoOrders36/lowCvr101/highCpa130/highTacos35/zeroOrderWatch33）。每页25条，all均等于总数，规则可重叠不相加；三类completeness仍partial，缺数语义保留。
- 将真实响应离线送入网页生产domestic/anomalies解析器，1个国内行＋3个异常响应均通过，网络请求0。实际responses保存在tmp本批供追溯，不公开业务全文。

本两项配套无剩余上线阻塞。未执行浏览器视觉/登录点击验收，没有模型、Embedding、采集或业务写入。工作流报告的独立真实复验问题不在本次范围，不因此宣称解决。
