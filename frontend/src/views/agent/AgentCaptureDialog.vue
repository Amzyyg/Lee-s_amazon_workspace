<script setup lang="ts">
// Normal-chat "save as Skill / card / memory" (Skill-centric API §5). Opened only by an explicit user action on selected messages.
// The user reviews or edits the form (optionally asking AI for a candidate after an explicit cost confirmation), then saves ONE draft
// through POST /assets/drafts. Nothing is published, enabled, activated or learned automatically.
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { generateAgentDraft } from '../../api/agent'
import { saveAssetDraft } from '../../api/agentAssets'
import type { Conversation, Selection } from '../../types/agent'
import type { AssetCandidate, DraftSaveResult, ProductCardWrite } from '../../types/agentAssets'
import { applyFileCandidate, cardPayload, cardWrite, emptyCard } from './agentAssets'
import { assetError } from './agentAssetUi'
import { captureCardForm, captureExcerpt, captureIssues, captureMemoryForm, capturedMessages, capturePayload, captureSkillForm, type CaptureMemoryForm, type CaptureSkillForm, type CaptureTarget } from './agentCapture'
import { libraryScopeOf, libraryScopeText } from './agentLibrary'
import AgentAssetAuthoring from './AgentAssetAuthoring.vue'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentFormField from './AgentFormField.vue'
import AgentNextIcon from './AgentNextIcon.vue'

const props = defineProps<{ open: boolean; target: CaptureTarget; session: Conversation | null; messageIds: string[]; selection: Selection | null; model: string; taskIds: string[]; locked: boolean }>()
const emit = defineEmits<{ close: []; saved: [result: DraftSaveResult]; busy: [value: boolean]; openDraft: [result: DraftSaveResult] }>()

const skill = reactive<CaptureSkillForm>({ id: '', title: '', source: '', files: {} })
const card = reactive<ProductCardWrite>(emptyCard())
const memory = reactive<CaptureMemoryForm>(captureMemoryForm('', ''))
const skillPath = ref('SKILL.md'), confirmed = ref(false), saving = ref(false), aiBusy = ref(false), error = ref(''), saved = shallowRef<DraftSaveResult | null>(null)
const memoryAi = reactive({ open: false, request: '', confirmed: false, busy: false, error: '', reply: '' })
const memoryCandidate = shallowRef<{ title: string; summary: string; content: string; source: string } | null>(null)
let controller: AbortController | null = null

const picked = computed(() => capturedMessages(props.session?.messages ?? [], props.messageIds))
const excerpt = computed(() => captureExcerpt(picked.value))
const businessScope = computed(() => (props.session && props.session.state === 'idle' ? libraryScopeOf(props.session.businessScope ?? null) : null))
const form = computed(() => (props.target === 'skill' ? skill : props.target === 'card' ? card : memory))
const issues = computed(() => [...captureIssues(props.target, form.value), ...(props.target === 'memory' && memory.scopeMode === 'business' && !businessScope.value ? ['当前会话没有可用的业务范围（或会话正在运行），只能保存为工作区记忆。'] : [])])
const busy = computed(() => saving.value || aiBusy.value || memoryAi.busy)
const titleText = computed(() => ({ skill: '保存为 Skill 草稿', card: '保存为产品卡片草稿', memory: '保存为长期记忆草稿' })[props.target])
const skillPaths = computed(() => Object.keys(skill.files).sort())
const skillFile = computed({ get: () => skill.files[skillPath.value] ?? '', set: (value: string) => { skill.files = { ...skill.files, [skillPath.value]: value } } })
watch(busy, (value) => emit('busy', value))

/** Every open starts from the CURRENT selection; an earlier unsaved form is not silently reused for different messages. */
function reset(): void {
  controller?.abort(); controller = null
  const first = picked.value.find((message) => message.role === 'user')?.text.trim().split('\n')[0]?.slice(0, 60) ?? ''
  Object.assign(skill, captureSkillForm(first, excerpt.value)); skillPath.value = 'SKILL.md'
  Object.assign(card, captureCardForm(first, excerpt.value))
  Object.assign(memory, captureMemoryForm(first, excerpt.value))
  Object.assign(memoryAi, { open: false, request: '', confirmed: false, busy: false, error: '', reply: '' }); memoryCandidate.value = null
  confirmed.value = false; error.value = ''; saved.value = null; saving.value = false
}
watch(() => [props.open, props.target, props.messageIds.join(',')], ([open]) => { if (open) reset() }, { immediate: true })

