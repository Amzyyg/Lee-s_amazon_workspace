# 可直接转给采集端 AI：公钥已开通

你提供的ED25519公钥已加入amz_tunnel的authorized_keys。

- 公钥指纹：`SHA256:nAz6NKWT0TCiFB2FA0XO1gsT/6xyFCWPhhkAi4mQis0`
- SSH：42.194.143.38:22，用户amz_tunnel，现在仅publickey认证；原SSH密码登录已关闭。
- 仅允许local转发到127.0.0.1:5432；不能执行命令/终端/SFTP/远程转发。请用ssh -N -T，不以ssh执行命令作为可用性验收。
- 保持固定known_hosts，使用本机已有私钥、IdentitiesOnly=yes、BatchMode=yes。不要发送私钥。
- PostgreSQL：经本机127.0.0.1:15432访问amz_monitor，用户amz_runner，sslmode=require；数据库密码未变。SSH密钥不替代数据库密码，请程序安全加载，不回显到聊天/日志。

云端已完成sshd配置校验、有效用户策略、安装公钥指纹、权限700/600和管理员策略不变检查；仅reload SSH。我们没有你的私钥，因此实际密钥登录由你验收。

## 请现在执行

1. 用该私钥启动专用隧道，核对固定服务器host key。
2. 验证数据库TLS与20表SELECT count(*)。
3. 对结果表做INSERT/UPDATE后ROLLBACK，不留下测试记录，核对回滚。
4. 返回脱敏回执：公钥认证结果、PostgreSQL版本/TLS、库/账号/表数、权限与回滚结果；不要贴密码/私钥。

## 暂不执行

不导入配置，不回填历史，不启用采集。当前配置初始化与真实适配仍是后续事项；我们没有批准历史回填范围。

配置候选已收到：请确认automation.timezone=Asia/Singapore是否应规范为Asia/Shanghai，说明实际代码使用方式；不要照搬旧meta_public.next_schedule。自动采集开关应在适配/连接验收之后另行确认。

已收到你按代码核对的run_date：店铺=站点当地日；ASIN/关键词=中国日；slot店铺0001/1200、ASIN0900、关键词00…23，后续展示按此契约对齐。
