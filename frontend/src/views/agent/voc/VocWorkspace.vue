<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import SessionControl from '../../../components/auth/SessionControl.vue'
import { planWorkbenchReturn, WORKBENCH_PATH } from '../agentWorkspace'
import VocReport from './VocReport.vue'
import {
  useVocAgent,
  type MarketCoverage,
  type SessionSummary,
  type Variant,
  type VocState,
} from './useVocAgent'
import './voc.css'

const router = useRouter()
const agent = useVocAgent()
const {
  sessions,
  sessionsLoading,
  sessionsError,
  currentSession,
  sessionLoading,
  sessionError,
  creating,
  editing,
  confirming,
  stopping,
  pending,
  streamDisconnected,
  actionError,
  isRunning,
  listSessions,
  createSession,
  openSession,
  editSession,
  confirmRun,
  stopRun,
  reconnectStream,
  resetToStart,
} = agent

const MARKET_OPTIONS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'DE', label: 'DE（德国）' },
  { code: 'FR', label: 'FR（法国）' },
  { code: 'IT', label: 'IT（意大利）' },
  { code: 'ES', label: 'ES（西班牙）' },
  { code: 'NL', label: 'NL（荷兰）' },
  { code: 'BE', label: 'BE（比利时）' },
  { code: 'SE', label: 'SE（瑞典）' },
  { code: 'PL', label: 'PL（波兰）' },
  { code: 'IE', label: 'IE（爱尔兰）' },
  { code: 'UK', label: 'UK（英国）' },
  { code: 'US', label: 'US（美国）' },
  { code: 'CA', label: 'CA（加拿大）' },
  { code: 'JP', label: 'JP（日本）' },
  { code: 'AU', label: 'AU（澳大利亚）' },
]

const STATE_LABELS: Record<VocState, string> = {
  clarifying: '待选变体',
  draft: '待确认',
  queued: '排队中',
  running: '分析中',
  reported: '已出报告',
  blocked: '无可用文字',
  stopped: '已停止',
  interrupted: '已中断',
  failed: '分析失败',
}

