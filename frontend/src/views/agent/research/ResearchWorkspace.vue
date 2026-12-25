<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import SessionControl from '../../../components/auth/SessionControl.vue'
import { planWorkbenchReturn, WORKBENCH_PATH } from '../agentWorkspace'
import ResearchConfirmCard from './ResearchConfirmCard.vue'
import ResearchReport from './ResearchReport.vue'
import {
  resolveEvidenceDisplay,
  useResearchAgent,
  type ResearchDraftPatch,
  type ResearchEntry,
  type ResearchMessage,
  type ResearchQuestionOption,
  type ResearchSegment,
  type ResearchState,
} from './useResearchAgent'
import './research.css'

const props = defineProps<{
  entry: ResearchEntry
}>()

const router = useRouter()
const agent = useResearchAgent(props.entry)
const {
  sessions,
  sessionsLoading,
  sessionsError,
  currentSession,
  sessionLoading,
  sessionError,
  creating,
  sending,
  stopping,
  pending,
  pendingUserMessage,
  streamDisconnected,
  liveDelta,
  actionError,
  isRunning,
  listSessions,
  createSession,
  openSession,
  sendMessage,
  editDraft,
  confirmRun,
  stopRun,
  reconnectStream,
} = agent

const composerInput = ref('')
const composerEl = ref<HTMLTextAreaElement | null>(null)
const chatScrollEl = ref<HTMLElement | null>(null)
const isComposing = ref(false)
const mobileSidebarOpen = ref(false)
const activePane = ref<'chat' | 'report'>('report')

const isCategory = computed(() => props.entry === 'category')
const pageTitle = computed(() => (isCategory.value ? '类目市场调研' : '指定产品调研'))
const hasReport = computed(() => currentSession.value?.report != null)
const canSend = computed(() => composerInput.value.trim() !== '' && !pending.value && !isRunning.value)

const displayedMessages = computed<ResearchMessage[]>(() => {
  const base = currentSession.value?.messages ?? []
  const optimistic = pendingUserMessage.value
  if (!optimistic) return base
  const optText =
    optimistic.segments[0] && 'text' in optimistic.segments[0] ? optimistic.segments[0].text : ''
  const last = base[base.length - 1]
  const lastText =
    last?.role === 'user' && last.segments[0] && 'text' in last.segments[0]
      ? last.segments[0].text
      : ''
  if (last?.role === 'user' && lastText === optText) return base
  return [...base, optimistic]
})

const showEmptyState = computed(() => {
  if (displayedMessages.value.length > 0) return false
  const s = currentSession.value
  if (!s) return true
  return (
    s.messages.length === 0 &&
    s.state !== 'clarifying' &&
    s.state !== 'draft' &&
    s.state !== 'running' &&
    s.report === null
  )
})

const showConfirmCard = computed(() => {
  const st = currentSession.value?.state
  return (
    st === 'draft' ||
    st === 'blocked' ||
    st === 'stopped' ||
    st === 'interrupted' ||
    st === 'failed'
  )
})

const STATE_LABELS: Record<ResearchState, string> = {
  clarifying: '待补充',
  draft: '待确认',
  queued: '排队中',
  running: '生成中',
  reported: '已生成报告',
  blocked: '需处理缺口',
  stopped: '已停止',
  interrupted: '已中断',
  failed: '执行失败',
}

const EXAMPLE_PROMPTS = computed<ReadonlyArray<{ title: string; text: string }>>(() =>
  isCategory.value
    ? [
        {
          title: '类目结构与近一年变化',
          text: '帮我调研英国站 Garden Hoses 类目的市场结构和近一年变化',
        },
        {
          title: '新品进入与头部格局',
          text: '分析英国站 Garden Hoses 类目各细分类型的新品进入机会和头部竞争格局',
        },
        {
          title: '价格带与变体特征',
          text: '按标准深度调研英国站 Garden Hoses 类目，重点看价格带分布和主流变体特征',
        },
      ]
    : [
        {
          title: '对比规格与改进方向',
          text: '帮我调研英国站伸缩水管，对比主流长度规格并给出改进方向',
        },
        {
          title: '低星痛点与主推配置',
          text: '调研英国站伸缩水管，重点拆解低星评论里的核心痛点和主推配置',
        },
        {
          title: '竞争格局与定位建议',
          text: '按标准深度调研英国站伸缩水管，分析子体表现、竞争格局和产品定位建议',
        },
      ],
)

