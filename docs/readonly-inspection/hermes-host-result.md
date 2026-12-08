# Hermes宿主机只读检查结果

检查时间：2026-10-31 14:28—14:31（Asia/Shanghai）。仅检查Hermes主机，不连接ERP服务器或数据库。

## 身份确认

- SSH目标：152.53.21.58:22，用户root，密码由项目private/hermes-host受限文件供SSH认证，未回显。
- 已固定并核验ED25519：SHA256:NcKpVx3fg8Od6sVMh9vbECxBnRMTFaH6SbHMiWoklhE。
- 实际hostname：v2202504269446335614，匹配用户控制台结果。
- 实际系统：Debian GNU/Linux 12 (bookworm)。
- Hermes容器：1Panel-hermes-agent-F8W7，ID前缀30ffb74023b7，镜像1panel/hermes-agent:2026.8.19。
- 容器running，StartedAt=2026-10-26T02:55:13.076848954Z，RestartCount=0；网络地址172.18.0.7。
- 容器内软件元数据：hermes-agent 0.20.5，build SHA fcbd1076a93841fa88855acce810e342a5b78101。镜像标签与软件版本分开记录。
- 工作目录/数据目录：/opt/hermes、HERMES_HOME=/opt/data；未运行Hermes CLI或模型。

## 七岗位文件检查

amazon-director、amazon-operations、amazon-advertising、amazon-inventory、amazon-profit、amazon-experience、amazon-intelligence 七目录均在 /opt/data/profiles/ 下存在。

- 7份SOUL.md逐文件SHA256与本项目交付一致。
- 每岗3共用技能＋1专业技能，共28份SKILL.md副本，逐文件SHA256一致。
- 每岗6份共用参考资料，共42份副本（经营规则/数据地图/指标口径/提醒规则/汇报模板/协作约定），SHA256一致。
- 各岗.env文件存在，未读取正文；不能据存在推断模型或渠道已配置。
- **七岗均无config.yaml，非符号链接，也未发现config.yml/config.toml/config.json/profile.yaml替代文件。** 因此不能认定本包建议的auto_load、关闭记忆、只读工具限制已在各岗运行配置中落实。
- 各岗cron目录存在，但顶层常规文件数为0；state.db文件不存在。仅是文件级观察，未查询全局调度/运行会话，不称“整机没有任务”或“岗位从未运行”。

## 全局配置的有限观察

只解析白名单字段，不输出配置全文或环境变量。

- /opt/data/config.yaml存在且可解析；skills.auto_load为空。
- memory_enabled与user_profile_enabled为true，agent.disabled_toolsets未列条目，platform_toolsets配置存在。
- 没有实际展开各平台工具清单或核实运行时继承关系，**不能因此断言七岗启用了全部工具或已安全禁写**。
- 检查的platforms.feishu及顶层feishu配置位置未见配置；未读取.env、其他渠道配置或运行态，**不能据此断言整个Hermes没有飞书集成**。

## 已执行与未执行

已执行：严格指纹SSH密码认证；hostname与系统身份守卫；docker ps；精确Hermes容器inspect的非秘密字段；Python-B文件级读取及配置白名单字段提取；本地哈希比对。

未执行：远端文件修改、安装依赖、重启/启停服务、创建任务、启动岗位/模型、连接ERP数据库或调用供应商。仅认证进程读取用户指定的本机Hermes密码文件；未读取其他密码、Token、私钥或完整环境内容，任何秘密均未回显。其他容器仅在docker ps名单中看到，未进一步检查。

下一步仅为待授权工作：按实际版本核实配置加载和工具限制，再决定如何补齐七岗配置；ERP直连测试与任何运行配置变更需要单独授权。本次不把只读检查扩大为修复或启用。

命令文件：hermes-host-03-login.txt、hermes-host-04-container.txt、hermes-host-05-profiles.txt、hermes-host-06-summary.txt。
本地脱敏回执及哈希比对在当前会话scratch/hermes-host-readonly；秘密仅在项目private/hermes-host，不进入该报告。
