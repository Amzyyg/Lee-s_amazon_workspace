# 小工具：叠词生成器

## 当前交付

**逐行独立分组已实现、离线检查完成，并于2026-11-20 17:33随完整前端发布。** 用户选择继续不限词数，不恢复参考页5词限制；Opus实现与原算法对照及排序复制修正的证据保留。

当前云端已包含多行分组，准确发布范围/保全/核验见[本批发布](./release/server-workbench/workflow-20261120T093042Z/RESULT.md)。未做浏览器或真实剪贴板验收，不把构建/静态字节一致称为视觉验收。

用户最初指定 Opus 与 Gemini 协作；Gemini 两个已配置渠道分别返回 503 与认证不可用／403，未产出设计代码。用户随后明确选择“允许 Opus 完成界面与逻辑”。最终由 Opus 分工实现页面与逻辑，主代理完成中文、集成核对、相关测试修正与验收；不能把成果署为 Gemini 设计。

## 入口与行为

- 顶层“小工具”位于“基础资料”与“设置”之间，只有“叠词生成器”一个子入口。
- 页面 `/tools/word-repeater`；`/tools` 重定向到该页。保持原工作台外壳、登录门禁、面包屑和已访问页签，不改变已有业务入口。
- 功能参考 `https://www.amzchen.com/duoci.html` 的实际脚本，不嵌入外站、不引入外站脚本或样式。
- 每个非空输入行独立成组，行内按空白分词；支持LF/CRLF/CR，空行忽略，保留原始行号和定位偏移。保留大小写、标点和词序，重复输入行不合并，只在各组内按原算法去重。无固定词数/行数上限，不静默截断；词数较多时组合量与浏览器计算开销增加，不等于无限容量保证。
- 点击“生成叠词”或Ctrl/⌘+Enter生成；普通Enter换行，输入法组词时不触发生成。“填入示例”仅填`A B C`与`C DR F`两行，不自动生成；“清空”重置。
- 按参考算法生成常见整句／逐词／部分词／三连词／末尾与中间片段等重复组合，依首次出现顺序去重；并非任意排列或无限枚举。
- 默认顺序、按长度（JS字符串长度、等长稳定排序）、按字母（默认JS字典序）均只作用于组内，组序保持输入顺序。上述两行各生成13条，不跨行组合；组标题显示输入行号/短语/结果数。
- 单项、复制本组、复制全部均保留；全部复制按输入组序接当前组内显示顺序，每条一行，不附标题/序号/空行，跨组相同结果仍保留。复制反馈按操作目标定位，不能因两组文字相同而同时显示成功。
- 输入编辑同步撤下旧结果/失败行/复制提示；生成恢复默认排序；排序变化也同步清除旧顺序的复制反馈并作废迟到回执。编辑、清空、新生成、新复制和卸载保护保持。HTTP-safe Clipboard API/execCommand复制函数本体未改，失败仍显示可选择手动复制文本。
- 输入／结果仅在当前页面内存处理，无业务接口请求、上传、持久化、模型调用或采集。原工作台登录和外壳行为不因“本地计算”被绕过。
- 空白批次明确报错并聚焦输入；实际某行生成抛错时，显示原始行号/原因和“定位第N行”，选中对应行，其余成功组保留并明确标为部分失败，不伪报全部成功。普通非空行没有额外非法词规则，6词以上不是错误；空行不报错。

## 实现位置

| 职责 | 文件 |
| --- | --- |
| 页面、空态、响应式布局与手动复制区域 | `frontend/src/views/tools/WordRepeaterView.vue` |
| 逐行解析/原始偏移、分组生成、原参考算法、组内排序 | `frontend/src/views/tools/wordRepeater.ts` |
| Vue分组状态、输入失效、复制目标/兼容/迟到保护 | `frontend/src/views/tools/useWordRepeater.ts` |
| 导航／鉴权内路由 | `frontend/src/config/navigation.ts`、`frontend/src/router/index.ts` |
| 独立双语字典 | `frontend/src/i18n/en.tools.ts`、`zh-CN.tools.ts`，由 `index.ts` 注册 |
| 算法／状态／导航测试 | `frontend/tests/tools-word-repeater.test.ts` |
| 双语／真实组件离线渲染／模板接线 | `frontend/tests/tools-word-repeater-view.test.ts` |

没有修改全局外壳、全局样式、共享复制工具、后端、数据库、依赖或私有配置。

## 已执行验证

### 当前逐行分组增量（2026-11-20，本地）

