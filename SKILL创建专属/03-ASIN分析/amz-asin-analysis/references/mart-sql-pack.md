# 固定查询与适配器

查询定义见 [mart_queries.py](../scripts/mart_queries.py)。仅预检列出的 mart 对象，汇率仅预检，不读取或换算。所有业务查询使用显式列，身份与区间均绑定参数；营业日截断至 D。广告按本品建立活动及组关联，从明细视图仅匹配 placement、target、keyword 日报行，不叠加其消费。coverage 保留本站全部接口和同库存池店铺的 072/asin 行。流水只限制账号、ASIN、日期，不用 ERP 仓库号预滤。运输仅区域和模式的有效收货历史，不推断本品到货。

一次 REPEATABLE READ READ ONLY；连接上限 10 秒，每个语句上限 30 秒，固定 search_path。首先在同快照执行 SELECT 权限预检，核心拒绝时中止；可选权限拒绝则标 unavailable。可选语句的晚发 42501 经保存点恢复，其他错误结束抓取；psql 关闭启动配置，仅在可选 SQL 的受控区间暂停立即退出并保留 SQLSTATE。拒绝、超时或鉴权错误不会切换客户端重连。

连接参数只接受显式 PGHOST、PGPORT、PGDATABASE、PGUSER、PGPASSWORD、PGSSLMODE、PGSSLROOTCERT；配置文件可覆盖当前运行环境。默认 verify-full；verify-ca 验证 CA 但不验证主机名；require 要求 TLS，disable 不用 TLS。Node pg 和 pg8000 不声称实现 allow 或 prefer。仅在验证 CA 模式指定根证书；错误证书不回退。不启用 service 或密码文件，不回显密钥。任选已经装好的 psycopg、psycopg2、pg8000、psql 或 Node pg；NODE_PATH 可用。没有客户端则使用 bundle 或导出文件，不自动安装。
