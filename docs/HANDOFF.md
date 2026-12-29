# 交接（只放未结工作）

[历史全文](archive/2026-12-HANDOFF.md)（默认不读）

## 等用户确认或试用
| 事项 | 还剩什么 | 证据 |
|---|---|---|
| 工作台细节修改 10 条（12-17，已云端） | 重新登录[正式站](http://42.194.143.38:18080/overview)看：分布卡运营选择框与绿色、销售表现一行布局、售后综合可视化、各页「!」、旧 Agent 菜单入口。回退见发布记录 | [发布](release/workbench-details-20261217/RESULT.md) |
| Hozelock 采购订单生成器（已云端） | 重新登录核验：「流程图」标签两种视图、筛选、打印；改一个 SKU 授权费看「手动」标记、总价和「恢复比例」；缩略图与 5 列、价格表行内改价、配件格图片；用 Excel/WPS 核对试单。停用：服务器 `sudo systemctl disable --now hozelock-po` | [安装回执](../artifacts/2026-12/hozelock-po-20261222/server/04-install.json) · [外网验收](../artifacts/2026-12/hozelock-po-20261222/server/05-verify.json) · [工具说明](../tools/hozelock-po/README.md) |
| 经营、选品 Agent 与库存 | 云端 HTTP 明文。登录后待验选品报告与追问、经营重连、设备和库存页面 | [选品](release/product-research-20261223/RESULT.md) · [经营与库存](release/inventory-stages-20261216/RESULT.md) |
| Agent 经营台 | 方案 A 已[上线](http://42.194.143.38:18080/agent/console)，待登录看两个空间、历史会话、右栏报告和内部数据真实查询，并试跑库龄、出单时间示例。积加接入已上线，待用户在「设置 → MCP 数据服务 → 积加 ERP」填写账号，再按实际返回格式核对「销售表现」「产品库存与库龄」。第三步余下的预填确认卡和岗位经验待授权。保留 `console-a-20261229-r1` 和 `agent-channels-20261225-r1` 目录。选品写进度时磁盘出错需手动停止 | [发布](release/jijia-live-20261229/RESULT.md) |
| 库存分段与采购历史 | 下次日采查 121 是否取到 129 补的 11 单详情。查清 12-15 样本 72 款的同期单号、收货时间、渠道权限、状态、创建日及 116 非空分页。核查国内整页对账约 6 秒耗时，验收正式页面桌面和窄屏。保留全站测试待查项。5 次列表和 12 次详情（含旧单）已用完，半年补数未执行，原范围 2026-06-15 至 12-15 | [发布](release/inventory-stages-20261216/RESULT.md) · [分段验收](agent/库存分段本地验收-20261215.md) · [缺单](../讨论组/归档/2026-12/库存采购在途-20261215/缺单与库存分段核验.md) · [补数条件](agent/经营库存合并验收-20261215.md) |
| 全站首查提速 | 测浏览器首查，再查出单时间与广告。单独优化采集健康区，观察总览 Redis 复用和首次出数 | [三方结论](../讨论组/归档/2026-12/全站提速与Redis-20261215/总结.md) · [35 个视图](../讨论组/归档/2026-12/全站页面提速-20261215/提速方案.md) |
| 蓝色工作台 | [云端](http://42.194.143.38:18080/) 待真实账号复核总览到销售、汇率与详情。利润率只筛当前页 | [回执](release/blue-order-20261212/RESULT.md) |
| 出单时间分布 | [云端 v2](http://42.194.143.38:18080/sales/order-time) 待登录后复核排版、提示及抽屉。促销参考日期覆盖 2025–26 年，后续需补 | [发布核验](release/blue-order-20261212/RESULT.md) · [回滚](release/blue-order-20261212/09-rollback.txt) |
| 业绩管理、季度名单、首页双列速览与 Amazon 风格改版（已上线） | 云端 `performance-roster-20261210T1002Z`；登录后验视觉、名单增删、目标保存与读写并发 | [业绩与前端发布回执](PROJECT_STATUS.md) · [前端进度](frontend-design/amazon-redesign/PROGRESS.md) · [业绩](performance-goals.md) |
| 03-ASIN分析 Skill v3.0.0（12-09，本地包） | 看真实报告确认格式；已知限制：国内库存 / 去年同期 0 行、在途无到货日、历史回放仅作参考 | `artifacts/2026-12/ASIN分析完整迭代-20261208/verify-run-20261209-r2.md` |
| 广告采集 `nextId` 修复（12-08）、国内仓 147 加入采集（12-03），均已云端 | 刷新页面看视觉；领星 11-16 新增的 9249 / 9250 两个接口未接入 | `docs/release/` 下 `collector-ads-nextid-20261208/RESULT.md`、`collector-warehouse-147/RESULT.md` |
| 11 月云端发布 5 项 | 真实使用与视觉待验，明细已移入归档 | [归档](archive/2026-12-HANDOFF.md)末节 |

## 等用户授权
| 事项 | 需要授权什么 | 证据 |
|---|---|---|
| 经营台真实渠道与数据服务 | 卖家精灵、西柚连接测试（可能计费）和付费取数。西柚字段待真实样本。另定：停止后重新确认是否复用已付费数据 | [契约](Agent经营台-contract.md) |
| 运营 VOC 分析试跑 | 已上线；待授权用真实模型试一两款，看过标签再放开 | [上线](release/voc-agent-20261224/RESULT.md) |
| 站外调研 Skill v2.2.2（12-10，本地） | 联网实测德国锂电吹叶机，查对话进度、限流、422 和并发总用时；仍远超 10 分钟再定是否减量 | `讨论组/归档/2026-12/站外调研格式迁移-20261209/卡7-并发.md` |
| SKILL 工厂 v2.0.0（12-09，本地） | 用它实际做 1 个 Skill 试跑；有可复用经验按 `references/pending-lessons.md` 登记 | `SKILL创建专属/skill-factory/`、`讨论组/归档/2026-12/SKILL工厂迭代-20261209/合成.md` |
| 凭据轮换（安全遗留） | 只读账号凭据曾在工具输出暴露（按用户要求暂不轮换）；11-05 联合发布时旧青龙应用凭据未撤销 | `docs/release/database-readonly-account/RESULT.md`、`artifacts/2026-12/joint-release-20261105/` |

## 还没做完
| 事项 | 卡在哪 | 证据 |
|---|---|---|
| Agent 底座 | [每日留存](每日留存-contract.md)已[上线](release/daily-retention-20261225/RESULT.md)，12-27 01:50 采集后须用户同意再只读 `05-verify.txt`，连看 3 天，另核三项历史查询。功能包按现有登录管理 | [总结](../讨论组/Agent底座-20261225/总结.md) · [发布](release/agent-packages-20261226/RESULT.md) |
| 管理看板（未开发） | 见第七节待定项，另定断货损失是否估算 | [看板](../讨论组/归档/2026-12/管理看板-20261217/总结.md) · [管理视角](../讨论组/归档/2026-12/管理视角-20261218/总结.md) |
| 报表提速 R5（12-14，已全部上线） | 第 11 步：登录后 4 个完整页面计时。回滚命令见发布目录（需单独授权） | `docs/release/` 下 `reporting-current-20261214/`、`combined-ba-20261214/RESULT.md` |
| Carbon C 前端改版与广告查询提速（12-10） | Carbon C 已发布，正式登录后的业务页面待抽验。广告发布运行号 `ad-effective-20261210-b` 已到 S0；先查广告接口失败和首次填表读取超过 60 秒的原因，晚间再按手册评估 S1。用户已授权既定数据库方案，禁止本机定时任务 | [新会话交接清单](../exports/工作台改版交接-20261210/交接清单.md)、[发布手册](release/ad-effective-batch-20261209/README.md) |
| 性能与数据质量（11-16） | 诊断 ASIN 样本约 7 秒、广告 totals-only 未优化；Top100 / 关键词新鲜源失败待补 | `docs/performance-quality-closeout-20261116.md` |
| ERP 细节性能（11-07） | 广告约 10–12 秒、异常约 10.6 秒 | `docs/frontend-design/DETAIL_POLISH.md` |
| 翻译自动化 | 全量回填完成与四路失败接手待自然运行核实 | `docs/translation-routing.md` |
| 经营诊断 V1 | mart 缺 COGS / 平台费类型，净利润的广告口径未证实 | `docs/business-diagnostics.md` |
| 仓库清理后续 | 前端发布后核验经营 Agent 入口。保留 `workbench-20261209T101500Z`（当前与回滚版依赖它）。新青龙 ID53 为 094 产品列表，勿按旧表删除。待定：`AdminAuthPipeline.cs:34-59` 旧内部服务放行、旧 Agent 文档（保留 yfn-skill-creator）、Git 入库范围。Skill 云端交付继续暂停 | [退役回执](./release/agent-retire-20261216/RESULT.md) · `artifacts/2026-12/清理备份-20261216/` |
| 058 / 061 采集 | GET 数组编码未证实，需官方示例，不再试探重跑 | `collectors/raw_contracts.json` |

## 仍有效的提醒
- 不自动追加付费或生产操作；不重放发布、不重复添加 Key、不自动换模型。
- `frontend/` 是唯一权威 UI。
- 采集接口：28 个操作类与用户点名的 64 项一律排除，不得恢复（`docs/用户排除接口原文.txt`）。
