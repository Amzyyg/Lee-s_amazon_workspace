# 独立竞品监控云数据库交付结果

## 当前状态入口

2026-11-18用户授权的本地开关接线与云端全局开启已完成，当前状态、单次写入和保全回执唯一见[本地开关及云配置](./DISPLAY-BACKEND.md)。以下各“当前”标题均为数据库交付阶段的历史快照，不覆盖最新全局状态，也不证明采集电脑实际执行。

## 当前：发布24行独立复验通过，可讨论展示

2026-11-16T10:21:04Z，amz_web/TLS/REPEATABLE READ READ ONLY一致性快照复验通过：baselines1/observed22/published1三组完整SHA256与原候选全部一致，基线日2026-11-13、first_date分布19/2/1、当前19商品及额外3历史ASIN、A固定指针均准确。原150行11摘要与批准配置保持一致，20表总183行、范围外6表0、global=false。只读核验写入0、无采集/服务操作；不等于真实自动采集、展示或源数据真实性完整验收。

命令docs/release/amz-monitor/11-independent-publication.txt，核验入口deploy/amz-monitor/verify-publication.cjs，完整脱敏回执tmp/amz-monitor/independent-publication.json。本批发布已由采集端提交且我方复验通过，无需重复执行。下一步仅讨论工作台只读展示：当前UK店铺19商品/历史观察22、DE关键词单日17时66结果，其他目标暂无云端证据，不虚构连续趋势/实时执行器健康。以下历史段落不覆盖本节当前状态。

## 当前：A/B 150行云端独立核验通过，发布未提交

2026-11-16T10:07:46Z，以amz_web经TLS在REPEATABLE READ READ ONLY单事务中独立读取云端；按对方明确的json.dumps/字符串排序规范复算11组SHA256，全部匹配完整预期哈希。A=76行、B=74行，数据库总159行（含2设置+7目标），20表计数精确吻合、无范围外数据。任务身份/站点/日期/slot/completed与无error、A连续两页/19商品对应18done+1skipped详情、B连续3页complete均检查通过；批准设置与7目标精确不变、revision保持、global=false。published/baselines/observed/meta均0，数据库容器启动未变。

执行命令见docs/release/amz-monitor/10-independent-evidence.txt，核验器deploy/amz-monitor/verify-evidence.{cjs,py}，完整脱敏回执tmp/amz-monitor/independent-evidence.json。数据库写入0，无服务重启/采集；仅证明本次云端内容与对方报告的本地摘要一致，不证明采集语义/页面验收。后续24行候选（A基线1/observed22/published1）仅收到摘要、ASIN清单及对方回滚/冲突守卫报告；未收到22行逐条日期，本轮不授权或执行提交。历史段落不覆盖本节。

## 当前：配置初始化完成，全局采集关闭

用户批准后，`bootstrap.cjs / bootstrap.py`先只读核对20表空，再在amz_config事务内初始化settings=2、monitor_targets=7；设置revision=1，目标原ID/revision/时间保留、deleted_at=null。候选唯一业务变更为automation.enabled=false，保留Asia/Singapore及目标6启用/1停用。未导入meta_public/next_schedule或历史。提交后逐字段精确回读与runner身份读取通过，其余18表0行，容器启动/端口不变，无服务重启或采集派发。

命令文件08-config-preflight.txt/09-config-apply.txt在docs/release/amz-monitor；脱敏回执tmp/amz-monitor/config-{preflight,apply}.json，私有批准输入private/amz-monitor/config-bootstrap.json。对方另已报告实际公钥隧道/TLS1.3、20表读取与commands回滚通过，及timezone仅标注/调度固定UTC+8；本机未代测其代码。下一步仅适配/离线与云回滚检查，禁止自动同步历史积压/真实采集，说明见[配置就绪回复](./CONFIG-READY-REPLY.md)。下面为空库与公钥切换时的历史记录，不覆盖本节当前事实。

## 最新增量：采集端公钥已开通

