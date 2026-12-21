# 主模型（coordinator）提速方案 · 基线

## 需求理解
首开、切页、每页首次查询都慢。前两项主要是前端包和传输问题，第三项是后端查询本身。

## 方案要点
### 前端加载
1. vite `build.rollupOptions.output.manualChunks`：vue/router/pinia、element-plus、echarts 分开；首屏预载从 1.33 MB 降到 < 500 KB。测：dist/index.html modulepreload 合计。
2. i18n 按模块拆：壳层通用词条进首屏，各页词条随路由懒加载；`ElMessageBox` 改按需 import。
3. 路由预取：鼠标悬停导航项时预取该页 chunk（只预取代码，不预取数据）。
### 传输与服务器
4. .NET `AddResponseCompression`（Brotli + Gzip，含 application/json）。测：同一接口 Content-Length 前后对比。
5. nginx（需授权）：`/assets/` `expires 1y` + `immutable`；`gzip_static on` 配合构建期预压缩；index.html 保持 no-cache。
### API 与数据库
6. 慢接口逐个取真实执行计划（只读脚本），按计划决定索引或读模型（DDL 需单独批准）。

## 明确不做
旧结果先显示；改业务口径；本轮直接执行 DDL。
