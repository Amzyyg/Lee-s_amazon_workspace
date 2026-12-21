# Redis 读缓存实例部署（新服务器）

2026-12-15 09:33 北京时间，生产 API `redis-fresh-20261215-r1` 已恢复两个总览接口的结果缓存。PostgreSQL 仍是唯一事实来源。[发布核验与回退](../../docs/release/redis-fresh-20261215/RESULT.md)

## 当前准入与回退

- 期间总览 `GET /api/operations/overview` 仅缓存有事实记录的 available、partial。库存总览 `POST /api/overview/query` 要求有销售事实且总体可用或部分可用。缺失提示、覆盖和币种原样保留。月度目标、实时状态、认证、写操作不接入。
- 每次鉴权和参数检查后，在本次可重复读事务内先取完整 `pg_current_snapshot()`。仅主库、接口和调用身份、完整筛选、上海业务日、API 进程与快照均相同才可复用。命中提交读事务后返回，未命中走同一事务直查，成功提交后才尝试写入。无关写入也可能导致未命中。
- 键前缀为 `yfn:cache:v2:overview:`，结果绑定键并校验 HMAC，正文最多 1 MiB。60 秒仅限制存留时长。Redis 读写分别限等 50 ms，断连、超时或无效值走源库。数据库失败沿用原报错，不用历史结果兜底。
- 查看响应头 `X-Yfn-Overview-Cache`。hit 表示复用，stored 表示直查并存入，bypass 表示跳过缓存。响应仍为 no-store。关闭可设置 `Cache:Redis:Enabled=false` 后重启 API，或按本次发布的回退脚本恢复原 API，无需清空 Redis。

## 实际部署

| 项 | 值 |
| --- | --- |
| 目录 | `/opt/yfn-redis`（root:750，独立 Compose 工程 `yfn-redis`，不影响 `/opt/yfn-data`、`/opt/yfn-qinglong`） |
| 镜像 | `39dxfztkct6mte.xuanyuan.run/library/redis@sha256:d9436322172a5b482c187bf1f363d3c4fea086fcca6b9c8a94de8f0f39ed3193`（经本机既有镜像中转解析并固定 digest；固定只保证不可变，未与上游独立比对） |
| 容器 | `yfn-redis`，`restart: unless-stopped` |
| 端口 | 仅 `127.0.0.1:6379`；不对公网发布，不改防火墙/安全组 |
| 认证 | 不使用 `--requirepass`/环境变量；`users.acl` 定义带密码的 default 用户，文件 `/opt/yfn-redis/users.acl`（服务器本地 `openssl rand -hex 24` 生成，600） |
| 属主 | `users.acl` 与 `data/` 的属主取自镜像内 `redis` 用户（安装脚本用一次性 `--rm --network none` 身份探测读取真实 UID/GID，不假定 999） |
| 内存 | `maxmemory 128mb` + `maxmemory-policy allkeys-lru`，容器 `mem_limit 256m` |
| 健康检查 | 2026-12-14 起：不带密码 `redis-cli ping`，应答 `PONG` 或 `NOAUTH` 即存活。原检查从 `users.acl` 取明文密码，11-05 轮换后文件只存摘要，自此一直 unhealthy（Redis 本身正常），见 `docs/release/redis-health-20261214/RESULT.md` |
| 持久化 | 关闭（`save ""`、`appendonly no`）：缓存重启后为空，不复活过期答案 |
| 挂载 | `redis.conf`（ro）、`users.acl`（ro）、`data/` |
| 日志 | json-file，10m × 3 |

`compose.yaml`、`redis.conf` 为本项目模板；服务器实际运行文件位于 `/opt/yfn-redis/`，由 `tmp/mcp-redis-218/218-redis-install.sh` 以 `sudo -n` 整体提权写入，两者内容一致。

