# Kettu 界面参考（只读查证，2026-12-24）

来源为官方文档 https://www.kettu.sh/docs/ 和仓库 https://github.com/KettuAI/Kettu 。仓库许可为 AGPL-3.0，只借鉴布局和操作方式，不复制代码、样式和图标。

| 部分 | Kettu 的做法 | 出处（docs 下） |
|---|---|---|
| 整体 | 左侧会话栏可收起，中间对话，右侧面板按需打开 | sessions、workbench |
| 会话列表 | 按项目分组，最近更新在前，可置顶、归档。每行最多一个状态标记，最紧急的优先：等你处理、出错、运行中、未读 | sessions/sessions |
| 输入区 | 右侧一个按钮集中选智能体、模型和思考档。运行中可继续发，消息排队，可改可删 | sessions/composer |
| 确认 | 确认卡在对话里，选项编号，回车选中，停止即取消 | sessions/permissions |
| 产出 | 对话里出现一张产出卡，点开在右侧显示，再点收起。可放大占满主区，有版本记录 | beyond/artifacts |
| MCP | 按智能体逐个开关，下次启动生效 | marketplace/skills-and-mcp |
| 窄面板 | 右侧附栏移到内容下方，多余按钮收进“…” | beyond/artifacts |
| 尺寸 | 圆角 6px，边框 1px，顶栏 52px，列表行 30–32px，控件 28px | themes/writing |

未证实：左右栏默认宽度、能否拖动、侧栏搜索、工具过程的折叠方式、桌面窄窗断点。