function scrollChatToBottom(): void {
  void nextTick(() => {
    const el = chatScrollEl.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

watch(hasReport, (next, prev) => {
  if (next && !prev) activePane.value = 'report'
})

watch(
  () => [displayedMessages.value.length, sending.value],
  () => {
    scrollChatToBottom()
  },
)

onMounted(() => {
  void listSessions()
})

function returnToWorkbench(): void {
  const prev = router.options.history.state?.back
  if (planWorkbenchReturn(prev).kind === 'back') router.back()
  else void router.push(WORKBENCH_PATH)
}

function fillExample(text: string): void {
  composerInput.value = text
  void nextTick(() => composerEl.value?.focus())
}

async function handleCreate(): Promise<void> {
  mobileSidebarOpen.value = false
  await createSession()
  void nextTick(() => composerEl.value?.focus())
}

async function handleSelectSession(id: string): Promise<void> {
  mobileSidebarOpen.value = false
  await openSession(id)
}

async function handleSend(): Promise<void> {
  if (!canSend.value) return
  const text = composerInput.value.trim()
  const res = await sendMessage(text)
  if (res) composerInput.value = ''
}

function onComposerKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isComposing.value && e.keyCode !== 229) {
    e.preventDefault()
    void handleSend()
  }
}

function handleClarifyOption(opt: ResearchQuestionOption): void {
  const q = currentSession.value?.question
  if (!q || pending.value || isRunning.value) return
  let patch: ResearchDraftPatch
  if (q.kind === 'market') {
    patch = isCategory.value ? { market: opt.value, node: null } : { market: opt.value }
  } else if (q.kind === 'node') {
    patch = { node: { id: opt.value, path: opt.path || opt.label } }
  } else {
    patch = isCategory.value ? { object: opt.value, node: null } : { object: opt.value }
  }
  void editDraft(patch)
}

function handleDraftEdit(patch: ResearchDraftPatch): void {
  void editDraft(patch)
}

function handleConfirm(useExistingOnly: boolean): void {
  void confirmRun(useExistingOnly)
}

interface MessageLine {
  isBullet: boolean
  segments: ResearchSegment[]
}

function isColonLabel(seg: ResearchSegment | undefined): seg is { text: string } {
  return (
    !!seg &&
    typeof seg === 'object' &&
    'text' in seg &&
    typeof seg.text === 'string' &&
    /[:：]\s*$/.test(seg.text)
  )
}

function isEvidenceSeg(seg: ResearchSegment | undefined): seg is { evidenceId: string } {
  return (
    !!seg &&
    typeof seg === 'object' &&
    'evidenceId' in seg &&
    typeof seg.evidenceId === 'string'
  )
}

function splitMessageLines(segments: readonly ResearchSegment[]): MessageLine[] {
  if (!Array.isArray(segments) || segments.length === 0) return []
  const rawLines: ResearchSegment[][] = [[]]
  for (const seg of segments) {
    if (seg && typeof seg === 'object' && 'text' in seg && typeof seg.text === 'string') {
      const parts: string[] = seg.text.split(/\r?\n/)
      parts.forEach((part: string, idx: number) => {
        if (idx > 0) rawLines.push([])
        if (part !== '') rawLines[rawLines.length - 1]!.push({ text: part })
      })
    } else {
      rawLines[rawLines.length - 1]!.push(seg)
    }
  }
  const result: MessageLine[] = []
  for (const line of rawLines) {
    const cleaned = line.filter(
      (s) => !(s && 'text' in s && typeof s.text === 'string' && s.text.trim() === '' && line.length === 1),
    )
    if (cleaned.length === 0) continue

    let buf: ResearchSegment[] = []
    const flushBuf = (): void => {
      const nonEmpty = buf.filter(
        (s) => !(s && 'text' in s && typeof s.text === 'string' && s.text.trim() === '' && buf.length === 1),
      )
      if (nonEmpty.length === 0) {
        buf = []
        return
      }
      let isBullet = false
      const first = nonEmpty[0]
      if (first && 'text' in first && typeof first.text === 'string') {
        const m = /^\s*(?:[-•*]|\d+[.、)])\s+(.*)$/.exec(first.text)
        if (m) {
          isBullet = true
          nonEmpty[0] = { text: m[1] ?? '' }
        }
      }
      result.push({ isBullet, segments: nonEmpty })
      buf = []
    }

    for (let i = 0; i < cleaned.length; i++) {
      const cur = cleaned[i]
      const next = cleaned[i + 1]
      if (isColonLabel(cur) && isEvidenceSeg(next)) {
        flushBuf()
        const label = cur.text.trim().replace(/^\s*(?:[-•*]|\d+[.、)])\s+/, '')
        result.push({ isBullet: true, segments: [{ text: label }, next] })
        i += 1
        continue
      }
      if (cur && 'text' in cur && typeof cur.text === 'string' && /^[\s,，;；、]+$/.test(cur.text)) {
        if (buf.length === 0 && isColonLabel(next) && isEvidenceSeg(cleaned[i + 2])) {
          continue
        }
      }
      buf.push(cur!)
    }
    flushBuf()
  }
  return result
}

