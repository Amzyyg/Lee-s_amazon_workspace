---
name: yfn-skill-authoring-delivery
description: 在 YFN 项目中用户要求校验、打包或把经营 Agent Skill 交付云端时使用。12-16 旧 Agent 退役后交付工具已删除、经营 Agent 不加载 Skill，云端交付暂停：说明现状并停在本地草稿，等新 Agent 建好 Skill 库后重写本流程。需求讨论与方法设计用 yfn-skill-creator。
---

# YFN Skill 交付（暂停中）

本 Skill 指导开发助手，不是导入经营 Agent 的业务包。项目内本文件为可维护来源。

## 现状

12-16 旧 Agent（5091）本地退役，原交付链一并删除：CLI `agent/scripts/skill-workflow.mjs`、源目录 `agent/skill-sources/`、宿主存储 SkillPackageStore 及相关测试。现在的经营 Agent（5092）不加载 Skill，没有可以校验、打包或发布业务包的地方。用户已决定不恢复旧工具，等新 Agent 建好自己的 Skill 库后重写上传步骤。修改前原文见 `tmp/清理备份-20261216/批次2b-Skill交付引用-修改前.zip`，详细说明见[制作交付契约](../../SKILL-AUTHORING-DELIVERY.md)。

## When to Use

- 用户要求“校验 / 打包 / 上传云端 / 发布”某个 Skill。
- 新窗口续接以前的 Skill 交付工作。

需求讨论、经验提炼、方法设计或误判改进用 [yfn-skill-creator](../yfn-skill-creator/SKILL.md)。

## Procedure

1. 告诉用户云端交付暂停及原因；不调用已删除的命令，不自己写传输脚本，不连服务器。
2. 内容照常按 yfn-skill-creator 讨论并写本地草稿；交付时说明路径、人工审阅状态和已知限制，明确“未交付云端”。
3. 用户要恢复交付时，作为新 Agent Skill 库的一部分重新讨论方案（按 [AGENTS.md](../../../../AGENTS.md) 路线 A，值得时先问要不要比稿），不是复活旧工具。

## 重写时保留的原则

- 每个服务器动作先给无秘密本地 TXT，执行同一命令并核对回执再推进；本地制作许可不延伸为云端授权。
- 一次只交付一个包；写入结果未知先只读核对，不重试写；不强推覆盖网页上未发布的修改。
- 连接凭据只放 `private/`，不进命令、对话或产物。
- 本地做好 ≠ 云端可用，云端可用 ≠ 业务质量合格；人工 approved 不是模型测试结果。

## Pitfalls

- 不照旧文档或备份里的命令执行：脚本已不存在。
- 不因为“要上线”就把旧 schema2 格式当成新 Skill 库的定稿格式。
- 本 Skill 不给经营 Agent 任何发布、文件、Shell、SQL、网络、脚本或业务写权限。

## Verification

暂无交付相关测试。创建器自身的离线检查见 [yfn-skill-creator](../yfn-skill-creator/SKILL.md) 的 Verification 一节。
