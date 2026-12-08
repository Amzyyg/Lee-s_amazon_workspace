# 前端基础工程

Vue 3 + TypeScript + Vite，Vue Router提供/data、/ads、/sales、/shops、/listings五入口；Pinia已注册，Element Plus用于开发状态提示，ECharts已声明依赖但未虚造图表。

店铺与Listing已提供Element Plus真实数据表格、搜索、分页与只读刷新；仅显示成功发布数据，不触发青龙采集。其他三个模块保留未实现提示。状态暂显示源值，未采集字段不编造；正式视觉/复杂交互后续另行完善。

新本地地址127.0.0.1:5174（旧5173保留）；/api代理到5080并在Node端附加私有预览密钥。跨站API请求被拒绝，密钥不进入浏览器构建。首次先由deploy/local/start.cjs prepare准备私有配置；整体启动/停止见docs/DEVELOPMENT.md。npm run build核对类型和打包，npm run preview不含数据代理。
