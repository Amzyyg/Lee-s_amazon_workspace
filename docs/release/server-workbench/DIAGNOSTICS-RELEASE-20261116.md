# ASIN独立诊断页／销售展示增量云端发布（2026-11-16）

## 已上线

- 用户明确要求推送云端且不要过多测试；复用本机已验收的API和最终frontend/dist，**没有重新构建或重跑测试套件**。
- 14:34:34 +08新版API启动；14:34服务器必要检查、14:35四项公网匿名检查通过，无回退。当前版本`diagnostics-20261116T063252Z`。
- 入口：`http://42.194.143.38:18080/overview/diagnostics/asin/B0DHN79DMW?acct=jijia-main&mkt=49`；旧`?asin=`链接兼容。刷新并正常重新登录，API重启清除内存会话，账号密码不变。
- 内容为当前已验收ASIN独立页、四组合并KPI、最终利润全费用后广告加回分流、同周期证据/库存分项/五段库龄及此前本机销售展示增量；原性能/汇率修复保持。实现与离线／合成验收唯一见[诊断交付](../../diagnostics-asin-redesign-20261116.md)。

## 最小发布与保全

| 项目 | 实际结果 |
| --- | --- |
| 产物 | 复用本机已启用`tmp/business-diagnostics-activation/api-20261116-141955`；前端最终通过构建的dist；773个生产输入新鲜度／打包前后指纹通过 |
| 公开包 | 前端151/API19，共170文件＋manifest，8,659,188字节；SHA256 `ca07e8295b0d996f13f1fb417a41e5a7dc3df196d66817f71d22634996fc7f85`；实际tar成员／hash与秘密排除核对通过；private上传0 |
| API | PID1347020→1508856，cwd新版本backend，active/健康正常；仅API重启 |
| Agent | PID1292725、启动时间与`agent-ui-20261116T020333Z/agent` cwd保持，该目录不得清理；云端Agent/依赖15432条目原样保留 |
| 私有数据 | 新鲜基线25文件/12空闲会话、模型revision9/2渠道；Agent私有摘要`778c0f3ab479122ff561404fbc45f5b6c59147687816ee68bde11dd4215d5161`与配置摘要保持，不用历史摘要覆盖 |
| Web/数据容器 | 网关PID/启动时间、Postgres/青龙/Redis容器ID/启动时间保持，无重载／重启 |
| 最小服务器核对 | API健康/cwd/运行字节、保全、7个关键前端资源正式Host字节一致、匿名业务401/private404 |
| 公网匿名 | 独立诊断页200且index字节一致、AsinDiagnosticsView JS200且字节一致、匿名诊断options401、private路径404，共4项通过，不发送凭据 |
| 未操作 | 业务查询0、模型/采集0、迁移0、业务/配置写入0、Agent更新0；本机API/前端/Agent不动 |

## 分步与回执

执行前各有无秘密本地TXT，每次一步，核对回执后继续：

1. [预检](./diagnostics-release-20261116-01-preflight.txt)：当前performance版、服务／配置保全基线，只有健康和Agent空闲元数据，无经营样本。
2. [上传](./diagnostics-release-20261116-02-upload.txt)：只写incoming公开包，不切换。
3. [安装](./diagnostics-release-20261116-03-install.txt)：新版本不可变目录、服务器Agent/依赖保留，不重启。
4. [切换](./diagnostics-release-20261116-04-activate.txt)：只停API→原子current→启动API→必要核对；失败代码回退，未触发。
5. [公网4项](./diagnostics-release-20261116-05-public.txt)：匿名只读，不做业务验收。

公开manifest、准备及01…05脱敏回执、来源快照见`tmp/diagnostics-cloud-20261116/`。使用会话scratch精简适配器复用现有`performance-release`和严格SSH；归档副本`run-release.cjs`仅供追溯，不重放旧批次。生成TXT含独立完整远端命令，不上传本机private或node_modules。

## 限制与停止

上线必要检查已满足，无发布阻塞。未做云端浏览器、密码登录、真实诊断/SQL与全范围财务库存核账；不把部署健康当实盘归因。前轮合成视觉/定向证据继续有效，未重复。导航组既有未改CSS断言失败保持，不因部署删除或宣称通过。公网仍HTTP无TLS，不发送公网密码、Cookie或令牌。

旧版本`performance-20261116T030911Z`和运行Agent使用的`agent-ui-20261116T020333Z`目录均保留，不自动清理；本轮未回退，不称已演练回退。服务器配置、模型与业务数据不从旧备份恢复。
