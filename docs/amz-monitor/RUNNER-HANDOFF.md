# 给另一台 Windows 采集电脑 AI 的交接

## 已实际完成

当前工作台同一 PostgreSQL 实例上，独立数据库 `amz_monitor` 已建立；实际版本 **PostgreSQL 17.11**，UTF8，UTC。20 张 public 表已建立，原字段名称/类型及 JSON 文本保留。无需再执行建库、建表或申请 DDL。

云数据库仅绑定服务器 `127.0.0.1:5432`。必须使用专用 SSH 隧道，不开放公网5432，不使用服务器管理员账号。

**当前配置与展示状态以[开关启用记录](./DISPLAY-BACKEND.md)为准。** 用户已授权开启云端全局，原7目标及各自启停保持，本地展示/配置开关已接通；采集电脑须读取云端新鲜配置再按既有规则执行。本机未代验采集电脑实际运行或新结果同步，不回填历史、不重放初始化。以下适配待办、空库及global=false描述均属早期交付阶段，不能覆盖最新授权和状态；连接/角色边界保持。

## 连接参数（无密码）

```ini
DB_ENGINE=postgres
DB_SERVER_VERSION=17.11
DB_HOST=127.0.0.1
DB_PORT=15432
DB_NAME=amz_monitor
DB_USER=amz_runner
DB_SSLMODE=require
SSH_HOST=42.194.143.38
SSH_PORT=22
SSH_USER=amz_tunnel
```

在包含随包 `known_hosts` 的目录中，Windows PowerShell：

```powershell
ssh.exe -N -T -p 22 -i 'D:\Amazon_Tools\.local\ssh\amz_tunnel_ed25519' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=./known_hosts -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -L 127.0.0.1:15432:127.0.0.1:5432 amz_tunnel@42.194.143.38
```

**最新认证策略：仅公钥认证，SSH密码方式已关闭。** 已安装采集电脑提供的ED25519公钥，指纹`SHA256:nAz6NKWT0TCiFB2FA0XO1gsT/6xyFCWPhhkAi4mQis0`。私钥仅留采集电脑，不传给我们；不能打开终端/执行命令/SFTP，只允许转发到数据库端口。旧密码隧道测试仅为历史证据，不再运行。

`runner-connection.json`中的数据库密码仍有效，需由程序安全加载到Windows凭据管理器/DPAPI；SSH密钥不能替代PostgreSQL密码。该文件原SSH密码已不再用于认证，不应继续配置密码登录。不要回显数据库密码，不要复制包含其他角色密码的根credentials.json。新公钥登录的实际连接需由采集端验收，本机没有其私钥。

`sslmode=require` 与严格固定主机密钥的SSH隧道组合使用；当前未交付可用于 `verify-full` 的数据库CA/域名证书，不能宣称已做数据库证书身份校验。

## 权限与职责

- `amz_runner`：SELECT所有20表；INSERT/UPDATE除 `settings`、`monitor_targets` 外的18表。没有DELETE/TRUNCATE/DDL，不能连接现有工作台业务库。
- `settings`、`monitor_targets`：云端是权威；仅我们维护，runner只读。revision更新、deleted_at软删除保持。
- `meta`：由采集端写调度指针/冷却/schema版本，不当作业务配置覆盖。
- 展示账号 `amz_web` 仅只读；配置维护账号 `amz_config` 仅写上述2配置表。不给采集端这两个账号。
- 没有自动重试验证码/绕过验证码授权；paused需人工处理。

## 表与同步契约

20表与原cloud包同名。参考 `schema-reference.sql` 只用于了解结构，**不要执行其中DDL/GRANT**。

新增原导出DDL漏失的主键：`settings(key)`、`meta(key)`、`published(shop_id)`、`environment_observations(site)`、`worker_health_details(worker_id)`；其余主键沿用原包，20表都有主键。

保留 sqlite-indexes.txt 的全部20个索引，包括：
- daily：`(target_key,run_date,slot)` 和 `(shop_id,run_date,slot)` 的partial UNIQUE，条件run_scope='daily'；
- manual：`(batch_id,target_key)`，条件run_scope='manual'且batch_id非空；
- 未软删目标按类型的站点+seller_id/asin/keyword唯一。

使用参数化SQL、明确列清单和主键 `INSERT ... ON CONFLICT (...) DO UPDATE ...` 幂等同步。不按普通id统一处理复合主键，不使用REPLACE/全表删除，不通过修改主键绕过任务去重。

`products.data`、`search_results.data`等保持TEXT中的JSON字符串，不双重JSON编码。布尔样字段如is_listing、enabled沿用BIGINT的0/1，未改成PostgreSQL boolean。

建议同一run先同步runs及页面/商品/命令证据，数据完整后再更新published；不可先发布指针再补明细。部分采集不能标为完整；变体只保留明确观测证据。数据库读取采用有界分页，执行器账号连接上限8。

## 日期与状态

所有时间戳保持UTC ISO-8601字符串。run_date不是统一UTC日期：按原运行说明调度表，店铺为站点当地日，单ASIN/关键词为中国日；原说明后文有矛盾，请采集端依据实际代码确认后反馈，不重新解释历史日期。slot原样保留店铺0001/1200、关键词00…23。

running是运行态；completed/paused/failed是终态，不能只接受三个终态。缺失不补0；关键词自然/广告分开。

## 尚需采集端完成

1. 先验证隧道、TLS、amz_runner只读SELECT和结果表回滚写入，反馈脱敏回执。
2. 实现PostgreSQL适配与断网本地队列/幂等补传，不迁移浏览器运行环境到云端。
3. 提交当前settings与未软删monitor_targets的**脱敏配置候选**，由我们审核初始化；不要请求配置写权限，不用空/读取失败的配置启动采集。
4. 历史回填如需执行，先确认范围与快照批次；当前空库不等于历史数据丢失，也不应冒充已同步。
5. 明确配置读取失败/过期时是否停止新任务、在途任务如何处理，反馈实际实现，不能拿缓存配置静默启动新任务。
6. 一次受控同步后反馈任务id、target_key、日期/slot、各表行数、发布状态、最后同步时间；不要贴密码或完整环境配置。

## 我们已执行的验收边界

三个角色实际密码+TLS登录通过；原业务库连接拒绝、DDL拒绝、跨职责写入拒绝；runner结果写入及config配置写入均回滚。当前电脑经专用SSH账号成功建立转发并完成TLS1.3握手，远程命令被拒，临时隧道关闭。另一台采集电脑尚未连接，因此不能宣称端到端采集同步已验收。
