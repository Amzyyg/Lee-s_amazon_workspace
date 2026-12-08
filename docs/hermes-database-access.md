# Hermes 专用数据库只读账号

## 当前真实状态（连接16:42通过；真实查询样本验收2026-10-31 17:27 +08）

- 数据库：PostgreSQL 17.11 / `yfn_data`。
- 账号：`hermes_reader`，已创建并通过真实TCP SCRAM登录。
- 授权：`mart` 下明确列出的30个对象，仅SELECT；无角色成员关系，不是管理员。
- 禁止：业务INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN、建库/建角色/建schema/临时表、raw/core/ops访问、序列权限、自定义函数、管理角色切换。
- **服务器侧入口已配置**：只对来源`152.53.21.58/32`提供TCP`25432` DNAT到PostgreSQL；原Docker本机`127.0.0.1:5432`保留，容器未重启。
- PostgreSQL原生TLS已开启，最低TLS1.2，实际本机verify-full登录协商TLS1.3。HBA只允许该来源的hermes_reader访问yfn_data，其他账号/数据库或明文连接匹配reject。
- **Hermes端到端实测已通过（2026-10-31 16:42 +08）**：用户纠正放行目标后，Hermes152.53.21.58到ERP42.194.143.38:25432通过已部署connection()真实登录；verify-full＋CA、TLS1.3、hermes_reader/yfn_data、只读事务on、30SELECT对象/0业务写权限、shops存在记录全部PASS。首次成功连接仅因来源IP带/32导致脚本误判，改用host(inet_client_addr())保留精确断言后复核通过。此前超时/入口计数0是恢复前快照，不再是当前状态。

连接与最小读取通过不等于全部MCP业务查询/数据完整性或模型报告验收，更不等于日报启用；本轮没有重启、修改服务器配置或调用模型。

## 私有连接资料

真实服务器地址、用户名和新密码仅在本项目 `private/hermes-reader/connection.private.json`。目录已关闭继承，仅当前操作员、SYSTEM、Administrators访问。密码32随机字节生成；不复制到文档包、飞书对话、源代码或日志。由老板通过合适的秘密配置方式交付Docker运行环境。

- `remoteEndpoint.host/port`：实际数据库服务器IP和**25432**，用于Hermes直连；`serverLocalPort=5432`仍仅用于服务器本机。
- 私有连接文件与已交付ZIP中的`remoteAccessEnabled/tlsConfigured/hermesEndToEndVerified/cloudSecurityGroupVerified`是制作时状态快照，本轮未重写秘密文件或重打包。**当前端到端已通过**，以本文、团队manifest及08结果为准；云控制台完整规则仍未独立审计。
- 同目录`hermes-db-ca.crt`是CA公证书，需只读挂载进客户端容器；`connection.env.example`包含不带密码的连接参数示例。密码保持此前验证后的最终值，本轮未轮换。
- 必须`sslmode=verify-full`并指向CA文件，host使用证书SAN中的服务器IP；不能关闭验证或编造证书路径。服务器证书到期`2027-12-02 04:29:41 UTC`，需提前维护。

Hermes Docker的127.0.0.1属于它自己的容器，不是ERP服务器。只配置这一个只读账号，不复制数据库管理员/采集/运营应用账号，也不交付本项目SSH密码或私钥。

Hermes配置进展：七岗独立config与受限MCP已部署，数据库只读凭据/CA仅写入容器专用private目录（700/600），原助手保持。原生加载/工具隔离通过，模型未调用。详见[七岗实际配置](hermes-amazon-readonly-team/08-七岗实际配置结果.md)。

## 精确读取清单（不含未来新增对象自动授权）

| 类别 | mart对象 |
|---|---|
| 基础与身份 | shops、listings、listings_enriched、exchange_rates、product_categories、sales_category_descendants |
| 销售与广告 | reporting_sales_daily、reporting_ad_daily、reporting_ad_details、reporting_coverage |
| FBA库存 | fba_inventory_current、fba_daily_ledger、fba_movement_event、fba_publications |
| 国内库存 | domestic_inventory_current、domestic_inventory_publications |
| 货件物流 | fba_transit、fba_transit_publication |
| 产品体验 | product_reviews、product_return_orders、product_voice_of_customer、product_review_publications |
| 市场监控 | market_traffic_week、market_traffic_publication、keyword_rank_daily、competitor_snapshot_daily、top100_snapshot、top100_product |
| 促销 | promotion_calendar_event、promotion_calendar_source |

共30项。以 [授权SQL](../database/access/hermes_reader.sql) 为精确白名单。允许读取对象内现有各站点/账户记录；**本轮未做五站点行级隔离**，UK/FR/IT/ES/DE是分析重点，不是数据库强制行过滤。若以后需要按账号进一步收窄，另行设计专用视图，不谎报已隔离。

没有授予dataset_catalog、dataset_preview/dataset_fields；不能通过数据库浏览函数间接读raw。没有开放原始财务/流量/库龄等接口表；相关能力仍以已有mart字段为限，不能把“全库有原始数据”当账号可读。

## 查询使用约定

