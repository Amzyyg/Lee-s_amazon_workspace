# 云端独立数据库只读账号

## 当前实际权限

目标为当前项目服务器 `42.194.143.38`，容器 `yfn-postgres`，PostgreSQL 17.11。账号 **`yfn_data_viewer`** 保留原密码，现可分别连接以下两库：

| 数据库 | 查询schema | 当前可读对象 | 用途 |
|---|---|---|---|
| `yfn_data` | `mart` | 45 个表/视图 | 工作台销售、广告、库存、关键词等业务查询 |
| `amz_monitor` | `public` | 20 张表 | 云端店铺、商品ASIN、关键词监控，以及配置的只读查看 |

- 仅 CONNECT、schema USAGE、SELECT。主库 `raw/core/ops` 未开放，`ops` 中的凭据表不可读。
- 监控 `settings`、`monitor_targets` 仅可读，不能修改；采集结果表不可写。无角色成员关系、超级用户、建库、建角色、复制或绕过RLS权限。
- 并发连接上限5（两库共享同一账号限额），默认事务只读，单条查询和空闲事务超时60秒。
- 主库查询路径仍为 `mart,pg_catalog`；仅在监控库设置 `public,pg_catalog`。连接时使用相同账号密码，分别选择数据库名即可。
- `yfn_admin` 后续在 `yfn_data.mart`、`amz_owner` 后续在 `amz_monitor.public` 创建的表，分别为该账号设置默认 SELECT。不为其他创建角色自动扩权。
- 本次只补充监控库授权和该库查询路径；未创建新账号、修改密码、业务数据、采集/配置、HBA或服务运行状态，未开放公网端口。

## 验收证据

初次创建回执：`tmp/database-readonly-account/01-preflight.json`、`02-create.json`、`03-verify.json`。

本次补充授权回执：`04-monitor-preflight.json`、`05-monitor-grant.json`、`06-monitor-verify.json`，均在同一目录且不含密码。

- 原密码通过两库服务器本机 TCP+TLS 认证；错误密码明确认证失败。
- 监控目标、商品、关键词结果有界读取成功；20/20 监控表具有 SELECT，工作台45/45查询对象仍可读，主库私有数据层读取权限仍为0。
- 在 `BEGIN READ WRITE` 中执行12项拒绝测试：`products/settings/monitor_targets` 零行 UPDATE/DELETE，以及建表、临时表、schema和切换owner/runner/config角色，全部权限拒绝，事务回滚。
- 两库非系统关系的 INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN 权限均为0。监控库序列 USAGE/UPDATE、schema CREATE均为0，数据库CREATE/TEMP均false，没有业务函数可越权执行。
- 原角色全局属性、其他角色ACL摘要、HBA规则、数据库容器启动时间和端口映射均与预检一致；监控未来表默认SELECT已核对。
- 本次仅验证服务器本机TCP/TLS；此前已确认本机15433由SSH进程转发到当前服务器数据库，但本次未另行验证本机客户端经隧道完整登录或其他电脑连接。

## 私有交付与连接边界

账号密码保存在 `private/database-readonly-account/connection.json` 与 `private/database-readonly-account/账号密码与连接信息.txt`。两文件已更新两库范围；TXT中的连接串改为引用密码栏的模板，避免重复存放密码。

- 本电脑已有隧道时：主机 `127.0.0.1`，端口 `15433`，账号 `yfn_data_viewer`，分别选择 `yfn_data` 或 `amz_monitor`。
- 数据库SSL推荐 `require`，两库已验证TLS；不声称verify-full证书身份校验。
- 其他电脑需使用自己获授权的SSH身份连接 `42.194.143.38:22`，转发到服务器 `127.0.0.1:5432`。数据库仍不能公网直连，数据库账号不能SSH登录，不交付管理员SSH密码。

账号补充授权及服务器端验收完成，无权限侧阻塞；跨电脑连接仍依赖授权SSH通道。

## 本次安全说明

本地文档搜索条件过宽，工具输出误带出了私有TXT中包含原密码的连接串；随后编辑工具的差异上下文也显示了邻近秘密行。已向用户说明，未在普通文档、分步命令或脱敏回执中写入密码。遵照保留原密码要求，本次未擅自轮换；如需轮换须另行授权。会话工具输出已有凭据暴露，不能声称本轮未泄露凭据。
