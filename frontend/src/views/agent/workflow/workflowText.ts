// Workflow Library / Task Workspace presentation strings (zh-CN, the active product locale). Kept local like agentNextText.ts: the
// shared i18n tables are outside this module. No business data here; template/step/role names always come from the backend.
import { ApiError, LOGIN_REQUIRED } from '../../../api/http'
import type { WorkflowArtifactStatus, WorkflowRunStatus, WorkflowStepStatus, WorkflowTaskStatus } from '../../../types/agentWorkflow'

const TEXT = {
  library: '工作流库', libraryEn: 'WORKFLOWS', librarySub: '固定流程模板与调查任务',
  backToLibrary: '返回工作流库', reload: '刷新', loading: '加载中…', retry: '重试',
  templates: '内置工作流', templatesEmpty: '后端没有返回可用的工作流模板。', templateVersion: '版本 {v}',
  templateInputs: '输入角色', templateSteps: '步骤', templateOutputs: '输出类型', optional: '可选', required: '必需', requiredFor: '用于{step}',
  kindAnalysis: '分析', kindUpload: '上传',
  runtimeOff: '执行环境不可用，模板与任务仍可查看，但不能启动运行：', runtimeMode: '执行方式：{mode}',
  runtimeLimits: '单文件上限 {input} · 任务文件总量上限 {task} · 预览上限 {preview} 字符',
  newTask: '新建任务', newTaskTitle: '基于「{name}」新建任务', taskTitle: '任务标题', taskTitleHint: '仅用于识别本次调查，可随时改名。', create: '创建', cancel: '取消', creating: '创建中…',
  tasks: '调查任务', tasksEmpty: '这一类下还没有任务。', tasksAll: '全部',
  status_active: '进行中', status_waiting: '等待用户', status_completed: '已完成', status_archived: '已归档',
  phase: '当前阶段：{phase}', updated: '更新于 {time}', running: '运行中',
  // workspace
  steps: '步骤', rename: '改名', archive: '归档', unarchive: '取消归档', save: '保存', renamePrompt: '新的任务标题',
  archiveConfirm: '归档后任务保留全部文件与历史，只从进行中列表移出。确认归档？', confirm: '确认',
  stepStatus_pending: '未开始', stepStatus_ready: '可开始', stepStatus_running: '运行中', stepStatus_waiting: '等待用户', stepStatus_completed: '已完成',
  stepStatus_skipped: '已跳过', stepStatus_failed: '失败', stepStatus_cancelled: '已取消', stepStatus_interrupted: '已中断', stepStatus_stale: '输入已变化，需要重跑',
  runStatus_accepted: '已受理', runStatus_running: '运行中', runStatus_completed: '已完成', runStatus_failed: '失败', runStatus_cancelled: '已取消', runStatus_interrupted: '已中断',
  inputs: '输入文件', inputNone: '未绑定', inputCurrent: '当前：{name} · v{v} · {size}', inputSwitch: '切换为本任务的其他文件', inputClear: '清除可选输入',
  inputChoose: '选择 JSON 文件', inputUpload: '上传并绑定', inputUploading: '上传中…', inputPending: '待上传：{name}（{size}）', inputDiscard: '放弃',
  inputBusy: '任务运行中，暂不能修改输入绑定。', inputExtHint: '问答请使用外部采集工具取得后在此上传；本页不调用采集器。',
  fileNotJson: '只接受 .json 文件。', fileTooLarge: '文件 {size} 超过单文件上限 {limit}。', fileTaskFull: '上传后将超过任务文件总量上限 {limit}（已用 {used}）。',
  fileEmpty: '文件为空。', fileInvalid: '文件内容不是有效的 JSON（服务端也会再次校验）。', fileUnreadable: '无法读取所选文件。',
  model: '模型', channel: '渠道', thinking: '思考等级', modelChoose: '请选择', modelUnavailable: '所选模型不可用：{reason}。不会自动替换，请明确选择其他已配置模型。',
  modelNone: '没有可用的已配置模型，请先在模型设置中配置。', modelLoadFailed: '模型设置读取失败：', modelFrozen: '每次运行开始时冻结所选模型；脚本阶段不调用模型。',
  instruction: '补充说明（可选）', instructionHint: '只作为本次运行的说明，不修改模板或方法。',
  runConfirm: '我确认本次运行会调用所选模型，可能产生费用', start: '开始运行', starting: '提交中…', stop: '停止当前运行', stopping: '正在停止…',
  stopConfirm: '停止只结束当前这次运行，已生成的文件保留。确认停止？',
  runUncertain: '上次提交的结果未知（网络中断或超时），没有自动重试。已刷新任务状态；若仍未看到运行，可再次点击，系统会使用同一请求标识避免重复执行。',
  runBusy: '任务已有运行在进行，等它结束或停止后再开始。', runRuntimeOff: '执行环境不可用，不能启动运行。',
  missingInputs: '缺少必需输入：{roles}',
  selectTitle: '选题', selectSub: '上传原始问题 → 脚本准备 → Skill 语义归类 → 脚本汇总 → 双语 Top5 与题集草稿',
  selectSkip: '已有问答？可直接进入问答阶段，不必先选题。', selectSkipBtn: '跳过选题，去上传问答',
  answersTitle: '问答', answersSub: '市场问答必需；自身问答可选。此阶段只上传与核对，不占用运行进程。',
  reportTitle: '报告', reportSub: '问答准备 → Skill 完整语义分析 → 确定性校验 / 矩阵 → 完整 Markdown / HTML 报告与审计文件',
  reportMarketOnly: '未绑定自身问答：本次将只基于市场问答出报告，并在报告中注明自身缺失。之后补充自身文件再运行会生成新报告，旧报告保留。',
  results: '本阶段成果', resultsNone: '尚无成果文件。', resultsOf: '来自第 {n} 次运行', historyRuns: '运行历史', historyNone: '尚无运行记录。',
  artifacts: '全部文件', artifactsNone: '尚无文件。', preview: '预览', download: '下载', close: '关闭',
  artifactInvalid: '校验未通过的中间结果（invalid）：保留用于审计，不是正式报告。', artifactFrozen: '已冻结', artifactSource: '来源',
  artifactUploaded: '用户上传', artifactProducer: '{step} · 第 {n} 次运行', artifactParents: '依据：{names}',
  previewTruncated: '预览已截断：显示前 {shown} / 共 {total} 字符；完整内容请下载。', previewHtmlNote: 'HTML 报告在隔离沙箱中预览，脚本与网络均被禁止。',
  previewFailed: '预览读取失败：', previewNotJson: '内容不是可解析的 JSON，按原文显示。',
  progressTitle: '实时进度', progressPhase: '阶段：{phase}', progressCount: '{done} / {total}', progressElapsed: '已运行 {t}', progressEnded: '耗时 {t}',
  progressNoPercent: '只显示后端记录的实际阶段与计数，不估算模型进度百分比。', progressPollFailed: '进度读取失败（不会影响后台运行）：',
  events: '事件记录',
  // question set
  qsTitle: '题集', qsNone: '尚未生成题集草稿（选题完成后出现）。', qsLoad: '载入题集', qsReload: '重新载入最新版本', qsDirty: '有未保存修改',
  qsNewer: '服务端已有更新的题集版本；你的未保存修改已保留，重新载入会丢弃它们。', qsSaveDraft: '保存为新草稿版本', qsFreeze: '冻结为新版本',
  qsFreezeConfirm: '我已核对采集题、适用条件与改写说明，冻结后作为采集依据', qsFrozenNote: '当前版本已冻结；再次保存会生成新的草稿版本。',
  qsUnknown: '题集结构不是已知的 v1 格式，仅提供原文 JSON 编辑。', qsRaw: '高级：原文 JSON 编辑', qsRawApply: '用原文 JSON 替换表格', qsRawInvalid: '原文 JSON 无效：{reason}',
  qsRawMustObject: '题集必须是 JSON 对象。', qsId: '题号', qsKind: '类型', qsOrigin: '来源', qsSource: '原题（只读，保留原文）', qsCollection: '实际采集题', qsConditions: '适用条件', qsRewrite: '改写说明',
  qsCommon: '共同题', qsSupplementary: '追加题', qsAdd: '添加追加题', qsRemove: '移除', qsNoSource: '新拟题（无原题）', qsMeta: '题集 {id} · v{v} · {status}',
  qsRewriteNeeded: '采集题与原题不同，请填写改写说明。',
  // chat
  chat: '任务对话', chatOpen: '展开任务对话', chatClose: '收起任务对话', chatEmpty: '围绕本任务的资料提问，例如解释报告中的某个结论。',
  chatHint: '对话默认只解释本任务资料，不会重跑步骤、改输入或改模板；需要重跑请使用步骤中的运行按钮。',
  chatPlaceholder: '输入问题…', chatSend: '发送', chatSending: '发送中…', chatArtifact: '关联文件（可选）', chatArtifactNone: '不指定文件',
  chatWaiting: '正在生成回复…', chatBusy: '任务正在运行，结束后才能对话。', chatUncertain: '上次发送的结果未知，没有自动重试；已刷新任务。若未出现你的消息，可再次发送（使用同一请求标识）。',
  you: '你', assistant: '助手',
  conflict: '任务已在别处更新（修订冲突），已载入最新状态；你的输入仍保留，请核对后重新操作。',
  busyConflict: '任务正在运行，修改被拒绝；已刷新状态。',
  notFound: '任务不存在或已不可访问。',
  templateMissing: '后端没有返回此任务使用的模板版本，无法展示输入角色与运行控件。', templatesFailed: '模板与执行环境读取失败，上传与运行暂不可用：',
  filesView: '全部文件与历史', runSelection: '模型：{label}', runElapsed: '耗时 {t}', runOutputs: '产出 {n} 个文件', stageOf: '第 {n} 步',
  questionSetForCollector: '交给外部采集工具的题集（任务内文件，无需重新上传）：', reportHistory: '报告版本（新运行生成新报告，旧版本保留）',
  // results collapse (select stage only)
  resultsExpand: '展开本阶段成果', resultsCollapse: '收起本阶段成果', resultsCount: '{n} 个文件',
  // Top5 copy
  qsCopyTop5: '复制Top5问题', qsCopyHelp: '复制当前编辑器中来源为 top5 的“实际采集题”（含尚未保存的修改），按显示顺序一行一题；不含原题与来源信息、适用条件、改写说明，也不含 core / additional 等非 Top5 题。复制不会保存或冻结题集。',
  qsCopyOk: '已复制 {n} 条 Top5 采集题（当前编辑内容；题集未因此保存或冻结）。', qsCopyFailed: '复制失败：浏览器未允许写入剪贴板（HTTP 页面可能受限）。请手动选中各条“实际采集题”复制。',
  qsCopyEmpty: '当前编辑器中没有来源为 top5 的采集题，无可复制内容。',
  qsExpired: '题集文件 {name} v{v} 已满72小时过期，正文已删除，不能载入、编辑或复制；历史记录仍保留其标识 {id}。',
  // retention (72h per attachment)
  artifactExpired: '已过期', artifactExpiresAt: '保留至 {time}', artifactExpiredAt: '已于 {time} 过期清除',
  artifactExpiredBody: '该文件已满72小时，正文已删除，不能预览、下载或作为输入；文件名与标识保留用于追溯。',
  inputExpired: '当前绑定文件已过期，正文已删除；请重新上传，或切换到未过期的版本（系统不会自动替换）。', inputExpiredOption: '（已过期）',
  inputMissingRef: '绑定的文件 {id} 不在任务文件列表中。',
  runExpiredInputs: '以下输入已过期，不能运行：{names}。请重新上传或切换绑定；旧版本不会被自动替换。', chatArtifactExpired: '（已过期，不可选）',
  runExpiredQuestionSet: '绑定的题集 {name} v{v}（{id}）已满72小时过期，正文已删除，报告不能运行。可明确解除该绑定：只清除绑定指针，原文件记录、运行与对话历史保留，已有报告标为需重跑；不会调用模型或自动开始运行。解除后的报告不会因此被视为严格共同题可比。',
  qsUnlink: '解除过期题集绑定',
  // timeline
  timeline: '任务时间线', timelineEmpty: '尚无记录。上传文件、保存题集、执行步骤或提问后按发生顺序显示。', timelineLoading: '正在读取历史记录…',
  timelineMore: '历史较长，正在继续分批读取…', timelineReadFailed: '时间线读取失败：', timelineInputs: '输入', timelineFiles: '文件',
  directive: '执行指令', msgStreaming: '生成中…', msgStatus_failed: '已失败（保留已生成的部分）', msgStatus_cancelled: '已停止（保留已生成的部分）', msgStatus_interrupted: '已中断（保留已生成的部分）',
  eventKind_input: '输入', eventKind_status: '状态', eventKind_progress: '进度', eventKind_output: '成果', eventKind_error: '错误', eventKind_message: '消息',
  // compact process detail + follow-the-latest (right panel)
  processTitle: '执行过程', processRecords: '{n} 条记录', processModelRequests: '模型请求 {n} 次', processLive: '进行中',
  processExpand: '展开执行过程明细', processCollapse: '收起执行过程明细',
  publicPending: '尚未收到新的 Agent 公开回复正文；上方是实际执行记录（不含内部思考），公开回复产生后会在此逐步显示。',
  followLatest: '回到最新', followUnseen: '有新内容',
} as const

