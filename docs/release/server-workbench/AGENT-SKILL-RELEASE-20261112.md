# 前端、API、Agent 与完整单ASIN SOP：云端更新记录

## 当前结论

- 用户明确授权完整配套更新：当前 `frontend`＋业务API＋Agent＋新文字Skill，包含此前未发布的广告周期紧凑展示、真实花费字段及Agent工作台/方法画布增量。
- **已于2026-11-12 12:53（+08）切换并启动** `agent-skill-20261112T044837Z`；公网匿名检查完成于12:55。
- 入口：`http://42.194.143.38:18080/login`；登录配置保持，未修改账号密码。
- 旧版本 `agent-ads-20261110T053749Z` 原目录保留。本机服务未操作。
- 这是实际云端发布、运行及有界只读验收；不是浏览器视觉、全业务或真实模型质量验收。

## 发布包与构建

- 199个公开文件：API运行文件19、前端147、Agent源码/包清单27、SOP脚本及资源/原稿6；压缩包另含1份发布manifest。
- API按`deps.json`提取运行DLL与deps/runtimeconfig；本项目Release构建0警告0错误，构建前后103个相关源码输入保持，产物不早于源码。
- 前端复用此前已通过类型检查与生产构建的`frontend/dist`，核对相关源码不晚于构建；既有通过检查未重复。
- Agent锁文件与云端一致，复用现有Linux依赖、离线导入通过；没有网络安装、升级依赖或上传Windows依赖。
- 实际tar成员清单200项核对通过，本地与服务端秘密值排除检查均通过。Windows tar列表中文输出为本机代码页，按GB18030解码后比对；服务端独立核对真实解包路径、大小及全部哈希通过。
- 私有文件上传0、采集脚本上传0；不含本地`skills.json`、会话、模型配置或`import-receipt.json`。

| 对象 | SHA256 |
|---|---|
| 发布包（8,625,324字节） | `f95d561da07e2adb90f72257325505a94073ae739466a7b566102333762049d8` |
| API DLL | `92d841c9e9dfc2e80a3e316766c4df67ea355c914983dfed7546cd739bf82724` |
| 前端index | `d5ad54bb65e569ea217caddd111d68bd786a43a7defef2d5b3b0b72670a09f90` |
| Agent锁 | `f13d62642ba93e577ec84dc811098f0f7976734d1356d41c4edeb0b2d6fbaeb2` |

## 云端完整Skill

- 正式认证回环管理API：创建v1草稿→启用v2→正式列表读回全文；未直接复制本机私有库。
- 名称：**单ASIN诊断｜完整SOP**；云端ID `eaabfbad-26bc-4ec5-823c-4fd97dc1477e`，**active v2**，方法版本**v0.3**，workspace范围。
- 正文43,626字符；334节点、423连接、25分区；MMD全文无摘要或截断，资源与规范原稿无损校验通过。
- 正文SHA256：`b0442b1b76b5a6d7030a6cfd419e2b7c42fbcf147be552495479726028b12367`。
- 原稿SHA256：`615006dda9b7577667281383d2fb1bf3fb190eebb8dfdfbba74b2f56feb4662e`。
- 云端原Skill条目/历史版本均为0；只导入本次授权的单ASIN SOP，**没有自动复制本机“昨日销量与利润｜完整SOP”**。
- 云端私有备份目录：`/opt/yfn-workbench/shared/private/api/agent/import-backups/cloud-agent-skill-20261112T044837Z`；此前库不存在的状态已私下记录。
- 实际云端Library prompt离线拼接与全文一致，Skills上限60000、记忆/角色8000核对通过；这不表示模型一定遵从全部方法。
- 刷新云端Agent→Skills→加载列表→本轮显式选用；启用不自动选择，不授予新工具/广告/价格执行权限。原ASIN范围或工作台只读授权仍需显式确认。

## 服务与保全

| 服务 | 本次实际PID | 启动时间（+08） | 结果 |
|---|---:|---|---|
| API | 990173 | 2026-11-12 12:53:35 | active，健康通过，运行目录属于新版本 |
| Agent | 990219 | 2026-11-12 12:53:36 | active，健康通过，运行目录属于新版本 |
| web | 1766735 | 2026-11-09 14:11:44 | 身份/启动时间不变，未重启 |

- 私有路径仍为`/opt/yfn-workbench/shared/private/api`；Agent真实数据在其`agent/`子目录，不是网关include目录。
- 模型revision2、渠道1、模型1；额度60次业务读取/32模型步/600秒保持，未写设置。
- 5会话均idle；除本次正式新增Skill及其备份外，7个既有运行/模型/会话文件字节保持。聚合指纹仍为`9343a3eb51644af13c4dd1ebac026f806d919128310378cc678c03ce25ac282c`。
- 管理员/业务/翻译/模型/Agent运行配置、网关与systemd单元的保护指纹保持；没有用本机配置覆盖云端。
- PostgreSQL、青龙、Redis容器身份与启动时间保持；现有translation同步脚本保留。

## 验收与边界

- 服务器20/20项通过：199文件哈希、实际进程目录、API/Agent健康、Skill全文/身份、模型元数据、四个方法、前端index与Agent两份实际供应JS、未登录门禁、Library实际拼接及容量等。
- 公网匿名5/5项通过：`/`、`/login`、`/api/auth/session`为200；`/api/sales/options`、`/api/agent/health`为401。未发送密码、内部Key或Cookie到公网HTTP。
- 真实模型调用0、经营查询0、采集派发0、迁移0、业务写入0；仅正式Skill管理写入是本次授权的资料变更。
- 未运行浏览器、实际密码登录、真实模型/经营案例、全范围数据核账；本次不重复原离线测试，不掩盖既有`feedback-frontend`广告旧断言1项失败。
- 方法工作台≤1100px布局偏差、authoring契约文档缺口等既有未结项未在发布中扩围修改。
- 公网仍HTTP无TLS；本轮未变更域名、证书、防火墙。

## 分步命令与证据

- 执行前逐步提供本地无秘密TXT，核对回执后推进；未重复任何成功远端步骤。
- 命令：本目录`agent-skill-20261112-01-preflight.txt`至`07-public.txt`。
- 本地证据：`tmp/agent-skill-cloud-20261112/`下`prepared.json`、`source-baseline.json`及`01-receipt.json`至`07-receipt.json`。
- 适配器复用当前项目`deploy/server-workbench/combined-update.py`安装/依赖/切换/健康函数；不调用其collector或首次安装流程。

## 回退边界（未执行）

旧应用目录保留。若需回退，必须另行提供无秘密TXT并新鲜核对主机、current、空闲会话与配置；先停止新Agent，再原子恢复旧current，重启旧API并启动旧Agent，核对健康。**不得覆盖或回退云端私有配置/会话。** 新增Skill仍在共享私有数据中，应用回退不自动回退该库；旧版8000字符容量不适合继续维护长Skill，必要时须明确进行版本化停用，不直接用旧私有库覆盖。
