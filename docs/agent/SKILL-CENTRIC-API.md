# Skill 中心实施接口（2026-11-13）

> 本文件冻结本地增量接口，不授权真实资料迁移、服务器发布或付费调用。设计源见 [SKILL-CENTRIC-DEVELOPMENT.md](./SKILL-CENTRIC-DEVELOPMENT.md)，实际检查与本机/云端启用事实唯一见 [PROGRESS.md](./PROGRESS.md)。Opus负责前端主体，主代理负责后端/契约/联调并完成最后集成修正。旧字段兼容读取，新增运行数据缺失不伪造。

## 1. Skill 文件包

既有 `/api/agent/assets/skills` GET/POST、`/:id` GET/PUT、publish/configure/export 路由保持。

- 写入增量字段 `schemaVersion?: 2`, `directories?: string[]`, `provenance?: {kind:'manual'|'development'|'web-ai'|'conversation'|'legacy';sessionId?:string;messageIds?:string[];taskIds?:string[];modelId?:string}`。metadata 的 id/title/source/version 原契约保持。
- 版本2固定目录返回 `directories:['references','sops','diagrams','scripts']`，物理保存/发布和导出均保留空目录。资源只允许根 `SKILL.md`,`skill.json` 或固定目录下的安全文本路径。旧版本1允许原资源路径保留，明确显示 legacy，无自动移动。
- `SKILL.md` 上限统一60000字符（总1.5MB/每文件300KB/100文件保持）。正文规范是一级标题和七段二级标题：能力目标、适用与不适用场景、所需输入与前置条件、执行方法、资源导航、输出要求、限制与缺数处理。`skill.json` 是 description/triggers/access/collaborators/guides/requiresExecution 的唯一机器配置，不另解析 frontmatter，不复制管理 revision 或发布 version 到正文。
- 草稿允许章节待完善；响应的 `validation:{valid:boolean;issues:Array<{code:string;path:string;message:string}>}` 显示诊断。版本2 publish 拒绝 invalidSkillFormat/assetReferenceMissing。版本1不重写旧文，原规则保持；迁移采用明确操作生成版本2。
- Skill/SkillDraft 增量返回 `schemaVersion:1|2`, `directories:string[]`, `hasUnpublishedChanges:boolean`, `validation`, `publishedConfig:PackageConfig|null`；config为草稿配置，publishedConfig为当前实际发布配置，启用可用性取后者，停用不能被草稿不可运行状态阻止；draft/export保留schemaVersion/directories/provenance（可null）。
- 配置 `auto` 兼容保留但UI不显示；enabled 是持久可用。保存草稿不改变发布 config/catalog。publish保留enabled；首次发布仍未启用；运行资源固定版本。
- `POST /assets/skills/from-text` 原参数保持，新增 `confirmed?:boolean`；显式转换选定精确版本，生成规范入口和 `sops/legacy.md` 原文，SkillDraft对象返回 `legacyOrigin:{id,version}`。原文字项返回可选 `convertedTo:{id,version,state:'pending'|'complete',releaseVersion?:number}`。`confirmed:true` 标记 pending 来源映射，原项继续可用；新包发布并启用时复核旧来源未变，再标记 complete，旧项退出新的自动/显式选择且不会因新包停用复活。原状态/版本/正文与历史不删除，不运行时自动迁移。

## 2. 任务与产品上下文

`GET /api/agent/sessions/:id/task-context` → `{task:TaskContext|null}`。
`POST /api/agent/sessions/:id/task-context` 输入 `{action:'start'|'update'|'close';expectedTaskId:string|null;objective?:string;skillRef?:{id,version}|null;products?:BusinessScope[];confirmed:true}`，返回同结构。

- `TaskContext:{id,objective,status,skillRef:null|ref,products:BusinessScope[],updatedAt}`。写入时要求会话空闲和expectedTaskId准确，409 taskConflict不覆盖。start显式新目标关闭旧任务，update更新/清除指定Skill或产品时关闭旧任务并建可见新任务（objective延续），close结束。
- products最多5个，ASIN模式仅其原scope；workspace必须已授权。产品经BusinessClient.validateScope及精确asin响应核对，不能仅凭聊天字符串/任意查询自动匹配。none不允许产品校验查询。未传products不改原上下文，[]清除；新上下文不改变dataAccess/businessScope。检验失败或迟到不提交。
- 默认发送沿用未closed且相同宿主授权范围的任务；runtime.newTask显式新建。任务指定skillRef在后续消息自动应用，前端无需每轮重发manual。启用总开关关闭或本轮off不强迫注入；清除/更换用task-context而非静默覆盖。自动模型选中的主Skill只在本轮固定，不永久阻止后续模型选择其他主Skill。
- 会话新增 `taskContext?:TaskContext|null`；单次用户/助手basis taskId保持。运行将TaskContext产品快照提供给知识匹配，不改业务工具scope；多对象卡片返回matchedProducts。

## 3. 知识与真实来源