export type WorkflowTextKey = keyof typeof TEXT

export function wt(key: WorkflowTextKey, params?: Record<string, string | number>): string {
  const template: string = TEXT[key]
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (params[name] === undefined ? match : String(params[name])))
}

export const taskStatusText = (status: WorkflowTaskStatus): string => wt(`status_${status}`)
export const stepStatusText = (status: WorkflowStepStatus): string => wt(`stepStatus_${status}`)
export const runStatusText = (status: WorkflowRunStatus): string => wt(`runStatus_${status}`)
/** ready / invalid keep their protocol word (existing UI); expired gets an explicit Chinese label. */
export const artifactStatusText = (status: WorkflowArtifactStatus): string => (status === 'expired' ? wt('artifactExpired') : status)

export function stepTone(status: WorkflowStepStatus | WorkflowRunStatus | WorkflowArtifactStatus): string {
  if (status === 'completed' || status === 'ready') return 'ok'
  if (status === 'running' || status === 'accepted') return 'info'
  if (status === 'failed' || status === 'invalid' || status === 'interrupted') return 'bad'
  if (status === 'waiting' || status === 'stale' || status === 'cancelled' || status === 'expired') return 'warn'
  return ''
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}

export function formatTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m${String(seconds % 60).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`
}

const CODE_TEXT: Record<string, string> = {
  workflowNotFound: '任务或文件不存在',
  workflowConflict: '修订冲突',
  workflowBusy: '任务正在运行',
  workflowInputRequired: '缺少必需输入',
  workflowInvalidInput: '输入无效',
  workflowRunnerUnavailable: '执行环境不可用',
  workflowOutputInvalid: '输出校验未通过',
  workflowExecutionFailed: '执行失败',
  workflowCancelled: '已取消',
  workflowArtifactExpired: '文件已过期（满72小时，正文已删除）',
}

/** Run/step error code + the backend's already-sanitized message. */
export const codeText = (code: string, message: string): string => `${CODE_TEXT[code] ?? code}${message ? `：${message}` : ''}`

/** True when a write's outcome is unknown (the request may or may not have reached the backend). */
export const isUncertain = (caught: unknown): boolean => caught instanceof ApiError && (caught.kind === 'network' || caught.kind === 'timeout')
export const isAbort = (caught: unknown): boolean => caught instanceof ApiError && caught.kind === 'aborted'
export const isConflictError = (caught: unknown): boolean => caught instanceof ApiError && caught.status === 409

/**
 * User-facing failure text. The backend envelope (`title` = stable code, `detail` = sanitized message) is decoded by http.ts into
 * ApiError.code / ApiError.detail; transport internals and file contents are never echoed.
 */
export function describeWorkflowError(caught: unknown): string {
  if (!(caught instanceof ApiError)) return '发生未知错误。'
  switch (caught.kind) {
    case 'aborted': return ''
    case 'network': return '网络连接失败。'
    case 'timeout': return '请求超时。'
    case 'invalid': return '服务返回的数据不符合约定，已拒绝展示。'
    case 'unavailable':
    case 'http': {
      if (caught.code === LOGIN_REQUIRED || caught.status === 401) return '登录已失效，请重新登录。'
      const label = caught.code ? (CODE_TEXT[caught.code] ?? caught.code) : `HTTP ${caught.status ?? ''}`.trim()
      return caught.detail ? `${label}：${caught.detail}` : label
    }
  }
}
