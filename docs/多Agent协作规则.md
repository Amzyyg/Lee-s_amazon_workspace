# 多 Agent 协作规则（已并入 AGENTS.md）

2026-12-09 起，协作规则只在根目录 [AGENTS.md](../AGENTS.md) 一处维护，开场自动加载。
- 主模型专属细则（派活、收信、接续时按需读，子会话禁读）：[智能体调用说明](./智能体调用说明.md)；接续用语见[开局提示词](./开局提示词.md)。
- 子代理要守的规矩：`tools/agent/subagent-rules.md`（派活默认开 Kettu 子会话，备用 `tools/agent/dispatch.sh`）；型号与限时：`tools/agent/models.conf`。
- 旧版原文存档：[docs/archive/2026-12-多Agent协作规则.md](./archive/2026-12-多Agent协作规则.md)（仅供追溯，日常不读）。
