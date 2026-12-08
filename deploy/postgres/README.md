# PostgreSQL部署与迁移

## Hermes受限直连入口（2026-10-31新增）

原Compose及127.0.0.1:5432不变；PGDATA/hermes-tls提供原生TLS（postgresql.conf追加include），HBA仅放152.53.21.58/32上的hermes_reader访问yfn_data，其余该来源账号/数据库或明文拒绝。`hermes-access.py`＋`hermes-pg-access.service`部署到服务器，来源限定DNAT TCP25432到inspect确认的容器5432，专用DOCKER-USER过滤/INPUT拒绝，无全网监听，无DB重启。

服务已enable/start，计划开机及Docker重启重建（未实测重启）；单独重建PG容器/IP变化或规则被清空需管理员重启该服务并核验。host eth0/10.1.0.7或容器网络改变则中止，不能盲放。服务器证书2027-12-02到期前续签；CA私钥留服务器，客户端仅CA公证书＋verify-full。详情/限制见[Hermes数据库接入](../../docs/hermes-database-access.md)。云安全组/Hermes真实Docker连接仍待用户验证，下方旧“仅本机”指原端口，不覆盖本新增来源受限转发。

## 新迁入目标（2026-10-24）

新机与青龙同机部署，固定PostgreSQL17.11原digest通过用户轩辕域拉取；Compose在`/opt/yfn-data/compose.yaml`，PGDATA在`/opt/yfn-data/postgresql`，端口仅`127.0.0.1:5432`。初始化仅创建postgres库，86从dump恢复yfn_data并恢复源角色密码/权限；初始化secret不是恢复后账号的密码来源，不能据它重新配置客户端。原私有角色凭据继续有效。

迁移步骤/证据见`tmp/83—90`对应txt和`private/new-server/`；87逐项比较168条基线（含160表精确行数）一致。新青龙连接通过同主机Docker网桥→受限SSH转发，不公开DB。原A保留；下方A的1Panel路径为源端历史配置，不作为新机地址。前后端及本机连接未切换，采集双开关和109任务仍禁用。

## 已部署实例

- 环境：1Panel v2.0.15所在Ubuntu主机，使用已有Docker Compose；未直接改1Panel内部数据库。
- 方式：SSH创建独立Compose工程；可在1Panel容器列表管理Docker容器。尚未验证面板UI，也未登记为应用商店安装记录或确认编排列表自动发现，不宣称已在应用商店安装。
- 工程/容器：`yfn-data` / `yfn-postgres`；PostgreSQL 17.11，镜像摘要固定在compose.yaml。
- 远端编排：`/opt/1panel/docker/compose/yfn-data/compose.yaml`；私有初始化密码文件同目录`postgres-password.private`，目录700/文件600。
- 数据持久化：`/opt/yfn-data/postgresql`；容器内`/var/lib/postgresql/data`。
- A数据库只映射127.0.0.1:5432，不开放公网。B青龙持专用密钥主动建SSH隧道：B容器127.0.0.1:15432→A的127.0.0.1:5432；已验证采集账号登录和结构版本。青龙仍在B，没有搬到A，不需要B宿主SSH账号。
- 初始内存上限768MiB、shared_buffers128MB、work_mem4MB、max_connections30；不是压测容量结论。后端上线和数据量增加后按实际占用调整，不自动扩容。

## 数据库与账号

业务库`yfn_data`，版本1来自[建表SQL](../../database/migrations/0001_three_layers.sql)；模型见[三层数据模型](../../database/models/三层数据模型.md)。

| 账号 | 用途 |
| --- | --- |
| yfn_admin | 结构/账号维护，不能给工作台或青龙当日常凭证 |
| yfn_collector | raw/core查询、插入、更新及序列；无DDL、DELETE或版本表写权限 |
| yfn_reader | mart视图只读；当前不开放raw，数据板块受控raw查询权限在实现时单独确定 |

真实密码在本项目`private/postgres.local.json`，不要回显/上传。初始密码文件用于首次初始化，修改该文件不等于修改现有数据库账号密码。

迁移执行`psql -X -v ON_ERROR_STOP=1`；0001不可重复执行，不把失败后的半完成操作靠反复执行解决。本次结构与账号事务均已提交；权限核对符合预期。未采集业务数据、未做恢复演练或压力测试。

## 迁移到新服务器

1. 核对目标PostgreSQL兼容版本、磁盘与1Panel/Docker环境；保持配置/路径明确，不直接复制运行中的PGDATA跨大版本。
2. 在确认的切换窗口暂停新系统青龙写入；使用兼容的`pg_dump -Fc`导出yfn_data。角色及权限单独导出/重建，敏感输出仅私有保存。
3. 将本Compose、数据dump、角色权限及必要私有配置迁到目标；先创建持久化目录和空实例，再`pg_restore`。镜像/端口/挂载按目标环境核定。
4. 更新后端/青龙数据库连接；核对版本、表数、关键范围记录和权限后切换。确认再停旧实例，不自动删除旧持久化数据。
5. 同时迁移青龙新脚本/排程/运行配置和应用持久化文件，不能只迁业务库。

逐步命令与结果在tmp/ssh-inspect/03-*至13-*、tmp/08-*至17-*；具体迁移时再生成txt。A隧道账号yfn_tunnel及/etc/ssh/sshd_config.d/60-yfn-tunnel.conf限制仅本机5432转发，无shell/反向转发。公钥文件/etc/ssh/authorized_keys/yfn_tunnel为root:root 644，私钥仅B的/ql/data/yfn-new-private内；迁移必须同步已核实A主机公钥/地址/公钥授权，绝不关闭严格主机校验。