function applyAsset(candidate: AssetCandidate): void {
  if (candidate.kind === 'card' && props.target === 'card') Object.assign(card, cardWrite(candidate.card))
  else if (candidate.kind === 'skill' && props.target === 'skill') { try { skill.files = applyFileCandidate(skill.files, candidate) } catch (e) { error.value = assetError(e) } }
  confirmed.value = false
}
/** Memory candidate via the existing text authoring endpoint: only the bounded excerpt is sent, after an explicit cost confirmation. */
async function generateMemory(): Promise<void> {
  const selection = props.selection
  if (props.locked || memoryAi.busy || !memoryAi.confirmed || !selection || !memoryAi.request.trim()) return
  const c = new AbortController(); controller = c; memoryAi.busy = true; memoryAi.error = ''
  try {
    const result = await generateAgentDraft({ target: 'memories', selection: { ...selection }, messages: [{ role: 'user', content: memoryAi.request.trim().slice(0, 6000) }], context: excerpt.value.slice(0, 8000), confirmed: true }, c.signal)
    if (c.signal.aborted) return
    memoryAi.reply = result.reply; memoryCandidate.value = result.candidate ? { title: result.candidate.title, summary: result.candidate.summary, content: result.candidate.content, source: result.candidate.source } : null
    memoryAi.confirmed = false; memoryAi.request = ''
  } catch (e) { if (!c.signal.aborted) memoryAi.error = assetError(e) } finally { if (controller === c) controller = null; memoryAi.busy = false }
}
function applyMemoryCandidate(): void { const value = memoryCandidate.value; if (!value) return; Object.assign(memory, value); memoryCandidate.value = null; confirmed.value = false }

async function save(): Promise<void> {
  const session = props.session
  if (!session || props.locked || busy.value || saved.value || !confirmed.value || issues.value.length) return
  const c = new AbortController(); controller = c; saving.value = true; error.value = ''
  try {
    const request = capturePayload(props.target, form.value, { sessionId: session.id, messageIds: picked.value.map((message) => message.id), taskIds: props.taskIds, ...(props.selection ? { modelId: props.selection.modelId } : {}) }, cardPayload)
    const result = await saveAssetDraft({ ...request, sessionId: session.id, messageIds: picked.value.map((message) => message.id), taskIds: props.taskIds }, c.signal)
    if (c.signal.aborted) return
    saved.value = result; confirmed.value = false; emit('saved', result)
  } catch (e) { if (!c.signal.aborted) error.value = assetError(e) } finally { if (controller === c) controller = null; saving.value = false }
}
onBeforeUnmount(() => { controller?.abort(); emit('busy', false) })
</script>

