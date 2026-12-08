# 2026-11-09 工作台＋Agent整套云端发布

## 当前结果

- 目标：已核实的广州云主机42.194.143.38，入口 http://42.194.143.38:18080/login 。
- 2026-11-09 14:11 +08 切换至 `full-20261109T060450Z`；旧版本 `fix-20261105T152135Z` 保留。
- 旧网页与API先停止后替换；新API PID1766421、Agent PID1766684、网页PID1766735均active，Agent已enable。
- API5080、Agent5091和Agent内部网关5174仅回环监听；公网仅既有18080入口。数据库/青龙/Redis未重启，启动时间与发布基线一致；Redis既有unhealthy标记未修复。

## 文件与配置

- 公有包195文件，复用通过检查的Vue构建和.NET运行白名单，Agent使用固定package-lock在Linux执行npm ci（omit dev/ignore scripts），成功离线导入。
- 私有迁移5文件：管理员密码哈希、Agent模型设置、runtime及两个会话。runtime仅适配allowedOrigins为公网入口；实际存在的知识/记忆/Skills等独立文件无额外遗漏，未存在的文件不伪造。
- 服务器原 `shared/private/api/backend.local.json`、`ai-models.json`、`translation-sync.json` 和原传输密钥保持；不上传本机数据库隧道、SSH凭据或开发工具。
- 管理员文件0600、Agent配置目录0700；Nginx私有include0600。秘密不在公网包或回执。迁移后服务器配置为权威，后续不得自动覆盖。
- 本机私有传输包保留于 `private/deployment/full-release-20261109/private-config.tar.gz`；服务器incoming私有包0600，未公开；凭据不写入本文。

## 实际验证

- 远端Python只编译通过；新Nginx配置、systemd Agent候选验证通过。
- 服务器验收57项全部通过：当前资源与包一致、管理员已配置、匿名ERP/Agent401、伪造内部头不能绕过公网登录、私有/source路径404、内部密钥通道正常且拒绝认证/Agent旁路、4个分析方法与已迁移会话usage字段可读取、配置权限正确、数据服务未重启。
- 外网无凭据4项通过：主页/登录200、销售API/Agent健康401。
- 没有模型调用、采集派发、业务数据查询、数据库迁移或浏览器检查；实际管理员密码登录由用户验证，不编造Cookie登录验收。
- 候选配置首次nginx -t因map哈希桶64不足失败，旧服务未停；仅候选渲染加入`map_hash_bucket_size 256`后通过，已成功上传的包及配置复用，不重复写秘密。

## 回退与证据

- 当前链接：`/opt/yfn-workbench/current`。
- 旧版本：`/opt/yfn-workbench/releases/fix-20261105T152135Z`。
- 旧Nginx/服务单元备份：`/opt/yfn-workbench/shared/backups/full-20261109T060450Z`。
- 运行脚本具备切换健康失败自动回退；本次未触发。后续手动回退须单独授权、停新Agent、恢复旧链接与Nginx/unit，不能只切静态链接。
- 脱敏回执：`tmp/full-release-20261109/01-preflight.json`、`02-prepared.json`、`03-upload-public.json`、`04-upload-private.json`、`05-configured.json`、`06-activated.json`、`07-verified.json`、`08-public.json`（以实际脚本文件名为准）。
- 分步TXT与操作说明在本目录 `full-release-*.txt`、`full-release-guide.md`。

## 明确限制

**当前仍为公网明文HTTP，没有TLS/HTTPS。** 保留用户要求的既有服务器入口，不将本次部署称为已加密安全上线；密码和Cookie传输仍有风险，公网未发送凭据测试。应补可信HTTPS后长期使用。浏览器localStorage不迁移，真实界面/登录/模型质量与业务全链未验收。