- 使用明确字段、范围参数、业务日期窗口与LIMIT/分页，避免SELECT *和无界全库扫描；分页不能把有界样本冒充完整汇总。
- 按账户/店铺/站点/产品精确关联，不混合销售多维度、广告多报表或父子销量；原币分列，ERP净利润不重复扣费。
- 查询定义在Hermes侧应限制为单条只读SELECT及指定对象，不把通用管理员SQL/终端/浏览器能力暴露给模型。
- 默认只读事务、语句20秒、锁等待2秒、事务空闲15秒、会话空闲120秒、work_mem4MB、并行0；连接上限3。七岗共用一个账号应排队/限并发，不能每岗开3连接。
- 超时与默认只读属于保护性默认参数，其中部分可被普通会话改写；**业务禁写依靠数据库ACL，不依赖这些可改默认值。**
- 不承诺账号不能执行任何PostgreSQL内置函数或改变自身会话状态；普通数据库连接不是完整沙箱。不给服务器文件/程序执行等特权，也不能以“SELECT开头”当安全证明；Hermes侧仍应限制查询形状和资源。
- 只返回必要经营字段，评论/退货正文中的个人信息不外传；能读数据不代表可将整表交给未授权第三方模型。

## 用户侧可验证的只读SQL（按实际远程参数与CA连接后）

```sql
SELECT current_user, current_database(),
       current_setting('default_transaction_read_only') AS default_read_only,
       current_setting('statement_timeout') AS statement_timeout;

SELECT table_name
FROM information_schema.tables
WHERE table_schema='mart'
ORDER BY table_name;

SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema='mart' AND table_name='reporting_sales_daily'
ORDER BY ordinal_position;

SELECT country_code, count(*) AS shop_records
FROM mart.shops
GROUP BY country_code
ORDER BY country_code;
```

这些只用于核实连通与目录，不能证明所有数据完整或报表正确。不要在生产执行写入探针。

## 已执行的验证

- 真实新账号密码TCP登录，默认只读on、20s/2s设置返回正确。
- 30/30授权对象可读且至少存在一行（不返回业务正文），不代表全字段完整。
- 11项拒绝检查通过：INSERT/UPDATE/DELETE仅EXPLAIN、raw/core/ops读、dataset_preview函数、SET ROLE管理员、postgres/template1连接、错误密码。
- EXPLAIN测试先关闭默认只读并开启读写事务，仍返回42501，证明对象ACL拒绝；未执行DML。
- 目录检查确认业务写权限/CREATE/TEMP/序列/自定义函数/特权角色继承均0或false。
- HBA原文除前置专用6条规则外逐字保留，权限保留；备份 `/opt/yfn-data/private/hermes-reader/pg_hba.before-20261031T040759Z.conf`。仅reload，无重启；Docker端口未改。
- 凭据收尾：首版03/04的载荷曾随sh -c程序短暂进入远端进程参数；已改为秘密JSON与无秘密脚本分离stdin。第五步仅轮换本次新账号密码，新密码真实登录通过、旧密码已拒绝、角色/对象权限摘要不变。当前私有交付文件不再使用初始值。

命令：[01预检](release/hermes-reader/01-preflight.txt)、[02认证隔离](release/hermes-reader/02-auth-guard.txt)、[03建号授权](release/hermes-reader/03-create-reader.txt)、[04真实验证](release/hermes-reader/04-verify-reader.txt)、[05凭据收尾](release/hermes-reader/05-finalize-credential.txt)。脱敏回执在本会话scratch/hermes-db。首次本地运行器重复声明、检查正则漏数字均在远程建号前拦住并修正；03实际创建一次成功，04一次通过，05仅更换新账号密码并核验。03/04命令文件现为分离stdin修正版，不再嵌入秘密载荷。

## 网络入口与后续验证

已部署`/opt/yfn-data/hermes-access.py`及`hermes-pg-access.service`（enabled/active），来源限定为152.53.21.58/32，入口eth0/10.1.0.7:25432，经DNAT到实际PG容器5432。DOCKER-USER过滤同时限制入口、PG目标、原目标地址/端口，避免影响其他容器访问无关25432；INPUT拒绝未被转发的25432，无IPv6入口。转发端口不一定出现在ss监听列表。

TLS配置在PGDATA/hermes-tls，postgresql.conf只追加include；CA私钥仅在服务器`/opt/yfn-data/private/hermes-reader/tls/`，不得交客户端。原HBA尾部逐字保留。07首次启用时HBA校验报错并恢复原文件，07a确认回滚，07b复用证书先TLS后hostssl成功；既有max_connections未应用记录未修改。08网络启用后09通过，09a将过滤范围收窄，09再次通过。命令见docs/release/hermes-reader/06、06b、07、07a、07b、08、09、09a对应TXT。

服务器内实测：verify-full＋正确CA/服务器IP身份登录为TLS1.3、错误证书身份拒绝、非授权网桥来源拒绝、未授权本机25432无法接入；精确HBA和防火墙规则、30SELECT/无业务写权限、原容器启动时间不变等12项检查通过。未假冒Hermes IP，也未把本机登录当公网实测。

**30对象有界MCP业务查询样本及五站代表样本已通过**；余额跨日与107快照覆盖问题已修复，七岗查询技能1.1.1/77离线检查通过。全历史/全店铺/全指标完整性未证明。下一阶段需另行授权模型API试跑，协作/飞书/定时未启用。详见[真实查询验收](hermes-amazon-readonly-team/09-真实查询验收.md)。

持久化：systemd已配置开机启用和随Docker重启重建规则，失败时不扩大来源并重试；**未做服务器/Docker重启实测**。数据库容器单独重建导致IP变化，或防火墙规则被外部管理器清空后，需要管理员重新启动该网络规则服务并核验；不要让分析角色自行维护。停用入口可由管理员停止/禁用本专用服务，原本机5432仍保留；本轮未执行停用演练。

剩余未验证：云控制台完整规则/绑定审计、全历史/全店铺/全指标完整性、重启恢复、模型报告效果、总管协作、定时与飞书。连接与30对象真实查询样本已通过，不再列为阻塞。