function renderSegmentText(seg: ResearchSegment, msg: ResearchMessage): string {
  if (!seg || typeof seg !== 'object') return '未知'
  if ('text' in seg && typeof seg.text === 'string') return seg.text
  if ('evidenceId' in seg && typeof seg.evidenceId === 'string') {
    if (msg.evidence && Object.prototype.hasOwnProperty.call(msg.evidence, seg.evidenceId)) {
      return resolveEvidenceDisplay(msg.evidence, seg.evidenceId).text
    }
    return resolveEvidenceDisplay(currentSession.value?.report?.evidence, seg.evidenceId).text
  }
  return '未知'
}
</script>

<template>
  <div class="ra-page" :data-research-entry="entry">
    <header class="ra-topbar">
      <button
        type="button"
        class="ra-menu-toggle"
        aria-label="打开历史调研列表"
        :aria-expanded="mobileSidebarOpen ? 'true' : 'false'"
        @click="mobileSidebarOpen = !mobileSidebarOpen"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      <a
        :href="WORKBENCH_PATH"
        class="ra-btn ra-btn--icon-mobile"
        data-agent="return-workbench"
        aria-label="返回工作台"
        @click.prevent="returnToWorkbench"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        <span class="ra-hide-mobile">返回工作台</span>
      </a>

      <h1 class="ra-topbar__title">{{ pageTitle }}</h1>

      <div class="ra-topbar__spacer"></div>

      <button
        type="button"
        class="ra-btn ra-btn--icon-mobile"
        aria-label="新建调研"
        :disabled="creating"
        @click="handleCreate"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span class="ra-hide-mobile">新建调研</span>
      </button>

      <SessionControl />
    </header>

    <div class="ra-body">
      <div
        v-if="mobileSidebarOpen"
        class="ra-backdrop"
        aria-hidden="true"
        @click="mobileSidebarOpen = false"
      ></div>

      <aside class="ra-sidebar" :class="{ 'is-open': mobileSidebarOpen }" aria-label="历史调研">
        <div class="ra-sidebar__head">
          <strong class="ra-sidebar__title">历史调研</strong>
          <button
            type="button"
            class="ra-btn ra-btn--sm"
            :disabled="sessionsLoading"
            @click="listSessions"
          >
            刷新
          </button>
        </div>

        <div v-if="sessionsError" class="ra-alert ra-alert--danger" role="alert">
          <span>{{ sessionsError }}</span>
        </div>

        <div v-if="sessionsLoading && sessions.length === 0" class="ra-sidebar__empty">
          正在加载历史记录…
        </div>
        <div v-else-if="sessions.length === 0" class="ra-sidebar__empty">
          暂无历史调研，可直接在右侧输入需求开始。
        </div>
        <ul v-else class="ra-history-list">
          <li v-for="item in sessions" :key="item.id">
            <button
              type="button"
              class="ra-history-item"
              :class="{ 'is-active': currentSession?.id === item.id }"
              @click="handleSelectSession(item.id)"
            >
              <span class="ra-history-item__title">{{ item.title || '未命名调研' }}</span>
              <span class="ra-history-item__state">{{ STATE_LABELS[item.state] ?? item.state }}</span>
            </button>
          </li>
        </ul>
      </aside>

      <main class="ra-main">
        <div v-if="hasReport" class="ra-mob-switch" role="tablist" aria-label="切换对话与报告视图">
          <button
            type="button"
            role="tab"
            class="ra-btn"
            :class="{ 'ra-btn--primary': activePane === 'chat' }"
            :aria-selected="activePane === 'chat'"
            @click="activePane = 'chat'"
          >
            对话与追问
          </button>
          <button
            type="button"
            role="tab"
            class="ra-btn"
            :class="{ 'ra-btn--primary': activePane === 'report' }"
            :aria-selected="activePane === 'report'"
            @click="activePane = 'report'"
          >
            调研报告
          </button>
        </div>

        <div class="ra-split" :class="{ 'is-has-report': hasReport }" :data-pane="activePane">
          <section class="ra-chat-pane" aria-label="调研对话区">
            <div ref="chatScrollEl" class="ra-chat-scroll">
              <div v-if="sessionLoading" class="ra-status-note">正在加载调研会话…</div>
              <div v-if="sessionError" class="ra-alert ra-alert--danger" role="alert">
                <span>{{ sessionError }}</span>
              </div>

              <!-- Empty State -->
              <div v-if="showEmptyState" class="ra-empty">
                <h2 class="ra-empty__title">{{ pageTitle }}</h2>
                <p class="ra-empty__desc">
                  {{
                    isCategory
                      ? '输入站点与类目方向，先核对调研范围与已有数据覆盖情况，再确认生成类目市场报告。'
                      : '输入站点与目标产品，先核对规格、排除项与已有数据覆盖情况，再确认生成指定产品报告。'
                  }}
                </p>
                <div class="ra-starter-grid">
                  <button
                    v-for="(ex, idx) in EXAMPLE_PROMPTS"
                    :key="idx"
                    type="button"
                    class="ra-starter"
                    @click="fillExample(ex.text)"
                  >
                    <strong class="ra-starter__title">{{ ex.title }}</strong>
                    <span class="ra-starter__text">{{ ex.text }}</span>
                  </button>
                </div>
              </div>

              <!-- Messages -->
              <div v-if="displayedMessages.length > 0" class="ra-messages">
                <div
                  v-for="msg in displayedMessages"
                  :key="msg.id"
                  class="ra-msg"
                  :class="msg.role === 'user' ? 'ra-msg--user' : 'ra-msg--bot'"
                >
                  <div class="ra-bubble" :class="msg.role === 'user' ? 'ra-bubble--user' : 'ra-bubble--bot'">
                    <template v-if="msg.role === 'user'">
                      <template v-for="(seg, sIdx) in msg.segments" :key="sIdx">
                        <span v-if="seg && typeof seg === 'object' && 'text' in seg && typeof seg.text === 'string'">{{ seg.text }}</span>
                        <span v-else class="ra-evi-inline ra-num">{{ renderSegmentText(seg, msg) }}</span>
                      </template>
                    </template>
                    <div v-else class="ra-msg-lines">
                      <p
                        v-for="(line, lIdx) in splitMessageLines(msg.segments)"
                        :key="lIdx"
                        class="ra-msg-line"
                        :class="{ 'ra-msg-line--bullet': line.isBullet }"
                      >
                        <template v-for="(seg, sIdx) in line.segments" :key="sIdx">
                          <span v-if="seg && typeof seg === 'object' && 'text' in seg && typeof seg.text === 'string'">{{ seg.text }}</span>
                          <span v-else class="ra-evi-inline ra-num">{{ renderSegmentText(seg, msg) }}</span>
                        </template>
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Clarification Options -->
              <section
                v-if="currentSession?.state === 'clarifying' && currentSession.question"
                class="ra-clarify-card"
                role="region"
                aria-label="需要补充确认"
              >
                <p class="ra-clarify-card__q">{{ currentSession.question.text }}</p>
                <div class="ra-choice-stack">
                  <button
                    v-for="(opt, idx) in currentSession.question.options"
                    :key="`${opt.value}-${idx}`"
                    type="button"
                    class="ra-choice-card"
                    :disabled="pending || isRunning"
                    @click="handleClarifyOption(opt)"
                  >
                    <span class="ra-choice-card__label">{{ opt.label }}</span>
                    <span v-if="opt.path && opt.path !== opt.label" class="ra-choice-card__path">{{ opt.path }}</span>
                  </button>
                </div>
              </section>

              <!-- Confirmation Card -->
              <ResearchConfirmCard
                v-if="currentSession && showConfirmCard"
                :session="currentSession"
                :pending="pending"
                @edit="handleDraftEdit"
                @confirm="handleConfirm"
              />

              <!-- Sending State -->
              <section
                v-if="sending"
                class="ra-run-card"
                role="status"
                aria-live="polite"
              >
                <div class="ra-run-card__head">
                  <strong class="ra-run-card__title">正在理解你的需求…</strong>
                  <div class="ra-run-card__actions">
                    <button
                      type="button"
                      class="ra-btn ra-btn--sm"
                      :disabled="stopping"
                      @click="stopRun"
                    >
                      {{ stopping ? '正在停止…' : '停止' }}
                    </button>
                  </div>
                </div>
              </section>

              <!-- Running State -->
              <section
                v-if="currentSession?.state === 'running'"
                class="ra-run-card"
                role="status"
                aria-live="polite"
              >
                <div class="ra-run-card__head">
                  <strong class="ra-run-card__title">正在生成调研报告…</strong>
                  <div class="ra-run-card__actions">
                    <button
                      v-if="streamDisconnected"
                      type="button"
                      class="ra-btn ra-btn--sm"
                      @click="reconnectStream"
                    >
                      重新连接
                    </button>
                    <button
                      type="button"
                      class="ra-btn ra-btn--sm"
                      :disabled="stopping"
                      @click="stopRun"
                    >
                      {{ stopping ? '正在停止…' : '停止生成' }}
                    </button>
                  </div>
                </div>
                <p v-if="liveDelta" class="ra-run-card__delta">{{ liveDelta }}</p>
              </section>

              <!-- Blocked / Stopped / Interrupted / Failed States -->
              <div
                v-if="currentSession?.state === 'blocked'"
                class="ra-alert ra-alert--warn"
                role="status"
              >
                <span>
                  {{ currentSession.error?.message || '当前范围暂无可用已有数据，无法生成报告，请在上方修改调研范围后再试。' }}
                </span>
              </div>

              <div
                v-if="currentSession?.state === 'stopped'"
                class="ra-alert"
                role="status"
              >
                <span>已停止本次调研，你可以修改范围或点击「重新生成报告」。</span>
              </div>

              <div
                v-if="currentSession?.state === 'interrupted'"
                class="ra-alert ra-alert--warn"
                role="status"
              >
                <span>调研过程中断，已保留当前范围，你可以修改范围或点击「重新生成报告」。</span>
              </div>

              <div
                v-if="currentSession?.state === 'failed'"
                class="ra-alert ra-alert--danger"
                role="alert"
              >
                <span>{{ currentSession.error?.message || '本次调研执行失败，你可以修改范围或点击「重新生成报告」。' }}</span>
              </div>
            </div>

            <!-- Composer (Always Usable for Follow-ups) -->
            <form class="ra-composer" @submit.prevent="handleSend">
              <div v-if="actionError" class="ra-alert ra-alert--danger ra-composer__error" role="alert">
                <span>{{ actionError }}</span>
              </div>
              <div class="ra-composer__row">
                <textarea
                  ref="composerEl"
                  v-model="composerInput"
                  class="ra-textarea"
                  rows="2"
                  :placeholder="
                    hasReport
                      ? '输入追问或修改调研范围（Enter 发送，Shift+Enter 换行）'
                      : '输入调研需求或修改意见（Enter 发送，Shift+Enter 换行）'
                  "
                  @compositionstart="isComposing = true"
                  @compositionend="isComposing = false"
                  @keydown="onComposerKeydown"
                ></textarea>
                <button
                  v-if="isRunning || sending"
                  type="button"
                  class="ra-btn"
                  :disabled="stopping"
                  @click="stopRun"
                >
                  {{ stopping ? '停止中' : '停止' }}
                </button>
                <button
                  type="submit"
                  class="ra-btn ra-btn--primary"
                  :disabled="!canSend"
                >
                  {{ sending ? '发送中…' : '发送' }}
                </button>
              </div>
            </form>
          </section>

          <section v-if="hasReport && currentSession?.report" class="ra-report-pane" aria-label="调研报告区">
            <ResearchReport :report="currentSession.report" :entry="entry" />
          </section>
        </div>
      </main>
    </div>
  </div>
</template>
