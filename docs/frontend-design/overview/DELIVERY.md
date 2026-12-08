# 总览板块交付与验证边界

## 2026-11-04增量（20:31服务器已启用；取代下方贡献展示的现行描述）

移除顶部技术元数据与品类/站点贡献展示及定位入口，保留币种/换汇限制与源警告；净利润明确为ERP `net_profit`，广告费不重复扣减。日期覆盖与站点等完整性分开提示。广告日趋势保留账户换汇并按唯一活动范围汇总，修复换汇全空/跨月重复；前端未知保持缺失、覆盖使用item.coverage。原构建及7项后端/4组前端离线通过后，用户授权部署到`fix-20261104T122928Z`；21项服务器定向验证通过，站点49近30天广告花费30/30有值、日和总额CNY90954.375一致，当前静态资源已提供。公网匿名401可达；未浏览器/其他范围验收，详见[最新交接](../../HANDOFF.md)。

## 本次结果

新增 `/overview`，导航首项“总览”，不改变 `/` 原有广告首页跳转。以 ECharts 图表和指标卡展示销量、GMV、净利润、净利润率、品类贡献、站点贡献、广告及当前库存，不引入数据表格。支持日期、站点、展示币种；销售趋势指标与贡献指标可切换，广告支持 All/SP/SB/SD。

Claude 设计记录：`OVERVIEW_DESIGN.md`。业务范围与契约：`OVERVIEW_PRD.md`、`OVERVIEW_CONTRACT.md`。

## 代码边界

- 新增 `frontend/src/views/overview/`、`frontend/src/api/overview.ts`、`frontend/src/types/overview.ts`。
- 仅在既有 `api/endpoints.ts`、`config/navigation.ts`、`router/index.ts` 注册总览；中英 `i18n/*.parity.ts` 增加107个键。保留原路径、标识符、既有模块行为。
- 新增 `backend/Modules/OverviewQueries.cs` 及 `Program.cs` 一行注册：`POST /api/overview/query`。
- 不改数据库、采集/加工、依赖、其他业务模块、部署配置或默认首页。没有提交或推送。

## 指标口径

- 销售仅用 `mart.reporting_sales_daily` 的 `salesAnalysis` / `asin`，GMV=`sales`，净利润=`net_profit`，净利率由同范围汇总净利润除以GMV，非行利润率均值。
- 汇率按账户和业务月份处理后汇总；与事实位于同一只读 RepeatableRead 事务。原币各自展示，不混加；缺数、零值、未换算分别保留。
- 品类按销售事实当日品类归属，重复成员去重；缺失、多品类分别进入未分类/归属不明确组，不重复计数。站点按事实 `market_id`，标签关联不放大事实。
- 广告复用既有 `/api/ads/overview/query`，使用活动粒度，独立说明实际换算币种、覆盖和来源；广告销售额不作GMV，广告花费不用于重算净利润。
- FBA与国内仓分别读现有当前快照，彼此不合并，库存字段之间不相加。销售日期和站点不筛选库存，并明确提示。单位不一致或缺失时数量汇总为未知，不显示误导性合计。
- 已修正部分覆盖状态：已有部分发布但没有完整日期仍是partial；已知但整段未发布的站点保留在全站点覆盖预期中。缺少站点身份时不宣称覆盖完整。已有事实不会被覆盖状态隐藏。

## 已执行的必要验证

1. 前端 `npm run build`：退出0，包含 `vue-tsc --noEmit` 和 Vite 构建。有大于500kB的分块提示，未扩大范围拆包。日志：`tmp/overview-217/frontend-build.log`。
2. 后端首次构建与上述局部修复后构建均退出0；最终0警告、0错误。使用 `--no-restore`，输出到 `tmp/overview-217/backend-build/`，未覆盖运行中程序。最终日志：`tmp/overview-217/backend-build-repair.log`。
3. 一项离线覆盖状态检查：`tmp/overview-217/overview-coverage-check.cs` 通过反射调用实际编译程序集中的 `OverviewCoverage.Classify` / `SalesState`，10个断言全部通过，退出0。日志：`tmp/overview-217/coverage-check.log`。仅验证状态分类函数，不代表SQL、预期站点集合构造或真实数据聚合已运行验证。

## 未验证与启用边界

- 未使用浏览器；视觉、响应式和真实交互未验收。
- 用户随后明确授权重启。本地后端已切至 `tmp/overview-217/backend-build`（PID26388），Vite前端已重启（PID23588），保留隧道PID2876，已修正过期运行回执。
- HTTP验证：5080健康、5174健康代理、`/overview`页面、2026-10-25单日总览与广告请求均200；销售partial，FBA/国内仓available，广告complete。证据 `tmp/overview-217/restart-verification.json`。这不代表所有日期、指标重算、前端解析/实际交互及查询性能都已验收。
- 未跑全套测试、无重复审查、无桌面包更新；没有数据库/青龙/业务代码变更、远端部署或提交推送。上述单轮只读审查意见尚未作为代码修复实施，本次重启加载的是已构建且完成单项离线检查的版本。

## 代理记录

仅使用用户指定渠道/模型，英文隔离副本 `tmp/overview-217/work`，默认串行；父代理只做契约、调度、验收、机械集成与本地化。

- 需求/后端：`ollama/deepseek-v4.1-flash:1017`，原代理续接修复最终运行 `734783f0-fca3-4099-b413-b48155d199a1`。
- 全部前端设计/实现：`claudezhongz/claude-sonnet-5-5`；先三个概念与选择，再骨架，再接线，最终运行 `bcc63bb5-a81c-444f-860c-c9d7f66dad2e`。
- 主工作流：`1c192515-7d3f-489c-809e-1f0fa475ab78`。