用户批准后，仅`amz_tunnel`切换为publickey认证，关闭密码与交互式认证；原local转发127.0.0.1:5432、无会话/TTY/代理/远程转发限制保持。公钥附加restrict,port-forwarding,permitopen限制；目录700/文件600及所有者已核对。

公钥指纹`SHA256:nAz6NKWT0TCiFB2FA0XO1gsT/6xyFCWPhhkAi4mQis0`；sshd -t、指定用户sshd -T、安装指纹/文件内容校验通过；管理员策略摘要与SSH主PID未变，数据库容器启动时间与端口未变。SSH仅reload，无数据库操作/配置导入/历史回填/采集启动。命令文件06-key-preflight.txt、07-key-apply.txt在docs/release/amz-monitor；回执tmp/amz-monitor/key-{preflight,apply}.json。

采集端私钥不在本机，**未验证对方实际公钥登录**，需对方反馈；下面密码隧道测试仅是切换前历史证据。数据库密码不变，不能被SSH密钥替代。对方代码反馈日期：店铺当地日、ASIN/关键词中国日，ASIN slot=0900；未运行对方代码。配置候选尚未入库，timezone=Asia/Singapore与中国时区名称差异、旧next_schedule不得照搬仍需后续处理。

## 实际状态

2026-11-16，用户明确授权在当前工作台云数据库实例上新建独立库及账号，供另一台Windows电脑采集写入。

- PostgreSQL17.11；新库amz_monitor，UTF8/UTC，20表均有主键；原JSON文本及字段类型保留，补齐5个主键，保留原SQLite20索引。
- amz_owner无登录；amz_runner读全部/写18结果表；amz_web只读；amz_config写settings/monitor_targets；无DELETE/TRUNCATE/DDL或角色管理权限。
- 新角色HBA仅允许TLS连接amz_monitor，拒绝其他库；原HBA规则原样保留于新增规则之后，备份在服务器private/amz-monitor。
- 专用amz_tunnel只允许local转发到127.0.0.1:5432，无会话/终端/命令/远程转发；SSH仅reload。数据库、工作台API/网页/Agent均未重启或发布。
- PostgreSQL进程启动时间2026-10-24T03:27:34.599208+00:00与预检一致；容器启动时间不变，数据库端口保持127.0.0.1:5432。
- 当前20表行数均0，未导入历史快照或初始化配置，未派发采集，未实现展示页。

## 执行及验证

分步无秘密命令文件：docs/release/amz-monitor/01-preflight.txt至05-tunnel-test.txt。

脱敏回执：tmp/amz-monitor/{preflight,database,tunnel,verify,tunnel-test}.json。

已执行：
1. 三角色分别用密码+TLS实际登录，ssl=true。
2. 三角色连接原yfn_data均拒绝，DDL均拒绝；runner写配置、web写结果、config写结果均拒绝。
3. runner结果INSERT/UPDATE及config配置INSERT/UPDATE成功并回滚，确认20表空，无模拟残留。
4. 当前电脑使用专用SSH密码认证及已固定host key，实际转发后完成PostgreSQL TLS1.3握手；远程id命令被SSH拒绝。
5. 临时隧道已结束，本地15439无Listen。

验收脚本首轮因拒绝消息匹配过窄失败，后改为标准SQLSTATE与SSH session open failed类别；未放宽服务权限。数据库验收和最终隧道验收均通过。

## 交付与边界

对外无秘密说明见[RUNNER-HANDOFF](./RUNNER-HANDOFF.md)。私有目录private/amz-monitor/runner-handoff仅包含采集端与隧道凭据及公开结构/主机密钥；不要转移根credentials.json。用户需私下转移，密码不贴聊天。

TLS require经固定主机密钥的SSH通道使用，不宣称数据库证书verify-full。另一台电脑尚未连接；采集程序适配、配置初始化、真实采集同步与展示页均待后续，不将本次数据库就绪当作端到端已启用。
