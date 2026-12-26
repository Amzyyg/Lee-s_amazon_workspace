# YFN Agent 服务

`server.mjs` 是服务入口，监听配置指定的本地回环端口，API 前缀为 `/api/agent/v2`。控制台提供类目调研、指定产品调研和 VOC 分析入口，以及模型渠道、运行设置和 MCP 管理。

| 路径 | 职责 |
| --- | --- |
| `server.mjs`、`runtime.mjs` | HTTP 路由、登录验证、来源检查和共享运行容量 |
| `pi.mjs`、`model-catalog.mjs` | 模型调用、连接探测和模型发现 |
| `settings.mjs`、`channel-store.mjs`、`channel-routes.mjs` | 运行设置和渠道管理 |
| `mcp.mjs` | MCP 状态、设置和探测 |
| `research/`、`voc/` | 类目调研、指定产品调研和 VOC 分析 |
| `catalog.mjs`、`queries.mjs` | 只读数据目录、参数和字段投影，含原 11 项查询 |
| `packages/` | [功能包](../docs/Agent功能包-contract.md)校验、按版本试跑和运行、权限变化、报告与历史 |

## 本地运行与验证

使用 Node 24。在 `agent/` 中安装锁定的依赖，用现有服务配置启动入口。模型凭据由服务配置提供，文件按项目私有配置规则保存。

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
node server.mjs '配置文件路径'
```

在 `agent/` 中运行 `npm test`，覆盖根目录、调研和 VOC 测试。Windows PowerShell 可使用 `npm.cmd test`。
