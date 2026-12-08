# Hermes七岗只读MCP部署源码

## 已部署范围

目标Hermes服务器152.53.21.58的既有容器1Panel-hermes-agent-F8W7。

- `erp_readonly.py`：五个MCP工具，限定30个mart数据对象，参数化查询，无任意SQL/业务写/刷新。
- `QUERY_SKILL.md`：新增到七岗的实际查询说明。
- `requirements.txt`：隔离deps安装psycopg[binary]3.2.13、MCP1.26.0，不升级Hermes venv。
- `install_profiles.py`：一次性受保护配置器，秘密从stdin接收，旧config存在即中止；仅复制现有主model必要字段，不克隆全局MCP/频道。
- `check_readonly.py`：77项离线测试，禁网络。
- `verify_runtime.py`：实际Hermes配置/MCP/工具过滤＋stdio协议验证，非模型推理测试。
- `verify_business.py`、`verify_readiness.py`、`verify_coverage.py`：经stdin组合运行的真实stdio查询/SQL对照，非模型测试；每步TXT指定批次。
- `apply_business_fix.py`：当前为11a快照覆盖修复的旧哈希守卫更新器，已执行完成，不可直接重跑或用于初次安装。
- `model_trial.py`：stdin运行的临时原生AIAgent单岗试跑，实际5工具/原SOUL/显式5技能，HTTP/轮次/输出/时限限制；不是常驻服务或七岗调度器。首次利润岗3请求/3工具成功、第4请求超时，未完成报告、未继续其他岗位，详见[模型试跑结果](../../docs/hermes-amazon-readonly-team/10-模型试跑结果.md)。

远端路径：`/opt/data/yfn-readonly-team`；七岗配置`/opt/data/profiles/amazon-*/config.yaml`。数据库秘密仅在其private目录，不能回传或提交。

## 当前结果

配置/工具隔离、真实TLS连接、30对象有界查询样本及五站销售/广告样本已通过；全历史完整性未证，模型/协作/定时/飞书未启用。详见[真实查询验收](../../docs/hermes-amazon-readonly-team/09-真实查询验收.md)。

## 运维复核命令（未来授权后执行，不是自动启动脚本）

在Hermes容器内：

```sh
/opt/hermes/.venv/bin/python3 -B /opt/data/yfn-readonly-team/check_readonly.py
/opt/hermes/.venv/bin/python3 -B /opt/data/yfn-readonly-team/verify_runtime.py
```

第一条禁网络。第二条会启动并收尾临时stdio MCP、读取真实岗位配置并尝试一次只读数据库schema查询；不会调用模型/发消息，但可能更新框架缓存/测试日志。不能重复运行一次性installer覆盖已存在配置。

网络已通。日账余额跨日必须按report_date分组或单日；fba_publications必须筛正确dataset，当前107快照可不填日期，其余日期范围上限不变。072发布批次market_id=null，不能按店铺过滤后把空覆盖误判未采集。现存旧MCP进程不热更新，后续用新会话；不重启原助手。

## 安全与维护限制

- SQL对象/过滤字段/可加指标白名单，日期与分页上限，强制verify-full与只读事务，错误脱敏；原生操作工具全禁用。
- 同容器root/其他同UID进程仍可访问文件，不是OS级多租户沙箱；不要给模型添加终端、任意文件读取或其他MCP。
- 当前模型设置为快照复制，全局模型更新不会自动同步七岗。原Profile .env保留；真实模型解析与调用仍未验。
- 加新字段/对象/工具必须改源码与测试并审阅权限，不授未来对象默认权限。
- `query`分页排序使用当前行全字段文本作确定性并列项，同一快照下可稳定排序；跨多次读取期间源表变动仍可能改变分页，响应已提示。大量日期窗口可能超时，应缩小范围，不能取消上限。
- 安装器只创建新文件、哈希保护既有内容；没有自动回滚或重新授权脚本。变更需读取当前文件，不盲重装。

每步命令说明位于`docs/release/hermes-team/`，包含失败诊断与修正记录；没有掩盖未通过步骤。
