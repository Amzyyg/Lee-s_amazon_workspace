# Agent M5 竞品缺数诊断与本地修复

## 范围与证据

2026-11-07（北京时间），用户授权继续修复，并明确允许只读查询当前服务器单个失败运行 `cm_9da0a09d29814484aa7897bd407b9ac9` 的最多4条原始尝试。没有发布或付费重采授权。

范围为暴风机 `prj_4d133d71d84547eabc85e62d3f25aa97` / DE / 2026-11-06；关注 ASIN 为 B0GGX3TBMQ、B0FJF9462P。此前 M5 返回两项 noData。此次本地 config 和终态 runs GET 均200，确认09:10定时运行 failed/HTTP_ERROR/Collection incomplete；终态未触发调度核对或状态回写。数据浏览 raw competitor目录为空，未翻页扫描。

执行前提供 [只读命令](./01-readonly-failed-responses.txt)，通过现有严格 known_hosts SSH连接，在 yfn_data 的 BEGIN READ ONLY事务中按完整范围 LIMIT 4查询，15秒statement timeout、3秒lock timeout，结束ROLLBACK。仅输出脱敏摘要，无密钥/请求认证参数；回执见 [脱敏响应](../../../artifacts/2026-12/agent-m5-competitor-20261107/01-readonly-failed-responses.json)。未读取部署代码，不能据本轮声称已核对远端源码版本。

| 原始响应 | ASIN | 供应商 | HTTP | 实际内容 |
|---|---|---|---|---|
| 16 | B0GGX3TBMQ | sellersprite | 200 | MCP isError=false，但内层 ERROR_SERVER_INTERNAL / 服务器内部错误 / data=null |
| 17 | B0GGX3TBMQ | sorftime-legacy | 406 | Not Acceptable: Client must accept both application/json and text/event-stream |
| 18 | B0FJF9462P | sellersprite | 200 | 同上，业务失败而非可用商品数据 |
| 19 | B0FJF9462P | sorftime-legacy | 406 | 同上，双Accept要求 |

主源raw.error_code=null仅是传输阶段记录，不能解释成业务成功。progress=1也不代表采集成功。没有据此更改原始记录或臆测收费金额。

## 本地修复

- `collectors/market_traffic.py` 的共享 `send()` 原先仅 sellersprite使用 `Accept: application/json, text/event-stream`，Sorftime只发application/json。改为两种已支持的供应商统一发送双Accept。
- 已有`decode_mcp_response`支持JSON及按请求ID匹配SSE，保持原实现；没有增加初始化、切源、重试、User-Agent改动或新依赖。
- `collectors/check_market_traffic_transport.py`补Sorftime竞品Client→共享传输的JSON/SSE、双Accept、原参数/URL、406错误保留与单次调用断言。保留原卖家精灵与账本断言。
- 未修改Agent、前端、.NET、SQL、采集策略或私有配置。共享传输改动会被其Sorftime调用方复用，卖家精灵请求头保持原值。

## 验证

首个`python`命令命中WindowsApps别名，退出9009，未运行检查。使用项目已记录Python3.11.17后，传输检查因本机缺tzdata在原账本用例失败；未删断言或修改生产时区逻辑。找到本机Git自带标准zoneinfo，仅在检查进程设置PYTHONTZPATH，结束恢复原环境，最终两项均exit0：

```powershell
$python = 'C:\Users\Administrator\AppData\Roaming\uv\python\cpython-3.11.17-windows-x86_64-none\python.exe'
$previous = $env:PYTHONTZPATH
try {
  $env:PYTHONTZPATH = 'C:\Program Files\Git\mingw64\share\zoneinfo'
  & $python -B .\collectors\check_market_traffic_transport.py
  if ($LASTEXITCODE -ne 0) { throw 'Transport check failed' }
  & $python -B .\collectors\check_competitor_monitoring.py
  if ($LASTEXITCODE -ne 0) { throw 'Competitor check failed' }
} finally { $env:PYTHONTZPATH = $previous }
```

传输专项1段PASS、竞品专项3段PASS，均为模拟网络/数据库；没有真实供应商请求、浏览器、子代理、Git、批量哈希、无关测试或依赖安装。

## 未完成与下一步

本地请求头缺陷已修复，不等于线上恢复。未上传/部署服务器、未改青龙、未重启或重采，11-06历史快照仍缺失；主源上游错误是否恢复未知。用户明确授权发布后，需先核对远端共享文件及其他调用方兼容再按单步TXT发布；本次不预先生成部署方案或执行命令。真实调用/可能计费的验证需另行明确范围，不把今天的新采集写成11-06历史事实。M5有数快照、实际会话附加、模型研究质量及M3/M4案例仍未验收。
