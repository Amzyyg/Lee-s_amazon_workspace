# 2026-11-10 Agent工作区＋广告修复合并发布

## 当前结果

- **2026-11-10 13:39 +08 已启用 `agent-ads-20261110T053749Z`**；入口 `http://42.194.143.38:18080/login`，原账号与配置不变。旧版 `feedback-20261110T013454Z` 保留，未触发回退。
- 合并当前项目两会话交付：Agent会话文件夹、上下文剩余环形、独立分析方法/双图编辑/版本历史与授权后保存AI草稿、顶栏调整；广告组/投放/全局搜索词累计周期对比与详情页头、按需加载修复；表格字体、复制图标、JEV单行结论及缺数灰色。
- 仅切换服务器current并重启API/Agent（PID2901892/2901948），健康通过。web PID1766735及启动时间、PostgreSQL/青龙/Redis容器身份和启动时间保持；本机API/Vite/Agent与隧道未操作。
- 云端Agent模型revision2、渠道1、模型1、额度60/32/600保持；现存4会话均空闲，运行配置/模型与4会话共6个文件的整体保全摘要前后一致。没有用本机private覆盖云端。

## 构建、包与安装

- API复用另一会话已本机启用的 `tmp/ads-global-fix-activation/api-20261110-122322`，DLL4222976字节、2026-11-10T04:02:07Z；核对不早于相关源码/csproj/lock。默认backend/bin产物较旧，未使用、未重编译后端。
- 前端在最终源码上仅生成一次Vite生产资源，构建前后源码元数据一致；退出0，仅既有大chunk提示。之前已通过的类型和功能专项未重复运行。
- 公开文件196个：API19、前端149、Agent28；归档8487147字节，实际tar文件成员197个（含manifest）与清单一致。必要构建/解析日志在 `logs/agent-ads-cloud-20261110/`。
- 本地打包与服务器安装分别检查秘密值排除；private/会话/tests/EXE/PDB/map/Windows node_modules/采集脚本上传均0。Agent锁与线上相同，复用现有Linux依赖并离线import通过，没有联网安装或升级依赖。
- 新目录 `/opt/yfn-workbench/releases/agent-ads-20261110T053749Z`；原translation同步工具保留，private仍指向 `/opt/yfn-workbench/shared/private/api`。

## 真实验收

- **13:40 服务器37/37通过**：[06回执](../../../tmp/agent-ads-cloud-20261110/06-verified.json)。API/Agent健康、配置/会话保全、folders GET、四方法目录与daily-overview详情/历史读取成功，读取不初始化文件。当前folders为空、内置方法历史v1为正常状态，本轮未代用户创建内容。
- 实际首页及 `AgentChatView-Dwxt6R5k.js`、`CampaignDetailView-BSoySJZZ.js` 均与发布包字节一致；这证明资源供应，不是视觉/交互验收。
- 广告只读单样本：market49/campaign317181932773259、2026-11-09，GET广告组第一页1行后，使用该真实rowId进行一次 `cumulative-comparison/query`。+7/+14/+21起始日分别11-02/10-26/10-19，结束日均11-09；三窗口coverage=complete、cell=present，原币及点击/CPC/订单/CVR/CPA结构通过。查询是只读POST，不是业务写入；未重试、未换样本。
- 同一份[已捕获响应](../../../tmp/agent-ads-cloud-20261110/06-responses.json)经前端生产 `parseCumulative` 离线解析通过，1行/3单元格/三窗口一致，额外网络请求0；[解析日志](../../../logs/agent-ads-cloud-20261110/agent-ads-response-parser.log)。未重查数据库。
- **13:41 公网匿名5/5通过**：[07回执](../../../tmp/agent-ads-cloud-20261110/07-public.json)。首页、login、auth/session为200，未授权sales/options与Agent health为401。没有向公网发送密码、Cookie或内部Key。
- 本轮模型调用0、业务写入0、配置写入0、迁移0、采集派发/脚本发布0；无浏览器或Git操作。

## 预检纠正与分步证据

- 实施代理DeepSeek仅准备应用发布适配脚本，主代理逐步执行；复用既有严格主机身份传输及安装/激活流程，不重放首次安装或旧批次。
- 第1步预检成功后发现适配器把 `shared/private/agent` 网关include目录当作Agent数据根，仅统计到2个配置文件。根据 `agent/src/main.mjs` 和实际private链接修正为 `shared/private/api/agent`；**上传前**单独执行1a只读基线，确认6文件/4会话与公开列表一致。原01未删改，后续强制以01a为保全依据；没有为此重复整套预检或成功写入。
- TXT：本目录 `agent-ads-01-preflight.txt`、`agent-ads-01a-data-baseline.txt`、`agent-ads-02-prepare.txt` 至 `agent-ads-07-public.txt`。每次服务器操作前提供文件，核对该步回执后再推进。
- 回执、公开包清单和本批次适配入口位于 `tmp/agent-ads-cloud-20261110/`。原 `feedback-cloud-20261109` 及旧combined批次未改写。本机无可用Python，未声称本地Python编译；服务器只读预检/1a实际解析执行通过，后续各步执行成功。
- 回退目标为 `/opt/yfn-workbench/releases/feedback-20261110T013454Z`。既有激活失败保护先停止新Agent，再恢复旧链接/API/Agent；本次未触发。后续人工回退仍需核对实际当前版本和空闲状态，不使用历史PID或覆盖private。

## 未验证与剩余边界

- 浏览器仍禁止；未做视觉/交互、密码登录、文件夹/方法真实CRUD或AI生成请求。用户可刷新云端试用，如需重新登录使用原账号；接口/资源通过不代表AI修改质量或用户视觉认可。
- 广告仅该广告组单样本，未穷举投放/全局词/站点/日期，也未实测性能提升或全账核准。
- 前一源码轮代理额外运行的ERP `feedback-frontend` 有1项广告详情断言失败，未借本次发布扩围修复或重跑；原源码记录保留于Agent进度。该失败不影响本次已实测的部署与新API样本结论，也未被宣称已修复。
- 公网仍HTTP无TLS，本次未改域名/证书/防火墙；真实模型与采集质量等历史限制保持。
