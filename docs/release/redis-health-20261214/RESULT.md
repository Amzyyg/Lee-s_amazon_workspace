# Redis 健康检查修复结果（2026-12-14）

用户指示"Redis修复好"。21:38:32 完成，yfn-redis 由 unhealthy 变为 healthy，没有触发回退。

## 原因

- Redis 本身一直正常：12-09 10:23 启动后没有重启，也没有 OOM。
- 11-05 轮换密码后，`/opt/yfn-redis/users.acl` 只存密码摘要（`#…`），不再存明文（`>…`）。
- 健康检查仍按 `>明文` 用 sed 取密码，取到的是空串，AUTH 被拒，于是一直判为 unhealthy。
- 到修复前，健康检查已连续失败 14763 次。

## 顺带查明

- API 私有配置里的 Redis 密码与 ACL 摘要一致，AUTH 正常。
- 但 11-19 起总览接口不再读写 Redis，依据见 `backend/Modules/OverviewQueries.cs:210-216`。
- 12-09 至今的实测：命中和未命中都是 0、库里 0 个键、没有任何程序连着 6379。这个实例目前处于空转。

## 做了什么

| 步骤 | 时间 | 结果 |
|---|---|---|
| [01 只读诊断](01-diagnose.txt) | 21:34:34–21:34:35 | 定位到上面的原因 |
| [02 只读核对凭据](02-check-api-credential.txt) | 21:35:28–21:35:29 | API 凭据有效；Redis 无人使用 |
| [03 修健康检查](03-fix-healthcheck.txt) | 21:38:24–21:38:32 | 见下 |

第 03 步的具体动作和结果：
- 新的健康检查不再需要密码：`redis-cli ping 2>&1 \| grep -qE '^(PONG\|NOAUTH)'`，有任一应答即视为存活。
- 服务器原配置备份为 `/opt/yfn-redis/compose.yaml.bak-20261214`；新配置与本地模板 `deploy/redis/compose.yaml` 一致，sha `382d4781…c8a8`。
- `docker compose up -d --pull never` 只重建了 yfn-redis，用时 0.6 秒，6.7 秒后变为 healthy。

## 核验

- 不带密码访问返回 NOAUTH；用 API 凭据 AUTH 返回 OK，PING 返回 PONG。
- 配置未变：maxmemory 128mb，策略 allkeys-lru，只绑定 127.0.0.1:6379。
- yfn-postgres 和 yfn-qinglong 的启动时间不变；API、网页、Agent 三个服务都是 active。

## 没动的

- `users.acl`、`redis.conf`、密码、API 配置都没改，也没有重启 API。
- Redis 日志里关于 `vm.overcommit_memory` 的提示没有处理：它只影响持久化，这个实例本来就不持久化。

回执在 `tmp/redis-health-20261214/D1-diagnose.stdout.txt`、`D2-check.stdout.txt`、`D3-fix.stdout.txt`。需要回退时看 [09-rollback.txt](09-rollback.txt)。