ProductCardWrite增量 `summary?:string`（最多500），`validFrom?:YYYY-MM-DD|null`,`validTo?:YYYY-MM-DD|null`,`reviewAfter?:YYYY-MM-DD|null`。有效期须两端合法且from<=to，reviewAfter仅复核提醒，不自动认证。旧卡无summary时180字符兼容摘要；详情明确旧摘要来源。

- cards/现有CRUD不自动发Embedding。`POST /assets/cards/preview` 输入 `{sessionId:string;query?:string}`，输出 `{items:CardSummary[],total,products:BusinessScope[]}` 只读当前任务受信产品可用卡片。
- 提示/正文读取共同受知识总开关控制。每轮初始卡片提示最多4项/总2000字符，记忆/经营知识最多各4项，全部提示共不超过6000字符。适用过滤先于任务相关度（本地元数据关联不新增路由模型）；无匹配不虚构。知识工具读取分段预算保持。
- 运行事件新增 `{type:'knowledge';phase:'hint'|'read';source:ResourceTrace}`，`ResourceTrace:{kind:'skill'|'card'|'memory'|'knowledge'|'document';id:string;version:number;title:string;producer:string;source:string;offset:number;count:number;total:number;more:boolean;recordedAt:string;matchedProducts?:string[]}`。
- `Message.execution` 新增可缺省 `resources:Array<ResourceTrace & {phase:'hint'|'read'}>`。hint不是读取，read不是引用/正确；document retrieval事件保持原协议，只显示检索返回片段，不叫已引用。旧记录缺resources显示未记录。资源正文不放事件，只有明确读取工具结果才进入模型。
- 文档检索 `knowledge_search` 维持就绪索引+独立Embedding门禁；新增 `knowledge_document_read` 工具可按已检索documentId/documentVersion/chunk后扩展局部正文，按字符范围/共享预算限制，不能读未匹配来源。页面不需提前请求新配置。

## 4. 长期约定

现有 `/library/memories` CRUD增量字段 `validFrom?:string|null,validTo?:string|null`（同上合法组合），`purpose?:'preference'|'goal'`，`keepActive?:boolean`（仅更新明确确认后保持active），响应增量返回validFrom/validTo/purpose。goal必须有有效期；旧记录默认preference/无期限。workspace goal不必伪造ASIN，日期采用宿主上海日；精确产品范围的目标按调查截止日期。工作区目标不能因调查旧日期重新启用。

- 更改已有条目保持同一id追加版本，keepActive显式true才保持启用；默认修改仍回草稿。选择/自动读取均过滤到期；历史快照不改。
- `GET /library/memories/:id/history` 返回 `{items}`，只读。
- 不增加记忆开关/自动学习/全历史扫描/隐私擦除工具。不永久存密钥。

## 5. 受控创作与方法沉淀

`POST /assets/authoring` 原候选接口保持；增量可选 `messageIds?:string[]`（必须指定sessionId；最多6条该会话消息）、`intent?:'skill'|'card'` 与明确confirmed。传选中消息/任务时只发送其有界摘录及来源ID，不能自动扫整个会话。Skill系统指令使用规范模板和固定资源目录。

新增 `POST /assets/drafts` 仅宿主确认保存，输入 `{confirmed:true;target:'skill'|'card'|'memory';sessionId?:string;messageIds?:string[];taskIds?:string[];id?:string;version?:number;payload:...}`。

- skill payload `{id?,title,source,files,schemaVersion:2,directories?,provenance?}`，card payload ProductCardWrite（publish强制false），memory payload LibraryWrite含scopeMode/sessionId/purpose/有效期（status强制draft）。更新必须expected version，不覆盖草稿。
- 返回 `{target, saved:true,published:false,enabled:false,resource:SkillDraft|ProductCard|LibraryEntry}`（enabled:false指本次没有启用，不声称已有Skill被停用）。UI可用现有save API保存，drafts接口用于普通聊天/沉淀明确确认；无模型可调用发布/写库工具。
- 用户“记住/沉淀”通过明确UI动作选材，使用已有文字authoring生成memory候选或assets authoring生成card/skill候选；用户审阅后一次确认保存草稿，正式确认/发布保持独立。界面不得把点赞、成功结束或经营指标改善自动变成规则。

## 6. 前端范围与验收

前端由Opus负责：Skill卡片→目录→MD编辑/预览、格式诊断/空目录/未保存保护/历史/显式迁移；统一正常Skills，旧文字与独立方法只在兼容入口。知识四页签卡片/文档/长期约定/检索管理；Embedding配置只在模型设置完整编辑，知识面板显示真实就绪/原因。任务当前目标与指定Skill可见；产品选择用原范围选项和新上下文接口，多对象不混用。对话真实resource trace；创作/记忆/沉淀入口用户主动、候选确认、保存不发布。保留已批准外观和数据权限一键授权，不重做ERP。无商店、脚本执行、自动发布、假统计。

只用离线临时store和假provider/业务传输验证；不操作真实private、不真实业务/模型/Embedding、不启停服务、不发布。旧接口多余字段的宽松忽略不作为新字段验证通过的证据。完成后以真实临时后端响应重放生产前端parser。
