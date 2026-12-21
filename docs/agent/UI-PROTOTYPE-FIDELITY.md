# Agent：用户原始 HTML 到真实 Vue 的视觉映射

动态状态唯一见[Agent进度](./PROGRESS.md)。本文描述视觉来源及适配边界，不代表用户已确认最终画面。

## 正确的原稿来源

用户明确指定 `讨论组/agent界面/`。其中四份 HTML 共享白色导航、淡紫灰画布、紫色渐变、较大圆角与细阴影的设计语言。本轮以内容最完整的 [agent-web-console.html](../../讨论组/agent界面/agent-web-console.html) 为主稿，其他三份保留只读参照。

此前 `docs/frontend-design/agent-next-prototype/` 是另行整理的二次原型，主色、底色、圆角、字体和按钮已偏离这些原稿。此前“443条规则/1655项声明一致”只证明与二次原型一致，**不能作为符合用户原稿的视觉结论**。二次原型已于 2026-12-16 删除，不再是当前视觉基准。

## 当前源码映射

单一样式入口为 [agentPrototype.css](../../frontend/src/views/agent/agentPrototype.css)，直接替换此前的定义，没有再增加一层主题覆盖文件。为了保留真实组件的状态与事件，以下选择器使用生产名称；字体、颜色、渐变、尺寸、留白与阴影来自原稿对应规则。

| 原始 HTML | 真实 Vue 对应 | 保留的产品/业务差异 |
|---|---|---|
| `.rail / .rail-head / .logo / .brand / .new-chat` | `.nav / .nav-head / .brand-mark / .brand-txt / .new-conv` | 保留 Lee's Agent v1.0、五个既有工作区入口、真实文件夹/历史、底部模型与账户入口；不制造原稿的 Pro、成员数和额度 |
| `.main / .topbar / .thread` | [AgentChatView](../../frontend/src/views/agent/AgentChatView.vue) 对话容器 | 保留原稿淡紫灰画布和58px页头；按用户追加要求取消820px固定阅读宽度，让对话与输入区铺满中间栏，仅保留桌面24px/窄屏14px内边距。真实重命名/归档/证据与时间记录保持 |
| `.msg .body / .bubble-user / .a-avatar / .answer` | 用户消息 `.body / .bubble`、助手 `.ai-av / .ai-body / .answer` | 紫色渐变用户气泡；已发送资料和角色快照位于气泡外次级信息；不改变快照内容、角色或证据契约 |
| `.composer / .composer-in / .cbox / #input / .cbar / .send` | `.composer-wrap / .composer-in / .composer / textarea / .comp-bar / .send` | 原稿输入容器、48—170px输入高度、渐变发送；保留真实渠道/模型/思考选择、总开关、图片与高级入口，长名称可能使控制栏换行 |
| `.side / .side-scroll / .card / .card-h / .ctx-bar` | `AgentStatusPanel`及`.side-body / .card / .bar-row` | 白色侧栏、14px圆角卡片、原稿渐变条；真实SDK/宿主估算、未知值和必要边界不能冒充演示值 |
| `.skill-card / .kb-card / .model-card / .stat / .btn / .tag` | Skills、知识库、角色、MCP、模型的既有卡片和通用控件 | 原稿未演示独立角色/经营知识/方法页时，沿用真实入口和业务结构，只复用原稿控件语法，不编造原型数据 |
| `.modal / .modal-head / .modal-body / .modal-foot` | 原生 `AgentAssetDialog` | 原稿520px普通弹窗、20px圆角、原稿内边距/阴影；720px仅为已有长内容/历史适配。保留忙碌、取消、费用确认、校验与草稿 |
| `.drawer / .drawer-head / .drawer-body / .drawer-foot` | `AgentAssetInspector` | 原稿贴边、全高、460px/92vw详情抽屉；保留非模态焦点恢复与忙碌关闭保护 |

品牌与对话图标使用原稿 SVG；其他现有线图标统一到原稿17px/1.7描边风格。没有新增暗色主题开关、套餐、成员管理、自动化业务或假连接功能。

## 核验方式与限制

- 新增 [agent-original-style.test.ts](../../frontend/tests/agent-original-style.test.ts)，直接读取用户原始 HTML 中的 CSS，而不是读取二次原型；核对基础排版、导航、渐变、消息、输入框、卡片、控件和抽屉。
- 原稿使用本地文件预览查看；真实 Vue 使用现有全拦截夹具。Vite拒绝从根目录外直接供应原稿，未放宽文件权限或修改服务配置。
- 六个主页四档 CSS 视口的布局检查中，最初未加载的 Skills/角色/MCP 样本不计入已加载内容证据；随后明确加载示例资源重新检查。角色/MCP编辑窗另做四档检查；导航与更多选项仅打开/关闭，不提交。
- 已有原稿本地截图及真实对话、已加载角色等截图。布局数值与源码断言不是整产品像素级验收；所有候选、历史、错误/冲突、方法图谱及独立设置入口仍需按正确原稿完成终验。
- 历史自动回归仍有未通过项目。本轮的专项通过与构建通过不能宣称全套回归已通过，也不证明真实模型/Embedding/MCP质量。
- 原始四份HTML、API、类型、业务composable、后端、权限、配置、依赖和ERP未因展示纠正改变；该展示实现/隔离核验阶段没有真实资产写入、模型请求或服务重启。后续已按用户另行授权发布前端＋Agent，运行核验和启用状态以[Agent进度](./PROGRESS.md)及其本次发布记录为准，不能把阶段性“未发布”当作当前云端状态。

隔离预览 `frontend/tests/agent-fidelity-compare.html` 已明确把左侧docs稿标为历史材料；右侧仍是实际生产组件，不是生产路由、登录绕过或浏览器业务存储。实际运行状态与剩余项只见唯一进度。
