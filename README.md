# YFN 数据工作台 · 新项目

唯一主目录为 `D:/AI项目/YFN数据工作台/YFN数据工作台-新项目`，本地主线为 `main`。开发使用[每需求独立工作副本](./docs/多主会话并行.md)。旧 5173 工作台不动，不依赖旧项目实现。

亚马逊经营数据工作台。技术方向：.NET 10 后端、Vue 3 前端、PostgreSQL 三层（raw → core → mart）、Python 青龙采集、Node 经营 Agent。

当前进度不写在本文件里，以[当前状态](./docs/PROJECT_STATUS.md)为准；未结工作看[交接](./docs/HANDOFF.md)。

## 规则入口
- [项目要求](./项目要求.md)：授权、安全、范围、文档与文件归类、交付标准
- [AGENTS.md](./AGENTS.md) · V6 标准版协作入口，按需查[主模型协作手册](./docs/主模型协作手册.md)和[协作链路图](./docs/协作链路图.md)
- [模型映射](./tools/agent/v6/models.conf) · [子会话规则](./tools/agent/v6/subagent-rules.md) · [直接开 Kettu 子会话](./docs/智能体调用说明.md)。不用角色预设或代理 CLI。外层原工具只供在途 V5 任务收尾。
- [开工提示词](./docs/开工提示词.md)：开工时说一句即可，不用粘贴规则
- [标准](./标准/)：任务委派与验收、后端质量验收、前端完整重做、文档维护（与 AGENTS.md 冲突时以 AGENTS.md 为准）

## 文档入口
- [项目框架骨架地图](./docs/项目框架骨架地图.md) / [板块模块地图](./docs/板块模块地图.md)
- [源码约定](./docs/CONVENTIONS.md) / [开发与对接](./docs/DEVELOPMENT.md)
- [三层数据模型](./database/models/三层数据模型.md) / [数据库部署](./deploy/postgres/README.md) / [采集首版](./collectors/README.md)

## 目录说明
新文件按下表归档，命名统一为 `<主题>-<YYYYMMDD>`。详细规则见[项目要求](./项目要求.md)第 2 节。

| 目录 | 放什么 |
|---|---|
| 项目根 | 只放 `AGENTS.md`、`README.md`、`项目要求.md`、`.gitignore` |
| `backend/`、`backend.tests/` | .NET 后端与测试 |
| `frontend/` | Vue 3 前端 |
| `agent/` | 经营 Agent（Node） |
| `collectors/` | 青龙 Python 采集与检查脚本 |
| `database/` | 迁移、数据模型、回填、权限脚本 |
| `deploy/` | 部署脚本与无秘密配置模板 |
| `tools/` | 独立小工具（飞书 MCP、Mermaid 画板、Hozelock 采购单 `tools/hozelock-po/`、智能体型号表 `tools/agent/v6/` 等） |
| `docs/` | 文档：入口四件套、模块文档（`<模块>.md` / `<模块>-contract.md` / `<模块>-frontend.md`）、专题子目录（`release/`、`diagnostics/`、`agent/` 等） |
| `标准/` | 长期开发标准 |
| `讨论组/` | 方案讨论、多方讨论材料 |
| `参考/` | 我提供的非敏感参考资料，按主题分子目录，清单见 `参考/索引.md` |
| `softime/` | Sorftime 官方接口摘录（历史位置，新资料放 `参考/`） |
| `private/` | 秘密、连接配置、敏感参考（`private/references/`）、封存包 |
| `exports/` | 给人看的导出成品（数据库导出、报表、图片） |
| `tmp/` | 需留存的中间产物、构建输出、子代理报告、备份；智能体调用记录固定在 `tmp/agent-runs/`；拿不准的先放 `tmp/待归类-<日期>/` |
| `scratch/` | 一次性草稿，可随时清理 |
| `logs/` | 运行日志 |
| `.pi/`、`.workflow/` | 工具自身的配置与计划，不手动放文件 |
| `旧项目要求/` | 旧版规则文件，临时存放 |

## 私有连接
private/ssh.local.json（SSH）与 private/qinglong.local.json（青龙）；接口参考包见[参考资料说明](./private/references/README.md)。全部仅本地使用，不回显、不提交或上传。
