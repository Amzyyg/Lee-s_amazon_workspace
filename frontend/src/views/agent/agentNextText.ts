// Workspace Next presentation strings (zh-CN, the active product locale). Kept local to the Agent views because the shared
// i18n tables are outside this change's ownership; `nt` uses the same {name} interpolation as `t`. No business text here.
const TEXT = {
  brand: "Lee's Agent", version: 'v1.0',
  newChat: '新建对话', workspace: '工作区', workspaceEn: 'WORKSPACE', recent: '最近会话', models: '模型设置',
  navChat: '对话', navSkills: 'Skills', navKnowledge: '知识库', navRoles: '角色', navMcp: 'MCP 配置',
  countUnknown: '—', countHintEnabled: '已启用 / 总数', countHintConversations: '会话总数', countHintMcp: '已纳入配置 / 总数（运行时未启用）', countHintRoles: '已启用角色 / 总数', countHintModels: '已启用模型 / 总数',
  collapseNav: '收起导航为图标栏', expandNav: '展开导航', closeNav: '关闭导航', openNav: '打开导航',
  sidePanel: '右侧面板', sideToggleOpen: '展开右侧面板', sideToggleClose: '收起右侧面板',
  tabStatus: '状态', tabEvidence: '证据链', evidenceBtn: '证据链',
  // status panel
  ctxTitle: '当前上下文', ctxHostEstimate: '宿主估算', ctxSdk: 'SDK 估算总量', ctxNone: '暂无上下文测量（新会话或旧记录未提供）。',
  ctxSystem: '系统', ctxConversation: '对话', ctxTools: '工具', ctxKnowledge: '知识库', ctxIncomplete: '部分组成无法归类：',
  ctxNoBreakdown: '该会话没有四类拆分（旧记录或宿主未提供），不推算比例。',
  ctxNote: '宿主按实际提示词、工具与上下文内容做字符估算，四项之和为其总量；不是供应商计费，也不等同 SDK 总量。',
  timelineTitle: '工具调用时间线', timelineNone: '本轮没有工具调用。', timelineEmpty: '当前会话尚无运行记录。',
  skillsUsedTitle: '本轮使用的 Skills', skillsUsedNone: '本轮未使用 Skill。', skillsEnabledHint: '已启用不等于本轮使用；这里只列出执行记录里实际使用的 Skill。',
  sourcesTitle: '文档检索返回片段', sourcesNone: '本轮没有文档检索返回片段。', subtasksTitle: '子任务', subtasksNone: '本轮没有子任务。',
  resourcesTitle: '知识与 Skill 资源记录', resourcesNone: '本轮没有资源提示或读取记录。', resourcesNotRecorded: '资源记录：未记录（旧回复或宿主未提供）',
  resourcesNote: '“提示”只表示宿主把资源列给了模型，不代表已读取；“已读取”只表示读取工具返回了该片段，不代表回答引用或正确。',
  focusOf: '第 {n} 条回复', focusLive: '正在运行的回复', notRecorded: '未记录',
  evidenceBusiness: '业务证据', evidenceDocs: '文档库片段', evidenceDocsNote: '文档片段是本地文档证据，不是业务 EvidenceRef。',
  // message
  you: '你', assistant: "Lee's Agent", elapsed: '耗时 {v}', running: '运行中', elapsedLive: '已运行', copy: '复制', copied: '已复制',
  rerun: '重新运行', rerunHint: '以当前选择的模型、当前 Skills / 知识库开关重新运行这条问题；原有回复保留在历史中。',
  rerunOf: '重新运行自之前的问题', feedbackHelpful: '有用', feedbackUnhelpful: '无用', feedbackNote: '反馈备注', feedbackSave: '保存反馈', feedbackSaved: '反馈已保存',
  feedbackClear: '清除评价', feedbackHint: '反馈只保存在这条回复上，不会自动修改知识或 Skills。', feedbackRunning: '运行中无法保存反馈',
  execTitle: '执行记录', execSteps: '{done}/{total} 个工具', execNotRecorded: '执行记录：未记录（旧回复）', execModel: '模型',
  execSkills: 'Skills', execSources: '检索返回片段', execPublic: '只展示宿主记录的工具步骤、耗时、检索与读取记录，不展示或推测模型内部推理，也不推断引用。',
  thinkingReturned: '供应商返回的思考内容',
  status_running: '运行中', status_completed: '已完成', status_failed: '失败', status_timeout: '超时', status_cancelled: '已取消', status_interrupted: '已中断',
  // composer
  switchKnowledge: '知识库', switchSkills: 'Skills', switchOn: '已开启（持久设置）', switchOff: '已关闭（持久设置）',
  switchUnknown: '开关状态未加载', switchSaving: '保存中…', switchConflict: '设置已在其他地方更改，已刷新为最新状态，请重新操作。',
  switchFailed: '开关保存失败：', switchKnowledgeHint: '开启后，新消息可检索已启用的文档库、适用的产品卡片、已确认记忆与知识。关闭只影响之后的消息，不会抹去历史。',
  switchSkillsHint: '开启后，已启用并发布的 Skill 包与文本 Skill 会被自动发现；不授予数据读取、脚本执行、MCP 或委派权限。',
  advanced: '高级', advancedHint: '低频的手动选择（研究快照、知识、记忆、文本 Skill、分析方法、角色）。',
  attach: '添加图片', send: '发送', stop: '停止',
  // management hubs
  hubSkills: 'Skills', hubKnowledge: '知识库', hubRoles: '角色', hubMcp: 'MCP 配置', hubModels: '模型设置',
  tabPackages: 'Skill 包', tabTextSkills: '旧文本 Skills', tabMethods: '独立方法与指南',
  tabDocs: '文档库', tabCards: '产品卡片', tabMemory: '长期记忆', tabScoped: '经营知识', tabEmbedding: '向量配置',
  tabSkillsMain: 'Skills', tabCompat: '兼容入口', tabAgreements: '长期约定', tabIndex: '检索管理',
  compatNote: '兼容入口：旧文本 Skill 与独立方法仍按原规则保存与运行，历史不删除；可逐个显式转换为 Skill 文件包。新的 Skill 请在「Skills」中创建。',
  agreementsNote: '长期约定包含两类独立资料：长期记忆（偏好 / 有期限目标）与经营知识（按产品范围）。两者分开保存与确认，不会合并。',
  tabRoles: '角色', tabAuthoring: 'AI 草稿', tabChatModels: '对话模型', tabEmbedModels: '向量模型（Embedding）',
  statEnabled: '已启用', statTotal: 'Skill 总数', statCalls: '本月调用', statRate: '执行成功率',
  statPackages: 'Skill 包 {e}/{t}', statText: '文本 Skill {e}/{t}', statRecorded: '{month}（{zone}）有执行记录的调用',
  statRateFoot: '完成 {c} · 失败 {f} · 超时 {o}；取消 {x} · 中断 {i} 另计', statUnrecorded: '暂无执行记录（历史不回填）',
  metricNote: '口径：只统计持久化的执行记录，去重 (runId, kind, id, version, producer)；匹配或列出不算调用；成功率只反映技术完成，不代表答案正确。',
  workspaceLoadFailed: '工作区摘要加载失败：', reload: '重新加载', loading: '加载中…',
  metricsBySkill: '按 Skill 的本月执行', metricsNone: '本月没有记录到 Skill 执行。',
  // knowledge base
  kbIntro: '文档库、产品卡片、长期记忆和经营知识是分开的存储，这里只是集中管理入口。',
  kbNotLoaded: '尚未加载文档库。', kbLoad: '加载文档库', kbLibraries: '文档库', kbNewLibrary: '新建文档库', kbLibraryName: '名称', kbLibraryDesc: '说明', kbLibraryEnabled: '启用（检索时生效）',
  kbDocuments: '文档', kbNoDocuments: '还没有文档。', kbUpload: '上传文本文档', kbUploadHint: '支持的扩展名：{ext}。单文档最多 {chars} 字符；不解析 PDF / Office，不读取二进制。',
  kbUnsupported: '不支持的文件类型：{name}。只支持 {ext}；PDF / Office 文档不会被解析。', kbTooLarge: '{name} 超过单文档 {chars} 字符上限。', kbBinary: '{name} 不是有效的 UTF-8 文本。',
  kbPickLibrary: '放入文档库', kbDocName: '文件名', kbChars: '字符', kbChunks: '切片', kbStatus: '状态', kbVersion: '版本', kbUpdated: '更新时间',
  kbView: '查看', kbEdit: '编辑', kbRetire: '停用', kbSave: '保存', kbCancel: '取消', kbDelete: '删除', kbConfirmRetire: '停用文档「{name}」？原文与版本会保留，只是不再参与检索。',
  kbConfirmDeleteLib: '删除空文档库「{name}」？', kbConflict: '知识库已在其他地方更改，已刷新为最新版本，请重新操作。',
  doc_pending: '待索引', doc_ready: '已索引', doc_stale: '需重建', doc_retired: '已停用',
  idx_unconfigured: '未配置', 'idx_needs-rebuild': '需要重建', idx_indexing: '索引中', idx_ready: '就绪', idx_failed: '失败', idx_cancelled: '已取消', idx_interrupted: '已中断',
  embTitle: '向量模型配置', embEnabled: '启用向量检索', embBaseUrl: '接口地址（OpenAI 兼容 /embeddings）', embModel: '模型 ID', embDims: '期望维度（可留空）',
  embKey: 'API Key（只写）', embKeyHas: '已保存密钥（不显示）', embKeyNone: '尚未保存密钥', embKeyHint: '留空表示保留已保存的密钥；更换接口地址需要重新输入密钥。密钥不会被读取或显示。',
  embSave: '保存配置', embSaved: '配置已保存（未调用供应商）', embNoProvider: '保存配置不会调用供应商，也不会自动重建索引。',
  idxTitle: '索引状态', idxModel: '索引模型', idxDims: '维度', idxAt: '最近完成', idxProgress: '进度 {c}/{t}',
  idxRebuild: '重建索引', idxCancel: '取消重建', idxConfirm: '重建会把所有可用文档切片发送到已配置的向量接口，可能产生费用。确认开始？',
  idxConfirmBtn: '确认重建', idxPolling: '索引进行中，正在读取进度（只读）。',
  searchTitle: '检索测试', searchHint: '检索会把查询发送到向量接口（可能产生费用），并按真实余弦相似度返回片段。',
  searchPlaceholder: '输入查询', searchBtn: '检索', searchConfirm: '确认发送这条查询到向量接口？', searchNone: '没有命中。', searchNotReady: '索引未就绪，检索不可用。',
  searchScore: '相似度 {v}',
  confirmTitle: '确认操作', confirmOk: '确认', confirmCancel: '取消',
  // roles / mcp / models
  rolesIntro: '角色定义独立智能体的说明、模型、可用 Skills 与委派白名单。默认不授权委派；子任务记录出现在对话的执行记录与状态面板中。',
  mcpIntro: 'MCP 目前只是配置预留：不连接、不发现工具、运行时未启用。',
  modelsIntro: '对话模型的渠道与模型卡片；向量模型在「向量模型」标签中配置，与知识库共享同一份配置。',
  modelsDefault: '默认（新对话）', modelsCurrent: '当前输入框',
  // conversation actions
  archive: '移出列表', archiveConfirm: '把「{title}」移出会话列表？宿主会把记录移入本地私有归档（不抹除原始内容），不会调用模型或业务接口。',
  archiveRunning: '运行中的会话不能移出', archived: '已移出列表（已本地归档）',
  rename: '重命名', backToErp: '返回 ERP', archiveFailed: '移出失败：',
  // added with the component pass
  skillDiscoveryNote: '已启用、已发布且可运行的 Skill 包在 Skills 总开关开启时由宿主自动发现，不需要单独的自动匹配设置。',
  stepEnded: '已结束', sourceOpen: '查看文档片段 {title}', thinkingLevel: '思考',
  feedbackConflict: '这条回复的反馈已在其他地方更新，已重新读取，请再确认一次。', feedbackEdit: '编辑反馈', feedbackRating: '评价', feedbackNone: '不评价',
  ctxRemaining: '剩余上下文 {v}', ctxRemainingHint: 'SDK 估算：已用 / 容量；圆环为剩余比例', ctxSplit: '四类拆分', ctxSplitTotal: '宿主估算合计 {v}（与 SDK 已用分开统计）',
  skillsUsedLive: '运行结束后显示本轮实际使用的 Skill。', skillsEnabledNow: '当前已启用 {v}。', manageSkills: '管理 Skills',
  child_running: '进行中', child_complete: '已完成', child_incomplete: '未完成', child_interrupted: '已中断',
  embConfigured: '已配置', embNotConfigured: '未配置', embDimsIssue: '维度必须是正整数，或留空。', discard: '放弃修改', embSaveFirst: '请先保存或放弃未保存的配置。',
  searchMeta: '模型 {model} · {dims} 维 · 真实余弦相似度', kbLiveDocs: '可检索（未停用）的文档', kbCharLimit: '总上限 {v}',
  kbLibrariesHint: '停用的文档库在检索时会被跳过。', kbNoLibraries: '还没有文档库。先新建一个，再上传文本文档。', kbToggleLibrary: '启用文档库 {name}',
  kbOpen: '查看文档', kbDeleteNeedsEmpty: '只有没有未停用文档的文档库才能删除', kbSupported: '只接受 {ext}', kbActions: '操作', close: '关闭',
  kbEditHint: '保存会生成新版本，旧切片失效，需要重建索引后才能检索到新内容。',
  statTotalFoot: 'Skill 包 + 文本 Skill', metricKind: '类型',
  rerunConfirm: '重新运行这条问题？将使用当前输入框的模型（{model}）与当前开关（Skills {skills} · 知识库 {knowledge}）生成新的回复；原有回复保留在历史中。',
  rerunGo: '确认重新运行', rerunBlocked: '运行中、模型切换未应用或当前模型不可用时不能重新运行。', on: '开', off: '关', unknownState: '未知',
  statusFocus: '查看状态', evidenceEmpty: '当前会话尚无可追溯的业务证据。', docSourcesNone: '本轮回复没有文档库片段。',
  composerFoot: 'Enter 发送，Shift+Enter 换行。Skills / 知识库开关是持久设置，只影响之后的消息，不会抹去历史。',
  emptyLead: '直接描述任务。已启用的 Skills 由宿主自动发现，无需每次手动选择；知识库与 Skills 开关都是持久设置。',
  readySkillsOn: 'Skills 已开启 · {v}', readySkillsOff: 'Skills 总开关已关闭', readyKbOn: '知识库已开启 · {v}', readyKbOff: '知识库已关闭', readyUnknown: '开关状态未加载',
  subQuestions: '{n} 个问题 · 更新于 {time}', subDraft: '新对话 · 尚无运行记录', mcpRuntimeOff: '运行时未启用',
  hubSkillsSub: 'Skill 包、文本 Skill 与方法/指南', hubKnowledgeSub: '文档库、产品卡片、长期记忆与经营知识（分开存储）', hubRolesSub: '独立智能体角色与 AI 草稿',
  hubMcpSub: '仅配置预留，不连接、不发现工具', hubModelsSub: '对话模型渠道与向量模型',
  workspaceToggle: '展开或收起工作区导航', advancedTitle: '高级手动选择', switchOffHint: '关闭时，这一类新选择不会随消息发送；宿主也会执行同样的开关。',
  bindHint: '业务数据读取仍需单独确认范围，与 Skills / 知识库开关无关。',
} as const

export type NextKey = keyof typeof TEXT
export function nt(key: NextKey, params?: Record<string, string | number>): string {
  const template: string = TEXT[key]
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (params[name] === undefined ? match : String(params[name])))
}
/** Formats a host-measured duration; null/undefined stays explicitly unknown (never 0ms). */
export function formatElapsed(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return nt('notRecorded')
  return ms < 1000 ? `${Math.round(ms)}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60_000)}m${Math.round((ms % 60_000) / 1000)}s`
}
export function formatClock(iso: string | null | undefined): string {
  if (!iso) return nt('notRecorded')
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}
/** Month-day + time of a stored timestamp (documents, index runs); an unparsable value is shown as it is. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return nt('notRecorded')
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}
export const countText = (count: { enabled: number; total: number } | null | undefined): string => (count ? `${count.enabled}/${count.total}` : nt('countUnknown'))