function formatYmd(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function defaultTrailingYear(): { from: string; to: string } {
  const to = new Date()
  const from = new Date(to.getTime() - 364 * 24 * 60 * 60 * 1000)
  return { from: formatYmd(from), to: formatYmd(to) }
}

const initRange = defaultTrailingYear()
const formInput = ref('')
const formMarket = ref('DE')
const formFrom = ref(initRange.from)
const formTo = ref(initRange.to)
const useDefaultYear = ref(true)
const editingRange = ref(false)
const selectedVariantSku = ref('')
const mobileSidebarOpen = ref(false)

const isProductNotFound = computed(() => {
  const s = currentSession.value
  if (!s) return false
  return (
    (s.state === 'blocked' && s.variants.length === 0 && s.scope === null) ||
    (s.state === 'clarifying' && s.variants.length === 0)
  )
})
const isVariantChoice = computed(
  () => currentSession.value?.state === 'clarifying' && currentSession.value.variants.length > 0,
)
const showStartForm = computed(
  () => !currentSession.value || editingRange.value || isProductNotFound.value,
)
const isShortState = computed(() => {
  const st = currentSession.value?.state
  if (isProductNotFound.value) return false
  return st === 'blocked' || st === 'stopped' || st === 'interrupted' || st === 'failed'
})

const selectedCoverage = computed<MarketCoverage | null>(() => {
  const cov = currentSession.value?.coverage
  if (!cov || !cov.markets.length) return null
  return cov.markets[0] ?? null
})

const europeCoverage = computed<MarketCoverage | null>(() => currentSession.value?.coverage?.europe ?? null)

const selectedTextTotal = computed(() => {
  const m = selectedCoverage.value
  return m ? m.reviewTexts + m.returnComments : 0
})

const europeTextTotal = computed(() => {
  const e = europeCoverage.value
  return e ? e.reviewTexts + e.returnComments : 0
})

const progressPercent = computed(() => {
  const p = currentSession.value?.progress
  if (!p || p.total <= 0) return 0
  return Math.min(100, Math.round((p.done / p.total) * 100))
})
function formatKnownUnits(returned: number | null, ordered: number | null): string {
  if (returned === null || ordered === null) return ''
  return `${returned}/${ordered} 件`
}

function formatReturnRateText(cov: MarketCoverage | null): string {
  if (!cov) return '暂无数据'
  const c = cov.cohort
  const units = formatKnownUnits(c.returnedUnits, c.orderedUnits)
  if (c.suppressed === 'matchRate') {
    const reason = cov.matchRate === null ? '匹配率未知' : '匹配率低于 98%'
    return units ? `${reason}（${units}）` : reason
  }
  if (c.suppressed === 'orderedUnits') {
    return units ? `下单不足 100 件（${units}）` : '下单不足 100 件'
  }
  if (c.returnRate === null || c.orderedUnits === null || c.orderedUnits <= 0) {
    return units ? `暂无退货率（${units}）` : '暂无退货率'
  }
  return units ? `${(c.returnRate * 100).toFixed(1)}%（${units}）` : `${(c.returnRate * 100).toFixed(1)}%`
}

function formatTextBreakdown(cov: MarketCoverage | null): string {
  if (!cov) return '暂无可用文字'
  const total = cov.reviewTexts + cov.returnComments
  const base = `评论 ${cov.reviewTexts} 条 + 退货留言 ${cov.returnComments} 条`
  if (total < 30) return `${base}（不足 30 条，仅报条数）`
  const revPct = ((cov.reviewTexts / total) * 100).toFixed(1)
  const comPct = ((cov.returnComments / total) * 100).toFixed(1)
  return `评论 ${cov.reviewTexts} 条（${revPct}%）+ 退货留言 ${cov.returnComments} 条（${comPct}%）`
}

function formatMatchRate(cov: MarketCoverage | null): string {
  if (!cov || cov.matchRate === null) return '匹配率未知'
  const units = formatKnownUnits(cov.matchedUnits, cov.returnedUnits)
  return units ? `${(cov.matchRate * 100).toFixed(1)}%（${units}）` : `${(cov.matchRate * 100).toFixed(1)}%`
}

function summaryStateLabel(item: SessionSummary): string {
  if (item.state === 'blocked') {
    if (currentSession.value?.id === item.id) {
      return isProductNotFound.value ? '没找到' : '无可用文字'
    }
    const input = item.request.input
    if (!item.title || item.title === input || item.title === `${input} · ${item.request.market}`) {
      return '没找到'
    }
  }
  return STATE_LABELS[item.state] ?? '处理中'
}

function formatUpdatedAt(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const d = typeof value === 'number' ? new Date(value) : new Date(String(value))
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function stateBadgeClass(state: VocState): string {
  if (state === 'reported') return 'voc-badge--praise'
  if (state === 'running' || state === 'draft') return 'voc-badge--accent'
  if (state === 'failed') return 'voc-badge--danger'
  if (state === 'blocked' || state === 'interrupted' || state === 'clarifying') return 'voc-badge--warn'
  return ''
}

function syncFormFromSession(): void {
  const s = currentSession.value
  if (!s) return
  formInput.value = s.scope?.sku || s.request.input || ''
  formMarket.value = s.scope?.market || s.request.market || 'DE'
  const range = defaultTrailingYear()
  formFrom.value = s.scope?.from || s.request.from || range.from
  formTo.value = s.scope?.to || s.request.to || range.to
  useDefaultYear.value = !s.request.from && !s.request.to
}

watch(currentSession, (next) => {
  if (!next) {
    selectedVariantSku.value = ''
    return
  }
  syncFormFromSession()
  if (next.state === 'clarifying' && next.variants.length > 0) {
    selectedVariantSku.value = next.variants[0]?.sku ?? ''
  }
})

onMounted(() => {
  void listSessions()
})

function returnToWorkbench(): void {
  const prev = router.options.history.state?.back
  if (planWorkbenchReturn(prev).kind === 'back') router.back()
  else void router.push(WORKBENCH_PATH)
}

function applyDefaultYear(): void {
  const range = defaultTrailingYear()
  formFrom.value = range.from
  formTo.value = range.to
  useDefaultYear.value = true
}

function handleNewAnalysis(): void {
  mobileSidebarOpen.value = false
  editingRange.value = false
  const range = defaultTrailingYear()
  formInput.value = ''
  formMarket.value = 'DE'
  formFrom.value = range.from
  formTo.value = range.to
  useDefaultYear.value = true
  resetToStart()
}

function startEditRange(): void {
  syncFormFromSession()
  editingRange.value = true
}

async function handleSelectSession(id: string): Promise<void> {
  mobileSidebarOpen.value = false
  editingRange.value = false
  await openSession(id)
}

async function handleSubmitForm(): Promise<void> {
  const trimmed = formInput.value.trim()
  if (!trimmed || pending.value) return
  const payload = {
    input: trimmed,
    market: formMarket.value,
    from: useDefaultYear.value ? null : formFrom.value || null,
    to: useDefaultYear.value ? null : formTo.value || null,
  }
  const res =
    currentSession.value && (editingRange.value || isProductNotFound.value)
      ? await editSession(payload)
      : await createSession(payload)
  if (res) editingRange.value = false
}

async function handleConfirmVariant(): Promise<void> {
  const sess = currentSession.value
  const sku = selectedVariantSku.value.trim()
  if (!sess || !sku || pending.value) return
  await editSession({
    input: sku,
    market: sess.request.market || formMarket.value,
    from: sess.request.from ?? null,
    to: sess.request.to ?? null,
  })
}

function pickVariant(v: Variant): void {
  selectedVariantSku.value = v.sku
}
</script>
<template>
  <div class="voc-page">
    <header class="voc-topbar">
      <button
        type="button"
        class="voc-menu-toggle"
        aria-label="打开历史分析列表"
        :aria-expanded="mobileSidebarOpen ? 'true' : 'false'"
        @click="mobileSidebarOpen = !mobileSidebarOpen"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      <a
        :href="WORKBENCH_PATH"
        class="voc-btn"
        aria-label="返回工作台"
        @click.prevent="returnToWorkbench"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        <span class="voc-hide-mobile">返回工作台</span>
      </a>

      <h1 class="voc-topbar__title">运营分析 · VOC 分析</h1>
      <div class="voc-topbar__spacer"></div>

      <button type="button" class="voc-btn" :disabled="creating" @click="handleNewAnalysis">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span class="voc-hide-mobile">新建分析</span>
      </button>

      <SessionControl />
    </header>

    <div class="voc-body">
      <div
        v-if="mobileSidebarOpen"
        class="voc-backdrop"
        aria-hidden="true"
        @click="mobileSidebarOpen = false"
      ></div>

      <aside class="voc-sidebar" :class="{ 'is-open': mobileSidebarOpen }" aria-label="历史分析">
        <div class="voc-sidebar__head">
          <strong class="voc-sidebar__title">历史分析</strong>
          <button type="button" class="voc-btn voc-btn--sm" :disabled="sessionsLoading" @click="listSessions">
            刷新
          </button>
        </div>

        <div v-if="sessionsError" class="voc-alert voc-alert--danger" role="alert">
          <span>{{ sessionsError }}</span>
        </div>

        <div v-if="sessionsLoading && sessions.length === 0" class="voc-sidebar__empty">正在加载历史记录…</div>
        <div v-else-if="sessions.length === 0" class="voc-sidebar__empty">暂无历史分析，可在右侧输入产品开始。</div>
        <ul v-else class="voc-history-list">
          <li v-for="item in sessions" :key="item.id">
            <button
              type="button"
              class="voc-history-item"
              :class="{ 'is-active': currentSession?.id === item.id }"
              @click="handleSelectSession(item.id)"
            >
              <div class="voc-history-item__top">
                <span class="voc-history-item__title">{{ item.title || item.request.input || '未命名分析' }}</span>
                <span class="voc-history-item__state">{{ summaryStateLabel(item) }}</span>
              </div>
              <div class="voc-history-item__sub">
                <span>{{ item.request.market }}</span>
                <span>{{ formatUpdatedAt(item.updatedAt) }}</span>
              </div>
            </button>
          </li>
        </ul>
      </aside>

      <main class="voc-main">
        <div v-if="sessionLoading" class="voc-stage-narrow">
          <div class="voc-alert" role="status">正在加载分析记录…</div>
        </div>

        <div v-if="sessionError" class="voc-stage-narrow">
          <div class="voc-alert voc-alert--danger" role="alert">{{ sessionError }}</div>
        </div>

        <div v-if="actionError" class="voc-stage-narrow" style="margin-bottom: 12px">
          <div class="voc-alert voc-alert--danger" role="alert">{{ actionError }}</div>
        </div>

        <!-- 1. Start / Edit Form (also shown when clarifying returns 0 variants) -->
        <div v-if="!sessionLoading && showStartForm" class="voc-stage-narrow">
          <section class="voc-card voc-card--accent" aria-label="输入分析产品与范围">
            <div>
              <h2 class="voc-card__title">{{ editingRange ? '修改分析范围' : '单品 VOC 评论与退货分析' }}</h2>
              <p class="voc-card__desc">
                输入自家 ASIN 或 SKU，系统自动读取库里的买家评论与退货留言，逐条拆解问题、部位口碑与优先改进项。
              </p>
            </div>

            <div v-if="isProductNotFound && currentSession" class="voc-alert voc-alert--warn" role="status">
              <span>没找到这款产品（{{ currentSession.request.input }} · {{ currentSession.request.market }}），请核对 ASIN 或 SKU 以及所选站点后重新查询。</span>
            </div>

            <form class="voc-form" @submit.prevent="handleSubmitForm">
              <div class="voc-form-grid">
                <div class="voc-field">
                  <label for="voc-input-sku">ASIN 或 SKU</label>
                  <input
                    id="voc-input-sku"
                    v-model="formInput"
                    type="text"
                    placeholder="输入 ASIN 或 SKU（带不带 sku 前缀均可）"
                    :disabled="pending"
                    required
                  />
                  <span class="voc-field__hint">一个 ASIN 对应多个 SKU 时，会先让您选一款。</span>
                </div>
                <div class="voc-field">
                  <label for="voc-input-market">所选站点</label>
                  <select id="voc-input-market" v-model="formMarket" :disabled="pending">
                    <option v-for="m in MARKET_OPTIONS" :key="m.code" :value="m.code">{{ m.label }}</option>
                  </select>
                  <span class="voc-field__hint">欧洲站点会自动并排补充泛欧其他同款站点，单独列示不混算。</span>
                </div>
              </div>

              <div class="voc-field">
                <label>时间范围</label>
                <div class="voc-pill-row">
                  <button
                    type="button"
                    class="voc-quick-pill"
                    :class="{ 'is-selected': useDefaultYear }"
                    :disabled="pending"
                    @click="applyDefaultYear"
                  >
                    近一年（默认）
                  </button>
                  <span class="voc-field__hint">或自行调整起止日期：</span>
                </div>
                <div class="voc-form-row-2">
                  <div class="voc-field">
                    <label for="voc-input-from">开始日期</label>
                    <input
                      id="voc-input-from"
                      v-model="formFrom"
                      type="date"
                      :disabled="pending"
                      @input="useDefaultYear = false"
                    />
                  </div>
                  <div class="voc-field">
                    <label for="voc-input-to">结束日期</label>
                    <input
                      id="voc-input-to"
                      v-model="formTo"
                      type="date"
                      :disabled="pending"
                      @input="useDefaultYear = false"
                    />
                  </div>
                </div>
              </div>

              <div class="voc-cta-bar">
                <span class="voc-cta-note">先核对可用评论、退货留言条数与复用情况，确认后再开始分析。</span>
                <div class="voc-cta-actions">
                  <button
                    v-if="editingRange"
                    type="button"
                    class="voc-btn"
                    :disabled="pending"
                    @click="editingRange = false"
                  >
                    取消修改
                  </button>
                  <button
                    type="submit"
                    class="voc-btn voc-btn--primary"
                    :disabled="pending || formInput.trim() === ''"
                  >
                    {{ creating || editing ? '查询中…' : '查询可用数据' }}
                  </button>
                </div>
              </div>
            </form>
          </section>

          <section v-if="!editingRange && sessions.length > 0" class="voc-card" aria-label="最近分析记录">
            <div class="voc-card__head">
              <h3 class="voc-card__title">最近分析记录</h3>
              <span class="voc-field__hint">点击可直接查看报告或继续未完成任务</span>
            </div>
            <div class="voc-table-scroll">
              <table class="voc-table">
                <thead>
                  <tr>
                    <th>产品 / 标识</th>
                    <th>站点</th>
                    <th>状态</th>
                    <th class="is-num">更新时间</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="item in sessions" :key="item.id" @click="handleSelectSession(item.id)">
                    <td><strong>{{ item.title || item.request.input }}</strong></td>
                    <td><span class="voc-badge voc-badge--accent">{{ item.request.market }}</span></td>
                    <td>
                      <span class="voc-badge" :class="stateBadgeClass(item.state)">
                        {{ summaryStateLabel(item) }}
                      </span>
                    </td>
                    <td class="is-num voc-mono">{{ formatUpdatedAt(item.updatedAt) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
        <!-- 2. Variant Choice -->
        <div v-else-if="!sessionLoading && currentSession && isVariantChoice" class="voc-stage-narrow">
          <section class="voc-card voc-card--accent" aria-label="选择具体变体">
            <div>
              <h2 class="voc-card__title">找到多个变体，请选择其中 1 款分析</h2>
              <p class="voc-card__desc">
                输入 <span class="voc-mono">{{ currentSession.request.input }}</span>（站点 {{ currentSession.request.market }}）匹配到
                {{ currentSession.variants.length }} 个变体，请点击要分析的具体一款：
              </p>
            </div>

            <div class="voc-alert voc-alert--warn" role="status">
              <span><strong>口径说明：</strong>不同变体的配置与故障点不同，系统<strong>绝不合并变体</strong>。选定单款后，才会读取该 ASIN + SKU 的评论与退货留言。</span>
            </div>

            <div class="voc-choice-stack">
              <button
                v-for="v in currentSession.variants"
                :key="`${v.asin}-${v.sku}`"
                type="button"
                class="voc-choice-card"
                :class="{ 'is-selected': selectedVariantSku === v.sku }"
                :disabled="pending"
                @click="pickVariant(v)"
              >
                <div class="voc-choice-card__top">
                  <span class="voc-choice-card__title">{{ v.title || v.sku }}</span>
                  <span class="voc-badge" :class="{ 'voc-badge--accent': selectedVariantSku === v.sku }">
                    {{ selectedVariantSku === v.sku ? '已选中' : '点选' }}
                  </span>
                </div>
                <div class="voc-choice-card__meta">
                  <span>ASIN：<strong class="voc-mono">{{ v.asin }}</strong></span>
                  <span>SKU：<strong class="voc-mono">{{ v.sku }}</strong></span>
                  <span v-if="v.parentAsin">父 ASIN：<span class="voc-mono">{{ v.parentAsin }}</span></span>
                </div>
              </button>
            </div>

            <div class="voc-cta-bar">
              <span class="voc-cta-note">一次仅分析 1 个具体变体（单个 ASIN + SKU）。</span>
              <div class="voc-cta-actions">
                <button type="button" class="voc-btn" :disabled="pending" @click="startEditRange">返回重填</button>
                <button
                  type="button"
                  class="voc-btn voc-btn--primary"
                  :disabled="pending || !selectedVariantSku"
                  @click="handleConfirmVariant"
                >
                  {{ editing ? '核对中…' : '确认此变体并核对数据' }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- 3. Confirm Card -->
        <div v-else-if="!sessionLoading && currentSession && currentSession.state === 'draft'" class="voc-stage-narrow">
          <section class="voc-card voc-card--accent" aria-label="确认分析范围">
            <div class="voc-card__head">
              <h2 class="voc-card__title">确认分析范围与可用数据</h2>
              <span class="voc-badge voc-badge--accent">待确认</span>
            </div>

            <div v-if="currentSession.scope" class="voc-cf-scope">
              <div class="voc-cf-row">
                <span class="voc-cf-label">目标单品</span>
                <span class="voc-cf-pill is-selected">{{ currentSession.scope.title || currentSession.scope.sku }}</span>
                <span class="voc-cf-pill voc-mono">ASIN: {{ currentSession.scope.asin }}</span>
                <span class="voc-cf-pill voc-mono">SKU: {{ currentSession.scope.sku }}</span>
              </div>
              <div class="voc-cf-row">
                <span class="voc-cf-label">分析站点</span>
                <span class="voc-cf-pill is-selected">所选站点：{{ currentSession.scope.market }}</span>
                <span v-if="currentSession.scope.otherMarkets.length > 0" class="voc-cf-pill">
                  泛欧同款补充：{{ currentSession.scope.otherMarkets.join('、') }}（共 {{ currentSession.scope.otherMarkets.length }} 站）
                </span>
                <span v-else class="voc-cf-pill">无其他泛欧同款站点</span>
              </div>
              <div class="voc-cf-row">
                <span class="voc-cf-label">时间范围</span>
                <span class="voc-cf-pill voc-mono">{{ currentSession.scope.from }} ~ {{ currentSession.scope.to }}</span>
                <button type="button" class="voc-btn voc-btn--sm" :disabled="pending" @click="startEditRange">修改范围</button>
              </div>
            </div>

            <div class="voc-metrics">
              <div class="voc-metric" :class="{ 'voc-metric--warn': selectedTextTotal < 30 }">
                <div class="voc-metric__k">
                  <span>所选站点 {{ currentSession.scope?.market }} 可用文字</span>
                  <span v-if="selectedTextTotal < 30" class="voc-badge voc-badge--warn">不足 30 条</span>
                </div>
                <strong class="voc-metric__v voc-num">{{ selectedTextTotal }} 条</strong>
                <span class="voc-metric__sub">{{ formatTextBreakdown(selectedCoverage) }}</span>
              </div>

              <div class="voc-metric">
                <div class="voc-metric__k">
                  <span>泛欧同款合计（含 {{ currentSession.scope?.market }}）</span>
                  <span class="voc-badge voc-badge--accent">并排补充</span>
                </div>
                <strong class="voc-metric__v voc-num">{{ europeCoverage ? `${europeTextTotal} 条` : '不适用' }}</strong>
                <span class="voc-metric__sub">
                  {{ europeCoverage ? formatTextBreakdown(europeCoverage) : '当前站点无泛欧其他同款站点补充' }}
                </span>
              </div>

              <div class="voc-metric">
                <div class="voc-metric__k"><span>分析复用情况</span></div>
                <strong class="voc-metric__v voc-num">
                  已分析 {{ currentSession.textStatus?.complete ?? 0 }} 条 / 新增 {{ currentSession.textStatus?.new ?? 0 }} 条
                </strong>
                <span class="voc-metric__sub">正文未变的已分析记录直接复用，仅分析新增文字</span>
              </div>
            </div>

            <div v-if="selectedCoverage" class="voc-alert" role="status">
              <span>
                所选站点 {{ selectedCoverage.market }} 满 {{ selectedCoverage.cohort.matureDays }} 天退货率：<strong>{{ formatReturnRateText(selectedCoverage) }}</strong>；退货-订单匹配：{{ formatMatchRate(selectedCoverage) }}。
                <template v-if="europeCoverage">
                  泛欧合计满 {{ europeCoverage.cohort.matureDays }} 天退货率：<strong>{{ formatReturnRateText(europeCoverage) }}</strong>。
                </template>
              </span>
            </div>

            <div class="voc-cta-bar">
              <span class="voc-cta-note">两套口径在报告中分开展示、绝不混算，也不合并其他变体。</span>
              <div class="voc-cta-actions">
                <button type="button" class="voc-btn" :disabled="pending" @click="startEditRange">返回修改</button>
                <button type="button" class="voc-btn voc-btn--primary" :disabled="pending" @click="confirmRun">
                  {{ confirming ? '正在启动…' : '确认并开始分析' }}
                </button>
              </div>
            </div>
          </section>
        </div>
        <!-- 4. Running -->
        <div v-else-if="!sessionLoading && currentSession && currentSession.state === 'running'" class="voc-stage-narrow">
          <section class="voc-card voc-card--accent" role="status" aria-live="polite">
            <div class="voc-card__head">
              <div>
                <h2 class="voc-card__title">正在逐条分析评论与退货留言…</h2>
                <p v-if="currentSession.scope" class="voc-card__desc">
                  {{ currentSession.scope.title || currentSession.scope.sku }} ·
                  <span class="voc-mono">{{ currentSession.scope.sku }}</span> · {{ currentSession.scope.market }}
                </p>
              </div>
              <div class="voc-cta-actions">
                <button v-if="streamDisconnected" type="button" class="voc-btn voc-btn--sm" @click="reconnectStream">
                  重新连接
                </button>
                <button type="button" class="voc-btn voc-btn--danger" :disabled="stopping" @click="stopRun">
                  {{ stopping ? '正在停止…' : '停止分析' }}
                </button>
              </div>
            </div>

            <div
              class="voc-prog-track"
              role="progressbar"
              :aria-valuenow="currentSession.progress?.done ?? 0"
              aria-valuemin="0"
              :aria-valuemax="currentSession.progress?.total ?? 0"
            >
              <div class="voc-prog-fill" :style="{ width: `${progressPercent}%` }"></div>
            </div>

            <div class="voc-metrics">
              <div class="voc-metric">
                <span class="voc-metric__k">已完成</span>
                <strong class="voc-metric__v voc-num">{{ currentSession.progress?.done ?? 0 }} 条</strong>
                <span class="voc-metric__sub">已完成条目已实时入库保存</span>
              </div>
              <div class="voc-metric">
                <span class="voc-metric__k">待处理总计</span>
                <strong class="voc-metric__v voc-num">{{ currentSession.progress?.total ?? 0 }} 条</strong>
                <span class="voc-metric__sub">完成后自动汇总九块报告</span>
              </div>
              <div class="voc-metric" :class="{ 'voc-metric--warn': (currentSession.progress?.failed ?? 0) > 0 }">
                <span class="voc-metric__k">未能分析</span>
                <strong class="voc-metric__v voc-num">{{ currentSession.progress?.failed ?? 0 }} 条</strong>
                <span class="voc-metric__sub">如发生失败可稍后仅重试失败项</span>
              </div>
            </div>

            <div
              v-if="currentSession.progress && currentSession.progress.failed > 0"
              class="voc-alert voc-alert--warn"
              role="status"
            >
              <span>其中 {{ currentSession.progress.failed }} 条文字未能完成分析，其余条目仍在继续处理。</span>
            </div>

            <div class="voc-cta-bar">
              <span class="voc-cta-note">若中途点击停止，已完成的条目不会丢失，下次开始将自动复用。</span>
            </div>
          </section>
        </div>

        <!-- 5. Reported -->
        <div v-else-if="!sessionLoading && currentSession && currentSession.state === 'reported'" class="voc-stage-wide">
          <div
            v-if="(currentSession.progress && currentSession.progress.failed > 0) || currentSession.error?.code === 'adviceFailed'"
            class="voc-alert voc-alert--warn"
            style="align-items: center; justify-content: space-between; flex-wrap: wrap"
            role="status"
          >
            <div style="display: flex; flex-direction: column; gap: 2px">
              <span v-if="currentSession.progress && currentSession.progress.failed > 0">
                本次分析共有 {{ currentSession.progress.failed }} 条文字未能完成分析，以下报告基于已完成分析的条目统计。
              </span>
              <span v-if="currentSession.error?.code === 'adviceFailed'">
                改进建议没有生成，报告数字不受影响。
              </span>
            </div>
            <button
              type="button"
              class="voc-btn voc-btn--sm voc-btn--primary"
              :disabled="pending || isRunning"
              @click="confirmRun"
            >
              <template v-if="currentSession.progress && currentSession.progress.failed > 0">
                {{ confirming ? '正在重试…' : `重试未完成的 ${currentSession.progress.failed} 条` }}
              </template>
              <template v-else>
                {{ confirming ? '正在重试…' : '重新生成建议' }}
              </template>
            </button>
          </div>
          <VocReport v-if="currentSession.report" :session="currentSession" />
          <div v-else class="voc-alert" role="status">正在加载报告内容…</div>
        </div>

        <!-- 6. Short States: blocked / stopped / interrupted / failed -->
        <div v-else-if="!sessionLoading && currentSession && isShortState" class="voc-stage-narrow">
          <section class="voc-card" aria-label="分析状态提示">
            <div class="voc-card__head">
              <h2 class="voc-card__title">{{ STATE_LABELS[currentSession.state] }}</h2>
              <span class="voc-badge" :class="stateBadgeClass(currentSession.state)">
                {{ STATE_LABELS[currentSession.state] }}
              </span>
            </div>

            <div v-if="currentSession.state === 'blocked'" class="voc-alert voc-alert--warn" role="status">
              <span>{{ currentSession.error?.message || '当前范围暂无可用评论或退货留言，无法生成 VOC 报告。请放宽时间范围或更换站点/产品。' }}</span>
            </div>

            <div v-else-if="currentSession.state === 'stopped'" class="voc-alert" role="status">
              <span>已手动停止本次分析。已完成分析的条目已入库保存，再次开始将直接复用，仅继续分析尚未完成的文字。</span>
            </div>

            <div v-else-if="currentSession.state === 'interrupted'" class="voc-alert voc-alert--warn" role="status">
              <span>分析服务发生重启，任务已中断。已完成的条目已保存不丢，点击继续后仅处理尚未完成的文字。</span>
            </div>

            <div v-else class="voc-alert voc-alert--danger" role="alert">
              <span>{{ currentSession.error?.message || '本次分析执行失败，已完成的条目已保留，可重试未完成项或稍后再试。' }}</span>
            </div>

            <div
              v-if="currentSession.progress && currentSession.progress.failed > 0"
              class="voc-alert voc-alert--warn"
              role="status"
            >
              <span>其中 {{ currentSession.progress.failed }} 条文字未能完成分析。</span>
            </div>

            <div class="voc-cta-bar">
              <span class="voc-cta-note">
                <template v-if="currentSession.scope">
                  当前范围：{{ currentSession.scope.sku }} · {{ currentSession.scope.market }}（{{ currentSession.scope.from }} ~ {{ currentSession.scope.to }}）
                </template>
              </span>
              <div class="voc-cta-actions">
                <button type="button" class="voc-btn" :disabled="pending" @click="startEditRange">修改范围</button>
                <button
                  v-if="currentSession.state !== 'blocked'"
                  type="button"
                  class="voc-btn voc-btn--primary"
                  :disabled="pending || isRunning"
                  @click="confirmRun"
                >
                  {{ confirming ? '正在启动…' : currentSession.state === 'failed' ? '重试未完成项' : '继续分析未完成项' }}
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  </div>
</template>