<template>
  <AgentAssetDialog :open="open" :title="titleText" wide :busy="busy" @close="emit('close')">
    <div class="stack" data-agent="capture-dialog" :data-target="target">
      <p class="fine">来源：已选 {{ picked.length }} 条消息（会话 <code>{{ session?.id.slice(0, 8) ?? '—' }}</code>）。这里只保存一份草稿：不会发布、不会启用、不会确认生效，也不会让 Agent 自动学习。</p>
      <details class="advanced"><summary>查看所选消息摘录（每条最多 1200 字）</summary><div class="advanced-body"><pre class="raw-text">{{ excerpt }}</pre></div></details>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>

      <fieldset v-if="target==='skill'" class="form-fields" :disabled="busy || !!saved" data-agent="capture-skill">
        <div class="row2"><AgentFormField v-slot="{id}" label="Skill ID（小写字母 / 数字 / 连字符）"><input :id="id" v-model="skill.id" class="input mono" maxlength="80" autocomplete="off" spellcheck="false"/></AgentFormField><AgentFormField v-slot="{id}" label="名称"><input :id="id" v-model="skill.title" class="input" maxlength="100"/></AgentFormField></div>
        <AgentFormField v-slot="{id}" label="来源"><input :id="id" v-model="skill.source" class="input" maxlength="300"/></AgentFormField>
        <div class="field"><span class="lb">文件（规范模板；摘录放在 <code>references/</code>，请把有用内容整理进 SKILL.md）</span><div class="seg" role="tablist" aria-label="文件"><button v-for="path in skillPaths" :key="path" type="button" role="tab" :aria-selected="skillPath===path" @click="skillPath=path">{{ path }}</button></div></div>
        <AgentFormField v-slot="{id}" :label="skillPath" :hint="`${skillFile.length} 字`"><textarea :id="id" v-model="skillFile" class="textarea mono" rows="12"/></AgentFormField>
        <p class="fine">保存后可在 Skills 中继续按目录编辑、诊断和发布；固定目录 references / sops / diagrams / scripts 会保留（即使为空）。</p>
      </fieldset>

      <fieldset v-else-if="target==='card'" class="form-fields" :disabled="busy || !!saved" data-agent="capture-card">
        <div class="row2"><AgentFormField v-slot="{id}" label="标题"><input :id="id" v-model="card.title" class="input" maxlength="100"/></AgentFormField><AgentFormField v-slot="{id}" label="市场（可选）"><input :id="id" v-model="card.market" class="input" maxlength="160"/></AgentFormField></div>
        <div class="row2"><AgentFormField v-slot="{id}" label="适用对象"><select :id="id" v-model="card.targetType" class="select"><option value="general">通用</option><option value="category">品类</option><option value="series">系列</option><option value="product">产品</option></select></AgentFormField><AgentFormField v-if="card.targetType!=='general'" v-slot="{id}" label="对象 ID"><input :id="id" v-model="card.targetId" class="input" maxlength="160"/></AgentFormField></div>
        <AgentFormField v-slot="{id}" label="摘要（可选，最多 500 字）"><textarea :id="id" v-model="card.summary" class="textarea" rows="2" maxlength="500"/></AgentFormField>
        <AgentFormField v-slot="{id}" label="正文" :hint="`${card.body.length} / 12000`"><textarea :id="id" v-model="card.body" class="textarea" rows="8" maxlength="12000"/></AgentFormField>
        <div class="row2"><AgentFormField v-slot="{id}" label="有效期开始"><input :id="id" v-model="card.validFrom" class="input" type="date"/></AgentFormField><AgentFormField v-slot="{id}" label="有效期结束"><input :id="id" v-model="card.validTo" class="input" type="date"/></AgentFormField></div>
        <div class="row2"><AgentFormField v-slot="{id}" label="复核提醒（可选）"><input :id="id" v-model="card.reviewAfter" class="input" type="date"/></AgentFormField><AgentFormField v-slot="{id}" label="来源"><input :id="id" v-model="card.source" class="input" maxlength="1000"/></AgentFormField></div>
      </fieldset>

      <fieldset v-else class="form-fields" :disabled="busy || !!saved" data-agent="capture-memory">
        <AgentFormField v-slot="{id}" label="标题"><input :id="id" v-model="memory.title" class="input" maxlength="100"/></AgentFormField>
        <AgentFormField v-slot="{id}" label="内容" :hint="`${memory.content.length} / 8000`"><textarea :id="id" v-model="memory.content" class="textarea" rows="6" maxlength="8000"/></AgentFormField>
        <div class="row2"><AgentFormField v-slot="{id}" label="类型"><select :id="id" v-model="memory.purpose" class="select"><option value="preference">偏好</option><option value="goal">目标（必须填写有效期）</option></select></AgentFormField><AgentFormField v-slot="{id}" label="来源"><input :id="id" v-model="memory.source" class="input" maxlength="300"/></AgentFormField></div>
        <div class="row2"><AgentFormField v-slot="{id}" label="有效期开始"><input :id="id" v-model="memory.validFrom" class="input" type="date"/></AgentFormField><AgentFormField v-slot="{id}" label="有效期结束"><input :id="id" v-model="memory.validTo" class="input" type="date"/></AgentFormField></div>
        <fieldset class="form-fields field"><legend>适用范围</legend><label class="check-row"><input v-model="memory.scopeMode" type="radio" value="workspace"/>工作区（所有会话）</label><label class="check-row"><input v-model="memory.scopeMode" type="radio" value="business" :disabled="!businessScope"/><span v-if="businessScope">本会话业务范围：{{ libraryScopeText(businessScope) }}</span><span v-else>本会话业务范围（当前不可用：未绑定范围或会话正在运行）</span></label></fieldset>
        <AgentFormField v-slot="{id}" label="摘要（可选）"><input :id="id" v-model="memory.summary" class="input" maxlength="300"/></AgentFormField>
      </fieldset>

      <details class="advanced" data-agent="capture-ai"><summary><AgentNextIcon name="spark" class="sm"/> AI 生成候选（可选，需确认费用）</summary><div class="advanced-body stack">
        <AgentAssetAuthoring v-if="target!=='memory' && session" :target="target" :identity="`capture:${session.id}:${target}:${messageIds.join(',')}`" :current="target==='skill' ? skill.files : card" :selection="selection" :model="model" :session-id="session.id" :task-ids="taskIds" :message-ids="messageIds" :locked="locked || saving || !!saved" @busy="aiBusy=$event" @apply="applyAsset"/>
        <template v-else-if="target==='memory'">
          <p class="fine">只把上方摘录（最多 8000 字）发给当前模型生成记忆候选；不会扫描整个会话。模型 · {{ model || '—' }}</p>
          <AgentFormField v-slot="{id}" label="你希望记住什么"><textarea :id="id" v-model="memoryAi.request" class="textarea" rows="2" maxlength="6000" :disabled="memoryAi.busy || !!saved"/></AgentFormField>
          <label class="check-row"><input v-model="memoryAi.confirmed" type="checkbox" :disabled="memoryAi.busy || !!saved"/>我确认本次会调用模型并可能产生费用</label>
          <div class="actions"><button type="button" class="btn sm" :disabled="locked || memoryAi.busy || !memoryAi.confirmed || !selection || !memoryAi.request.trim() || !!saved" :aria-busy="memoryAi.busy" @click="generateMemory">{{ memoryAi.busy ? '生成中…' : '生成候选' }}</button></div>
          <p v-if="memoryAi.error" class="error-text" role="alert">{{ memoryAi.error }}</p><p v-if="memoryAi.reply" class="fine preserve-text">{{ memoryAi.reply }}</p>
          <div v-if="memoryCandidate" class="card stack"><b>{{ memoryCandidate.title }}</b><p class="preserve-text fine">{{ memoryCandidate.content }}</p><div class="actions"><button type="button" class="btn sm primary" @click="applyMemoryCandidate">填入表单（仍需审阅保存）</button></div></div>
        </template>
      </div></details>

      <ul v-if="issues.length && !saved" class="issue-list" data-agent="capture-issues"><li v-for="issue in issues" :key="issue">{{ issue }}</li></ul>
      <div v-if="saved" class="banner info" role="status" data-agent="capture-saved"><AgentNextIcon name="check"/><span>已保存草稿（未发布、未启用）：{{ saved.target==='skill' ? `Skill ${saved.resource.id} 草稿 r${saved.resource.version}` : saved.target==='card' ? `产品卡片 ${saved.resource.title} v${saved.resource.version}` : `长期记忆 ${saved.resource.title} v${saved.resource.version}` }}。请到对应页面继续审阅、发布或确认。</span></div>
      <label v-else class="check-row" data-agent="capture-confirm"><input v-model="confirmed" type="checkbox" :disabled="busy || issues.length>0"/>我已审阅以上内容，保存为一份草稿（不发布、不启用）</label>
    </div>
    <template #footer><button type="button" class="btn" :disabled="busy" @click="emit('close')">{{ saved ? '关闭' : '取消' }}</button><span class="spacer"/><button v-if="saved" type="button" class="btn primary" data-agent="capture-open-draft" @click="emit('openDraft',saved)">打开草稿</button><button v-else type="button" class="btn primary" data-agent="capture-save" :disabled="locked || busy || !confirmed || issues.length>0 || !session" :aria-busy="saving" @click="save">{{ saving ? '保存中…' : '保存草稿' }}</button></template>
  </AgentAssetDialog>
</template>