安装脚本的验证是断言式的：容器 health 必须为 `healthy`、认证 PING 必须 `PONG`、未认证 PING 必须 `NOAUTH`、6379 只能出现在 `127.0.0.1`、`maxmemory` 与淘汰策略必须符合上表；任一不符即报 `FAIL` 并保留现场，不自动 down 或改动其他服务。

## 应用侧配置

默认关闭。启用时在 `private/backend.local.json` 增加（连接串只在私有配置中，不进仓库、不进报告）：

```json
"Cache": { "Redis": { "Enabled": true, "Connection": "<host>:<port>,password=...,abortConnect=false" } }
```

本机预览经独立 SSH 隧道访问：本机 `127.0.0.1:15434` → 服务器 `127.0.0.1:6379`。启用或重启 API 属于单独授权的操作，本文件不代表已启用。

## 历史说明（10 月的旧缓存）

准入：只有完成且数据库读取成功的 HTTP 200 响应才进入缓存，条件是 `completeness` 为 `complete` 或 `partial`，且 sales、FBA、国内仓三个块的状态为 `available`、`empty` 或 `partial`。`unavailable` 块、非法请求、异常与失败一律不缓存；响应内容（partial 标记、warnings、币种/空值语义、时间戳）原样保存，不重标、不改分类。键与参数一一对应（含站点原始顺序），绝对 60 秒 TTL，命中不续期，缓存陈旧不超过 60 秒。

已验证（临时 API 5093 + 隧道 15434，一次运行 19/19 断言通过，证据 `tmp/mcp-redis-218/check-admission-result.json`、`api-admission.*.log`、`220-build.log`）：真实 `partial` 响应写入且值与响应体逐字节一致（68871 字节）；同参数命中返回同一 payload 且 PTTL 59939→58352 递减（不续期）；不同参数各自成键、互不影响；非法请求 400 不留下键；真实 61.4 秒后条目不存在，随后同参数重新写入。Redis 不可用回退沿用 2026-10-26 证据（代码路径未改，本次未重跑）。

> 2026-11-19 至 12-15 本次上线前，总览暂停读写 Redis。12-14 实测零键、零命中。以下仅为 10 月本机的旧记录。

运行状态（2026-10-27 起启用）：本机 5080 已运行 `tmp/mcp-redis-218/build`（PID 23364，启动 2026-10-27T09:58:20，健康200），私有配置 `Cache:Redis` 指向本机 `127.0.0.1:15434` 隧道（`Enabled=true`，ACL 已收紧，其它键保留）。实测同一已完成单日+站点请求两次：两次均200、payload 逐字节一致(68871字节)、partial 元数据保留、`GET`=响应体、PTTL 59952→58323 递减不续期。隧道是分离式进程（PID 19572，ssh，精确 `-L 127.0.0.1:15434:127.0.0.1:6379`，状态文件 `private/redis-tunnel.json` 600），**不是** Windows 服务：机器或进程重启后需 `node tmp/mcp-redis-218/218-redis-tunnel.cjs start`；隧道不在时缓存自动回退数据库。回滚：`node tmp/mcp-redis-218/222-activation.cjs rollback`（收据 `tmp/mcp-redis-218/222-activation-receipt.json`，第1次尝试证据 `*-attempt1.json`，配置备份 `private/backend.local.json.bak-*`）。手工刷新在到期前可能返回同一 payload，即比数据库多≤60秒陈旧；业务数据自身时效不变。

## 运维

- 状态：`cd /opt/yfn-redis && sudo docker compose ps`；版本/参数：`sudo docker exec yfn-redis sh -c 'REDISCLI_AUTH=$(sed -n "s/^user default on >\([^ ]*\) .*/\1/p" /usr/local/etc/redis/users.acl) redis-cli --no-auth-warning info server'`（密码从 ACL 读取，不写进命令历史）。
- 清空缓存：同上方式执行 `flushdb`，不影响数据库。
- 停止/移除：`cd /opt/yfn-redis && sudo docker compose down`。缓存无数据需要迁移；迁移服务器时重建容器即可，`users.acl` 随私有配置单独转移。