- Opus首版叠词专项32/32；主代理核对后发现排序变化未清除原顺序复制提示，集中修正后仅重跑受影响叠词专项 **33/33**，包括原1–5/6/7/12词固定结果、2×13、组间不混合/重复行、CRLF/空行精确偏移、注入的单行失败、部分状态、当前排序的三种复制、排序中迟到回执、真实Vue离线挂载和中英键一致。
- 主代理单独提取用户HTML中已读的纯`generateDuplicates`函数，与生产生成器比较8组输入，通过；没有执行整个HTML、DOM处理或外部资源。两例各13条、6词能力保留，原核心生成算法未改。
- 最终已安装`vue-tsc.cmd`生产与测试类型检查exit0；主代理只做一次最终联合Vite build，exit0，仅既有>500KB提示。工作流滚动/折叠专项24/24及边界见[Agent进度](./agent/PROGRESS.md)，未重复未变工作流测试、未跑全站套件。
- 精确命令/退出码：会话scratch `acde72e4-40d2-41e4-ad72-581d0db99b99`的`follow-batch{,-r1}-receipt.txt`、`follow-batch-r1-tools-word-repeater.log`、`follow-batch-r1-typecheck-{prod,tests}.log`、`follow-batch-reference-parity.log`和`follow-batch-vite.log`。初版测试宿主缺模拟DOM能力等失败日志保留，未掩盖；生产定位按钮未做浏览器点击验收，行号/偏移/部分失败在逻辑层验证。

### 本次取消 5 词限制

- 移除校验上限、超限页面状态／样式和中英文上限提示；保留空输入校验，生成算法、去重、排序与复制不变。
- `node .\frontend\tests\run.mjs --only tools-word-repeater`：24/24 通过，覆盖 6／7／12 词不截断生成、原 1–5 词结果、状态与复制回归、双语及真实组件离线渲染。
- `npm.cmd --prefix .\frontend run typecheck` 与 `npm.cmd --prefix .\frontend run typecheck:tests` 均通过。
- 本次未重新构建发布包、未操作服务或服务器；浏览器视觉／真实交互未验收。下方为初次交付历史检查，不代表本次重复执行。

### 初次交付

从项目根运行；测试运行器无浏览器／网络，构建配置在 build 模式不读取开发私有密钥。

```powershell
Push-Location .\frontend
node tests/run.mjs --only tools-word-repeater
node tests/run.mjs --only shell-navigation
Pop-Location
npm.cmd --prefix .\frontend run typecheck:tests
npm.cmd --prefix .\frontend run build
```

- **工具专项最终 23/23 通过**：参考 1–5 词固定结果与顺序、重复词／空白／大小写／标点、排序、空／超限、输入同步失效、当前显示顺序复制、HTTP 复制替身、失败和迟到结果；双语键与占位符、实际 Vue 组件初始状态 SSR 及模板接线。
- **导航套件 35/36 通过**：新增组、六组中文名称／顺序、导航行为和页签相关检查通过。唯一失败为既有“全局 CSS 不含裸 table 选择器”断言：`frontend/src/styles/base.css:196` 已有 `table:where(:not([class^="el-"]):not([class*=" el-"]))`。本次未改该样式或该断言，不为通过而扩大范围。
- **测试类型检查最终通过**。首次失败为新增测试使用了项目精简 `Assert` 声明没有的 `doesNotReject`；改为直接 `await`（拒绝仍令测试失败）后复验通过。
- **生产构建通过**，包含生产 `vue-tsc --noEmit`；仅既有大于 500 kB 的 chunk 提示。最终修正只影响测试，无生产代码变化，未重复构建。
- 日志保存在本会话 scratch 的 `tools-checks/`：`tools-tests-final.log`、`navigation-tests.log`、`test-types-final.log`、`build.log`；初次类型失败日志保留。
- 未执行全站测试。既有 `erp-presentation` 路由清单仍漏两条先前路由、`performanceGoals` 运营入口断言仍漏既有监控项，保持原问题，仅更新本次新入口必需项；不将代理的静态发现称为本轮实际套件运行结果。

## 未验与启用边界

- 源码及已执行的静态／离线检查完成，**浏览器视觉／真实交互未验收**。SSR 是无浏览器的真实组件渲染，不证明响应式像素效果、输入法实际行为或操作系统剪贴板权限。
- 本模块不访问真实业务API/数据库，不调用业务模型或采集。本轮无服务启停/云端操作；原单组云端版保持，配套启用事实只见上方发布记录。开发分工仍由Opus实现、主代理核对，未擅自接管前端。
- 当前多行增量无已知源码阻塞；旧导航样式断言不是本轮修复范围。浏览器视觉、真实输入法/剪贴板、错误行定位及实际滚动体验待独立验收；本轮未授权部署，不自动上云。
