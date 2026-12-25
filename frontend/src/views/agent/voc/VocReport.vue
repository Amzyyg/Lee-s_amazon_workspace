<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { formatVocPartialNotice } from '../console/consoleSteps'
import { activeVocConfirming, continueActiveVocSession, type VocPartial } from './useVocAgent'
import {
  amazonHealthLabel,
  buildHighlightSegments,
  buildTagIndex,
  dispositionLabelZh,
  formatDateRange,
  formatNumber,
  formatPercentPoints,
  formatRatioPercent,
  getItemMaxSeverity,
  isEarlyStage,
  issueCategoryLabel,
  itemRefKey,
  marketLabel,
  reasonLabel,
  resolveTag,
  resolveTagName,
  sentimentLabel,
  severityLabel,
  severityRank,
  sourceLabel,
  stageLabel,
  suppressionReasonText,
  type VocBlock,
  type VocItem,
  type VocItemRef,
  type VocMarketCoverage,
  type VocMention,
  type VocReportSession,
  type VocReturnMarket,
  type VocScopeMode,
  type VocSeverity,
  type VocThemePair,
} from './vocReportModel'
import './vocReport.css'

const props = defineProps<{
  session: VocReportSession & { partial?: VocPartial | null }
}>()

const partialInfo = computed<VocPartial | null>(() => props.session.partial ?? null)
const continuing = activeVocConfirming

function handleContinueRemaining(): void {
  void continueActiveVocSession()
}

const report = computed(() => props.session.report)
const scope = computed(() => report.value?.scope ?? props.session.scope)
const coverage = computed(() => report.value?.coverage ?? props.session.coverage)
const adviceMap = computed(() => props.session.advice ?? {})

const selectedMarket = computed(() => scope.value?.market ?? '')
const otherMarkets = computed(() => scope.value?.otherMarkets ?? [])
const hasEurope = computed(() => report.value?.europe != null)
const europeMarketCount = computed(() => (selectedMarket.value ? 1 + otherMarkets.value.length : 0))

const activeScope = ref<VocScopeMode>('selected')
watch(
  hasEurope,
  (available) => {
    activeScope.value = available ? 'europe' : 'selected'
  },
  { immediate: true },
)

const activeBlock = computed<VocBlock | null>(() => {
  const rep = report.value
  if (!rep) return null
  if (activeScope.value === 'europe' && rep.europe) return rep.europe
  return rep.selected
})

const selectedCoverage = computed<VocMarketCoverage | null>(() => {
  const list = coverage.value?.markets ?? []
  return list.find((m) => m.market === selectedMarket.value) ?? list[0] ?? null
})

const europeCoverage = computed<VocMarketCoverage | null>(() => coverage.value?.europe ?? null)

const activeCoverage = computed<VocMarketCoverage | null>(() =>
  activeScope.value === 'europe' && europeCoverage.value
    ? europeCoverage.value
    : selectedCoverage.value,
)

const activeScopeLabel = computed(() =>
  activeScope.value === 'europe' && hasEurope.value
    ? `泛欧 ${europeMarketCount.value} 站合计（含 ${selectedMarket.value}）`
    : selectedMarket.value
      ? `仅所选站点 ${selectedMarket.value}`
      : '未知',
)

function formatCutoff(date: string | null | undefined): string {
  if (!date || typeof date !== 'string') return '未知'
  const t = date.trim()
  return t || '未知'
}

function latestCutoff(...dates: Array<string | null | undefined>): string {
  let best = ''
  for (const d of dates) {
    if (!d || typeof d !== 'string') continue
    const t = d.trim()
    if (t && t > best) best = t
  }
  return best || '未知'
}

const scopeCutoff = computed(() => formatCutoff(scope.value?.to || scope.value?.asOf))
const reviewCutoff = computed(() => formatCutoff(activeCoverage.value?.reviewTo ?? scope.value?.to))
const textCutoff = computed(() =>
  latestCutoff(
    activeCoverage.value?.reviewTo,
    activeCoverage.value?.commentTo,
    scope.value?.to,
    scope.value?.asOf,
  ),
)
const trustTextCutoff = computed(() => {
  const cov = europeCoverage.value ?? selectedCoverage.value
  return latestCutoff(cov?.reviewTo, cov?.commentTo, scope.value?.to, scope.value?.asOf)
})
const trustReviewCutoff = computed(() => {
  const cov = europeCoverage.value ?? selectedCoverage.value
  return formatCutoff(cov?.reviewTo ?? scope.value?.to)
})
const trustMatchCutoff = computed(() =>
  latestCutoff(report.value?.amazonHealth?.asOf, scope.value?.asOf, scope.value?.to),
)

const matureDays = computed(
  () => selectedCoverage.value?.cohort.matureDays ?? europeCoverage.value?.cohort.matureDays ?? 60,
)

const tagsById = computed(() => buildTagIndex(report.value?.tags))

function tagName(id: string | null | undefined, fallback = '未知标签'): string {
  return resolveTagName(tagsById.value, id, fallback)
}

function tagTitle(id: string | null | undefined): string {
  const tag = resolveTag(tagsById.value, id)
  if (!tag) return ''
  const parts: string[] = []
  if (tag.issueCategory) parts.push(`分类：${issueCategoryLabel(tag.issueCategory)}`)
  if (tag.definition) parts.push(tag.definition)
  return parts.join('；')
}

interface IndexedItem {
  key: string
  seqNo: number
  item: VocItem
  maxSeverity: VocSeverity | null
  themeIds: string[]
}

const indexedItems = computed<IndexedItem[]>(() => {
  const list = report.value?.items ?? []
  return list.map((item, idx) => {
    const themeSet = new Set<string>()
    for (const m of item.analysis?.mentions ?? []) {
      if (!m.needsReview && m.polarity === 'negative' && m.themeId) {
        themeSet.add(m.themeId)
      }
    }
    return {
      key: itemRefKey(item.itemRef),
      seqNo: idx + 1,
      item,
      maxSeverity: getItemMaxSeverity(item),
      themeIds: Array.from(themeSet),
    }
  })
})

const itemByKey = computed(() => {
  const map = new Map<string, IndexedItem>()
  for (const entry of indexedItems.value) map.set(entry.key, entry)
  return map
})

function lookupItem(ref: VocItemRef): IndexedItem | undefined {
  return itemByKey.value.get(itemRefKey(ref))
}

function shortSuppressionReason(cov: VocMarketCoverage): string {
  const s = cov.cohort.suppressed
  if (s === 'orderedUnits') return '下单不足 100 件'
  if (s === 'matchRate') return cov.matchRate === null ? '匹配率未知' : '匹配率低于 98%'
  return suppressionReasonText(s, cov.cohort.matureDays)
}

function formatUnitsPair(returned: number | null | undefined, ordered: number | null | undefined): string {
  if (returned === null || returned === undefined || ordered === null || ordered === undefined) return ''
  return `${formatNumber(returned)}/${formatNumber(ordered)} 件`
}

function hasCountedNegativeMention(item: VocItem): boolean {
  return (item.analysis?.mentions ?? []).some((m) => !m.needsReview && m.polarity === 'negative')
}

function pickPraiseSample(refs: readonly VocItemRef[]): IndexedItem | null {
  const entries: IndexedItem[] = []
  for (const r of refs) {
    const found = lookupItem(r)
    if (found) entries.push(found)
  }
  if (entries.length === 0) return null
  return (
    entries.find(
      (e) => e.item.analysis?.sentiment === 'positive' && !hasCountedNegativeMention(e.item),
    ) ??
    entries.find((e) => e.item.analysis?.sentiment === 'positive') ??
    entries[0] ??
    null
  )
}

function adviceFor(themeId: string): { owner: string; action: string; recheck: string } {
  const adv = adviceMap.value[themeId]
  return {
    owner: adv?.owner?.trim() || '暂无建议',
    action: adv?.action?.trim() || '暂无建议',
    recheck: adv?.recheck?.trim() || '暂无建议',
  }
}

function severityRowClass(sev: VocSeverity | null | undefined): string {
  const r = severityRank(sev)
  if (r >= 3) return 'sev-3'
  if (r === 2) return 'sev-2'
  if (r === 1) return 'sev-1'
  return ''
}

function severityBadgeClass(sev: VocSeverity | null | undefined): string {
  const r = severityRank(sev)
  if (r >= 3) return 'voc-badge-danger'
  if (r === 2) return 'voc-badge-warning'
  return ''
}

function mentionBadgeClass(m: VocMention): string {
  if (m.needsReview) return 'voc-badge-review'
  if (m.polarity === 'positive') return 'voc-badge-praise'
  return severityBadgeClass(m.severity)
}

function mentionText(m: VocMention): string {
  const part = tagName(m.partId)
  const detail = m.polarity === 'positive' ? tagName(m.praiseId) : tagName(m.issueId)
  return m.needsReview ? `${part} · ${detail} · 待核` : `${part} · ${detail}`
}

function starCount(cov: VocMarketCoverage | null, star: string): number | null {
  if (!cov || !cov.starCounts) return null
  const val = cov.starCounts[star]
  return typeof val === 'number' && Number.isFinite(val) ? val : null
}

function starWeight(cov: VocMarketCoverage | null, star: string): number {
  const val = starCount(cov, star)
  return val !== null && val > 0 ? val : 0
}

const topProblemsText = computed(() =>
  (activeBlock.value?.fixFirst ?? [])
    .slice(0, 3)
    .map((t) => `「${tagName(t.themeId)}」`)
    .join('、'),
)

const topPraiseText = computed(() =>
  (activeBlock.value?.praise ?? [])
    .slice(0, 3)
    .map((p) => `「${tagName(p.partId)}${tagName(p.praiseId)}」`)
    .join('、'),
)

const maxPartSide = computed(() => {
  let max = 1
  for (const row of activeBlock.value?.partReputation ?? []) {
    if (row.praiseTexts > max) max = row.praiseTexts
    if (row.issueTexts > max) max = row.issueTexts
  }
  return max
})

function barPercent(val: number | null | undefined, max: number): string {
  if (val === null || val === undefined || val <= 0 || max <= 0) return '0%'
  return `${Math.min(100, (val / max) * 100).toFixed(1)}%`
}

const activeReturnMarkets = computed<VocReturnMarket[]>(() => activeBlock.value?.returns.byMarket ?? [])
const selectedReturnMarketCode = ref('')
watch(
  [activeScope, activeReturnMarkets, selectedMarket],
  () => {
    const list = activeReturnMarkets.value
    if (list.some((m) => m.market === selectedReturnMarketCode.value)) return
    const chosen = list.find((m) => m.market === selectedMarket.value)
    selectedReturnMarketCode.value = chosen?.market ?? list[0]?.market ?? ''
  },
  { immediate: true },
)

const currentReturnMarket = computed<VocReturnMarket | null>(
  () =>
    activeReturnMarkets.value.find((m) => m.market === selectedReturnMarketCode.value) ??
    activeReturnMarkets.value[0] ??
    null,
)

const returnMarketByCode = computed(() => {
  const map = new Map<string, VocReturnMarket>()
  for (const row of activeReturnMarkets.value) map.set(row.market, row)
  return map
})

const maxReasonUnits = computed(() => {
  let max = 1
  for (const r of currentReturnMarket.value?.reasons ?? []) {
    if (r.units !== null && r.units > max) max = r.units
  }
  return max
})

const coverageRowsForScope = computed<VocMarketCoverage[]>(() => {
  const all = coverage.value?.markets ?? []
  if (activeScope.value === 'europe' && hasEurope.value) return all
  return selectedCoverage.value ? [selectedCoverage.value] : []
})

const maxStageTexts = computed(() => {
  let max = 1
  for (const s of activeBlock.value?.timing.stages ?? []) {
    if (s.severeTexts > max) max = s.severeTexts
  }
  return max
})

const monthChart = computed(() => {
  const months = activeBlock.value?.timing.months ?? []
  let maxV = 1
  for (const m of months) {
    if (m.highStarReviews > maxV) maxV = m.highStarReviews
    if (m.lowStarReviews > maxV) maxV = m.lowStarReviews
    if (m.returnComments > maxV) maxV = m.returnComments
  }
  const svgW = Math.max(420, months.length * 42 + 42)
  const svgH = 152
  const padL = 28
  const padR = 10
  const padT = 16
  const padB = 26
  const plotW = svgW - padL - padR
  const plotH = svgH - padT - padB
  const stepW = months.length > 0 ? plotW / months.length : plotW
  const barW = Math.max(4, Math.min(9, Math.floor((stepW - 10) / 3)))
  const tickStep = maxV <= 6 ? 1 : Math.ceil(maxV / 5)
  const ticks: Array<{ value: number; y: number }> = []
  for (let v = 0; v <= maxV; v += tickStep) {
    ticks.push({ value: v, y: padT + plotH - (v / maxV) * plotH })
  }
  if (ticks[ticks.length - 1]?.value !== maxV) {
    ticks.push({ value: maxV, y: padT })
  }
  const groups = months.map((m, idx) => {
    const gx = padL + idx * stepW + (stepW - (barW * 3 + 4)) / 2
    const base = padT + plotH
    const series = [
      { value: m.highStarReviews, color: 'var(--voc-praise)' },
      { value: m.lowStarReviews, color: 'var(--voc-danger)' },
      { value: m.returnComments, color: 'var(--voc-warning)' },
    ].map((s, si) => {
      const h = s.value > 0 ? Math.max(3, (s.value / maxV) * plotH) : 0
      return { value: s.value, color: s.color, x: gx + si * (barW + 2), y: base - h, h }
    })
    return {
      month: m.month,
      label: m.month.length >= 7 ? m.month.slice(2) : m.month,
      labelX: padL + idx * stepW + stepW / 2,
      series,
    }
  })
  return { svgW, svgH, padL, padR, barW, ticks, groups }
})

const negativeLibraryPairs = computed<VocThemePair[]>(() => {
  const seen = new Set<string>()
  const out: VocThemePair[] = []
  for (const theme of activeBlock.value?.fixFirst ?? []) {
    for (const pair of theme.pairs) {
      const k = `${pair.partId}\u0000${pair.issueId}`
      if (seen.has(k)) continue
      seen.add(k)
      out.push(pair)
    }
  }
  return out
})

/* ---------- Block 2 Theme Quote Expansion ---------- */
const expandedThemes = ref<Record<string, boolean>>({})

function isThemeExpanded(themeId: string): boolean {
  return Boolean(expandedThemes.value[themeId])
}

function toggleTheme(themeId: string): void {
  expandedThemes.value = {
    ...expandedThemes.value,
    [themeId]: !expandedThemes.value[themeId],
  }
}

const allThemesExpanded = computed(() => {
  const list = activeBlock.value?.fixFirst ?? []
  return list.length > 0 && list.every((t) => expandedThemes.value[t.themeId])
})

function toggleAllThemes(): void {
  const list = activeBlock.value?.fixFirst ?? []
  const nextVal = !allThemesExpanded.value
  const next: Record<string, boolean> = {}
  for (const t of list) next[t.themeId] = nextVal
  expandedThemes.value = next
}

/* ---------- Block 8 Filterable Item List ---------- */
const filterSource = ref('')
const filterMarket = ref('')
const filterSentiment = ref('')
const filterPart = ref('')
const filterProblem = ref('')
const filterSearch = ref('')
const expandedItems = ref<Record<string, boolean>>({})
const flashedItemKey = ref<string | null>(null)

const marketOptions = computed(() => {
  const seen = new Set<string>()
  for (const entry of indexedItems.value) {
    if (entry.item.market) seen.add(entry.item.market)
  }
  const chosen = selectedMarket.value
  return Array.from(seen).sort((a, b) => {
    if (a === chosen) return -1
    if (b === chosen) return 1
    return a.localeCompare(b)
  })
})

const partOptions = computed(() => {
  const seen = new Set<string>()
  for (const entry of indexedItems.value) {
    for (const m of entry.item.analysis?.mentions ?? []) {
      if (m.partId) seen.add(m.partId)
    }
  }
  return Array.from(seen)
    .map((id) => ({ id, name: tagName(id) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
})

const problemOptions = computed(() => {
  const seen = new Set<string>()
  const out: Array<{ id: string; name: string }> = []
  const primaryList = report.value?.europe?.fixFirst ?? report.value?.selected.fixFirst ?? []
  for (const theme of primaryList) {
    if (seen.has(theme.themeId)) continue
    seen.add(theme.themeId)
    out.push({ id: theme.themeId, name: tagName(theme.themeId) })
  }
  for (const entry of indexedItems.value) {
    for (const id of entry.themeIds) {
      if (seen.has(id)) continue
      seen.add(id)
      out.push({ id, name: tagName(id) })
    }
  }
  return out
})

const filteredItems = computed(() => {
  const q = filterSearch.value.trim().toLowerCase()
  return indexedItems.value.filter((entry) => {
    const it = entry.item
    if (filterSource.value && it.itemRef.source !== filterSource.value) return false
    if (filterMarket.value && it.market !== filterMarket.value) return false
    if (filterSentiment.value && it.analysis?.sentiment !== filterSentiment.value) return false
    if (
      filterPart.value &&
      !(it.analysis?.mentions ?? []).some((m) => m.partId === filterPart.value)
    ) {
      return false
    }
    if (filterProblem.value) {
      if (filterProblem.value === '__UNGROUPED__') {
        if (entry.themeIds.length > 0) return false
      } else if (!entry.themeIds.includes(filterProblem.value)) {
        return false
      }
    }
    if (q) {
      const mentions = it.analysis?.mentions ?? []
      const hay = [
        String(entry.seqNo),
        `#${entry.seqNo}`,
        it.market,
        marketLabel(it.market),
        sourceLabel(it.itemRef.source),
        it.reasonCode ? reasonLabel(it.reasonCode) : '',
        it.analysis?.translationZh ?? '',
        it.text,
        stageLabel(it.analysis?.stage),
        ...(it.analysis?.scenes ?? []),
        ...mentions.map((m) => mentionText(m)),
        ...entry.themeIds.map((id) => tagName(id)),
      ]
        .join(' ')
        .toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const allFilteredItemsExpanded = computed(
  () =>
    filteredItems.value.length > 0 &&
    filteredItems.value.every((entry) => expandedItems.value[entry.key]),
)

function toggleItem(key: string): void {
  expandedItems.value = {
    ...expandedItems.value,
    [key]: !expandedItems.value[key],
  }
}

function toggleAllFilteredItems(): void {
  const nextVal = !allFilteredItemsExpanded.value
  const next = { ...expandedItems.value }
  for (const entry of filteredItems.value) {
    if (nextVal) next[entry.key] = true
    else delete next[entry.key]
  }
  expandedItems.value = next
}

function resetFilters(): void {
  filterSource.value = ''
  filterMarket.value = ''
  filterSentiment.value = ''
  filterPart.value = ''
  filterProblem.value = ''
  filterSearch.value = ''
}

function scrollToBlock(id: string): void {
  if (typeof document === 'undefined') return
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function jumpToItemsFilter(opts: {
  part?: string
  problem?: string
  search?: string
}): void {
  resetFilters()
  filterMarket.value = activeScope.value === 'selected' ? selectedMarket.value : ''
  filterPart.value = opts.part ?? ''
  filterProblem.value = opts.problem ?? ''
  filterSearch.value = opts.search ?? ''
  scrollToBlock('voc-sec-items')
}

async function jumpToItemRef(ref: VocItemRef): Promise<void> {
  const entry = lookupItem(ref)
  if (!entry) return
  resetFilters()
  expandedItems.value = { ...expandedItems.value, [entry.key]: true }
  flashedItemKey.value = entry.key
  await nextTick()
  if (typeof document !== 'undefined') {
    document.getElementById(`voc-item-row-${entry.seqNo}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
  }
}
</script>

<template>
  <article v-if="report && scope && activeBlock" class="voc-report" aria-label="VOC 分析报告">
    <div v-if="partialInfo" class="voc-partial-banner" role="status">
      <span class="voc-partial-text voc-num">
        {{ formatVocPartialNotice(partialInfo) }}
      </span>
      <button
        type="button"
        class="voc-btn voc-btn-primary"
        :disabled="continuing"
        @click="handleContinueRemaining"
      >
        {{ continuing ? '正在启动…' : '继续分析剩余留言' }}
      </button>
    </div>

    <!-- Report Header & Verdict -->
    <section id="voc-sec-header" class="voc-sec voc-report-header" aria-label="产品概览与结论">
      <div class="voc-rh-top">
        <div class="voc-rh-id">
          <div class="voc-rh-title-row">
            <h2 class="voc-rh-title">{{ scope.title || '未命名产品' }}</h2>
            <span class="voc-badge voc-badge-accent voc-num">
              所选站点 {{ selectedMarket }}（{{ marketLabel(selectedMarket) }} · {{ formatNumber(report.selected.textCount) }} 条）
            </span>
            <span v-if="hasEurope && report.europe" class="voc-badge voc-num">
              泛欧 {{ europeMarketCount }} 站合计 {{ formatNumber(report.europe.textCount) }} 条
            </span>
          </div>
          <div class="voc-rh-meta">
            <span class="voc-rh-meta-item">
              <span class="voc-rh-meta-k">SKU</span>
              <span class="voc-mono">{{ scope.sku }}</span>
            </span>
            <span class="voc-rh-meta-item">
              <span class="voc-rh-meta-k">ASIN</span>
              <span class="voc-mono">{{ scope.asin }}</span>
            </span>
            <span class="voc-rh-meta-item">
              <span class="voc-rh-meta-k">分析范围</span>
              <span class="voc-mono">{{ formatDateRange(scope.from, scope.to) }}</span>
            </span>
            <span class="voc-rh-meta-item">
              <span class="voc-rh-meta-k">评论期</span>
              <span class="voc-mono">{{ formatDateRange(activeCoverage?.reviewFrom, activeCoverage?.reviewTo) }}</span>
            </span>
            <span class="voc-rh-meta-item">
              <span class="voc-rh-meta-k">留言期</span>
              <span class="voc-mono">{{ formatDateRange(activeCoverage?.commentFrom, activeCoverage?.commentTo) }}</span>
            </span>
            <span class="voc-rh-meta-item">
              <span class="voc-rh-meta-k">查询日</span>
              <span class="voc-mono">{{ scope.asOf || '未知' }}</span>
            </span>
          </div>
        </div>
        <nav class="voc-rh-nav" aria-label="报告分区导航">
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-trust')">1 可信度</button>
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-problems')">2 先修什么</button>
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-parts')">3 部位分布</button>
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-returns')">4 退货核对</button>
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-timing')">5 时机趋势</button>
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-praise')">6 卖点场景</button>
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-hidden')">7 好评隐患</button>
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-items')">8 逐条明细</button>
          <button type="button" class="voc-rh-nav-btn" @click="scrollToBlock('voc-sec-labels')">9 标签库</button>
        </nav>
      </div>
      <div class="voc-rh-verdict">
        <span class="voc-rh-verdict-label">核心结论（{{ activeScopeLabel }}）</span>
        <div class="voc-rh-verdict-cols">
          <div class="voc-verdict-col is-pro">
            <span class="voc-verdict-col-lbl">买家认可依据</span>
            <p class="voc-verdict-col-txt">
              <template v-if="topPraiseText">
                买家主要认可 <span class="voc-verdict-good">{{ topPraiseText }}</span>。
              </template>
              <template v-else>当前口径下暂无归纳的好评亮点。</template>
            </p>
          </div>
          <div class="voc-verdict-col is-con">
            <span class="voc-verdict-col-lbl">主要问题与反证</span>
            <p class="voc-verdict-col-txt">
              <template v-if="topProblemsText">
                优先排查 <span class="voc-verdict-bad">{{ topProblemsText }}</span> 等问题<template v-if="!activeBlock.percentAllowed">（文字不足 30 条，仅报条数不报百分比）</template>。
              </template>
              <template v-else-if="!activeBlock.percentAllowed">当前口径下暂无归纳问题（文字不足 30 条，仅报条数）。</template>
              <template v-else>当前口径下暂无归纳的问题。</template>
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- Scope Switcher (hidden when report.europe is null) -->
    <div v-if="hasEurope && report.europe" class="voc-scope-bar" role="region" aria-label="报告数据口径切换">
      <div class="voc-scope-tabs" role="tablist" aria-label="切换所选站点与泛欧口径">
        <button
          type="button"
          role="tab"
          class="voc-scope-tab"
          :class="{ 'is-active': activeScope === 'selected' }"
          :aria-selected="activeScope === 'selected'"
          @click="activeScope = 'selected'"
        >
          仅看所选站点 {{ selectedMarket }}（{{ formatNumber(report.selected.textCount) }} 条{{ report.selected.percentAllowed ? '' : ' · 不足 30 条仅报条数' }}）
        </button>
        <button
          type="button"
          role="tab"
          class="voc-scope-tab"
          :class="{ 'is-active': activeScope === 'europe' }"
          :aria-selected="activeScope === 'europe'"
          @click="activeScope = 'europe'"
        >
          泛欧 {{ europeMarketCount }} 站同款合计（{{ formatNumber(report.europe.textCount) }} 条 · 含 {{ selectedMarket }}，并排补充）
        </button>
      </div>
      <span class="voc-scope-rule">两套口径严格分开统计、绝不混算；下方第 2–7、9 块随切换联动，第 1 块始终并排对照。</span>
    </div>

    <!-- Block 1: Trust & Data Coverage -->
    <section id="voc-sec-trust" class="voc-sec" aria-label="1. 这份数据能信几分">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">1. 这份数据能信几分？</h2>
          <span class="voc-sec-sub">
            {{ hasEurope ? '所选站点与泛欧同款两套数字并排对照，绝不混算' : '所选站点独立口径数据，不合并其他变体' }}
          </span>
        </div>
        <div class="voc-sec-actions">
          <span class="voc-badge voc-num">
            {{ selectedMarket }} {{ formatNumber(report.selected.textCount) }} 条<template v-if="hasEurope && report.europe"> · 泛欧 {{ europeMarketCount }} 站 {{ formatNumber(report.europe.textCount) }} 条</template>
          </span>
        </div>
      </div>

      <div class="voc-trust-grid">
        <div class="voc-trust-cell">
          <div class="voc-tc-label">
            <span>可用文字与日期范围</span>
            <span v-if="!report.selected.percentAllowed" class="voc-badge voc-badge-warning">
              {{ selectedMarket }} 不足 30 条
            </span>
          </div>
          <div class="voc-tc-main">
            <span class="voc-tc-val voc-num" :class="{ 'is-warn': !report.selected.percentAllowed }">
              {{ selectedMarket }} {{ formatNumber(report.selected.textCount) }} 条
            </span>
            <span v-if="hasEurope && report.europe" class="voc-tc-detail voc-num">
              泛欧 {{ formatNumber(report.europe.textCount) }} 条
            </span>
          </div>
          <div class="voc-tc-detail voc-num">
            <div>
              {{ selectedMarket }}：评论 {{ formatNumber(selectedCoverage?.reviewTexts) }} 条 + 留言 {{ formatNumber(selectedCoverage?.returnComments) }} 条{{ report.selected.percentAllowed ? '' : '（仅报条数）' }}
            </div>
            <div v-if="hasEurope && europeCoverage && report.europe">
              泛欧：评论 {{ formatNumber(europeCoverage.reviewTexts) }} 条 + 留言 {{ formatNumber(europeCoverage.returnComments) }} 条{{ report.europe.percentAllowed ? '' : '（仅报条数）' }}
            </div>
            <div>评论期 {{ formatDateRange((europeCoverage ?? selectedCoverage)?.reviewFrom, (europeCoverage ?? selectedCoverage)?.reviewTo) }}</div>
            <div>留言期 {{ formatDateRange((europeCoverage ?? selectedCoverage)?.commentFrom, (europeCoverage ?? selectedCoverage)?.commentTo) }}</div>
          </div>
          <div class="voc-provenance voc-num">
            <span>来源：ERP 评论与退货留言</span>
            <span>截止：{{ trustTextCutoff }}</span>
          </div>
        </div>

        <div class="voc-trust-cell">
          <div class="voc-tc-label">
            <span>评论星级分布</span>
            <span class="voc-num">{{ selectedMarket }} 评论 {{ formatNumber(selectedCoverage?.reviewTexts) }} 条</span>
          </div>
          <div class="voc-star-strip" aria-hidden="true">
            <div class="voc-star-seg-good" :style="{ flexGrow: starWeight(europeCoverage ?? selectedCoverage, '5') }" />
            <div class="voc-star-seg-good" :style="{ flexGrow: starWeight(europeCoverage ?? selectedCoverage, '4') }" />
            <div class="voc-star-seg-mid" :style="{ flexGrow: starWeight(europeCoverage ?? selectedCoverage, '3') }" />
            <div class="voc-star-seg-bad" :style="{ flexGrow: starWeight(europeCoverage ?? selectedCoverage, '2') }" />
            <div class="voc-star-seg-bad" :style="{ flexGrow: starWeight(europeCoverage ?? selectedCoverage, '1') }" />
          </div>
          <div class="voc-star-nums voc-num">
            <span>{{ selectedMarket }}：</span>
            <span>5星 {{ formatNumber(starCount(selectedCoverage, '5')) }}</span>
            <span>4星 {{ formatNumber(starCount(selectedCoverage, '4')) }}</span>
            <span>3星 {{ formatNumber(starCount(selectedCoverage, '3')) }}</span>
            <span>2星 {{ formatNumber(starCount(selectedCoverage, '2')) }}</span>
            <span>1星 {{ formatNumber(starCount(selectedCoverage, '1')) }}</span>
          </div>
          <div v-if="hasEurope && europeCoverage" class="voc-star-nums voc-num">
            <span>泛欧：</span>
            <span>5星 {{ formatNumber(starCount(europeCoverage, '5')) }}</span>
            <span>4星 {{ formatNumber(starCount(europeCoverage, '4')) }}</span>
            <span>3星 {{ formatNumber(starCount(europeCoverage, '3')) }}</span>
            <span>2星 {{ formatNumber(starCount(europeCoverage, '2')) }}</span>
            <span>1星 {{ formatNumber(starCount(europeCoverage, '1')) }}</span>
          </div>
          <div class="voc-provenance voc-num">
            <span>来源：ERP 评论（{{ hasEurope ? '所选站点与泛欧' : (selectedMarket || '未知') }}）</span>
            <span>截止：{{ trustReviewCutoff }}</span>
          </div>
        </div>

        <div class="voc-trust-cell">
          <div class="voc-tc-label">
            <span>满 {{ matureDays }} 天退货率</span>
            <span class="voc-num">排除未满期订单</span>
          </div>
          <div class="voc-tc-main">
            <template v-if="selectedCoverage && selectedCoverage.cohort.suppressed === null && selectedCoverage.cohort.returnRate !== null">
              <span class="voc-tc-val voc-num is-danger">
                {{ selectedMarket }} {{ formatRatioPercent(selectedCoverage.cohort.returnRate) }} ({{ formatNumber(selectedCoverage.cohort.returnedUnits) }}/{{ formatNumber(selectedCoverage.cohort.orderedUnits) }})
              </span>
            </template>
            <template v-else-if="selectedCoverage?.cohort.suppressed">
              <span class="voc-tc-val voc-num is-warn">{{ selectedMarket }} 不显示退货率</span>
            </template>
            <template v-else>
              <span class="voc-tc-val voc-num is-warn">{{ selectedMarket }} 未知</span>
            </template>
          </div>
          <div class="voc-tc-detail voc-num">
            <div v-if="selectedCoverage?.cohort.suppressed">
              {{ selectedMarket }}：{{ shortSuppressionReason(selectedCoverage) }}<template v-if="formatUnitsPair(selectedCoverage.cohort.returnedUnits, selectedCoverage.cohort.orderedUnits)">（{{ formatUnitsPair(selectedCoverage.cohort.returnedUnits, selectedCoverage.cohort.orderedUnits) }}）</template>
            </div>
            <div v-if="hasEurope && europeCoverage">
              <template v-if="europeCoverage.cohort.suppressed === null && europeCoverage.cohort.returnRate !== null">
                泛欧全站：<strong>{{ formatRatioPercent(europeCoverage.cohort.returnRate) }}<template v-if="formatUnitsPair(europeCoverage.cohort.returnedUnits, europeCoverage.cohort.orderedUnits)"> ({{ formatNumber(europeCoverage.cohort.returnedUnits) }}/{{ formatNumber(europeCoverage.cohort.orderedUnits) }})</template></strong>
              </template>
              <template v-else-if="europeCoverage.cohort.suppressed">
                泛欧全站：{{ shortSuppressionReason(europeCoverage) }}<template v-if="formatUnitsPair(europeCoverage.cohort.returnedUnits, europeCoverage.cohort.orderedUnits)">（{{ formatUnitsPair(europeCoverage.cohort.returnedUnits, europeCoverage.cohort.orderedUnits) }}）</template>
              </template>
              <template v-else>泛欧全站：未知</template>
            </div>
            <div v-if="formatUnitsPair(selectedCoverage?.returnedUnits, selectedCoverage?.orderedUnits) || (hasEurope && formatUnitsPair(europeCoverage?.returnedUnits, europeCoverage?.orderedUnits))">
              全期退货：<template v-if="formatUnitsPair(selectedCoverage?.returnedUnits, selectedCoverage?.orderedUnits)">{{ selectedMarket }} {{ formatUnitsPair(selectedCoverage?.returnedUnits, selectedCoverage?.orderedUnits) }}</template><template v-if="formatUnitsPair(selectedCoverage?.returnedUnits, selectedCoverage?.orderedUnits) && hasEurope && formatUnitsPair(europeCoverage?.returnedUnits, europeCoverage?.orderedUnits)"> · </template><template v-if="hasEurope && formatUnitsPair(europeCoverage?.returnedUnits, europeCoverage?.orderedUnits)">泛欧 {{ formatUnitsPair(europeCoverage?.returnedUnits, europeCoverage?.orderedUnits) }}</template>
            </div>
          </div>
          <div class="voc-provenance voc-num">
            <span>来源：ERP 订单与退货记录</span>
            <span>截止：{{ scopeCutoff }}</span>
          </div>
        </div>

        <div class="voc-trust-cell">
          <div class="voc-tc-label">
            <span>退货-订单匹配与平台快照（{{ selectedMarket }}）</span>
            <span
              class="voc-badge"
              :class="
                selectedCoverage?.matchRate != null && selectedCoverage.matchRate >= 0.98
                  ? 'voc-badge-accent'
                  : selectedCoverage?.matchRate != null
                    ? 'voc-badge-warning'
                    : ''
              "
            >
              {{
                selectedCoverage?.matchRate != null && selectedCoverage.matchRate >= 0.98
                  ? '匹配完整'
                  : selectedCoverage?.matchRate != null
                    ? '匹配不足 98%'
                    : '匹配未知'
              }}
            </span>
          </div>
          <div class="voc-tc-main">
            <span class="voc-tc-val voc-num">
              <template v-if="selectedCoverage?.matchRate != null">
                {{ formatRatioPercent(selectedCoverage.matchRate) }}<template v-if="formatUnitsPair(selectedCoverage.matchedUnits, selectedCoverage.returnedUnits)"> ({{ formatNumber(selectedCoverage.matchedUnits) }}/{{ formatNumber(selectedCoverage.returnedUnits) }})</template>
              </template>
              <template v-else>
                匹配率未知<template v-if="formatUnitsPair(selectedCoverage?.matchedUnits, selectedCoverage?.returnedUnits)"> ({{ formatNumber(selectedCoverage?.matchedUnits) }}/{{ formatNumber(selectedCoverage?.returnedUnits) }})</template>
              </template>
            </span>
          </div>
          <div class="voc-tc-detail voc-num">
            <div v-if="report.amazonHealth">
              亚马逊买家体验快照（仅所选站点 {{ selectedMarket }}，平台独立口径）：表现 {{ amazonHealthLabel(report.amazonHealth.health) }} · 不良体验率 {{ formatPercentPoints(report.amazonHealth.ncxRate) }} ({{ formatNumber(report.amazonHealth.ncxCount) }}/{{ formatNumber(report.amazonHealth.orderCount) }})<template v-if="report.amazonHealth.orderCount != null && report.amazonHealth.orderCount < 100">（样本极小）</template><template v-if="report.amazonHealth.asOf"> · {{ report.amazonHealth.asOf }}</template>
            </div>
            <div v-else>亚马逊买家体验快照（{{ selectedMarket }}）：暂无快照</div>
            <div>规则：匹配率低于 98% 或满期下单不足 100 件时，仅列件数不报率。</div>
          </div>
          <div class="voc-provenance voc-num">
            <span>来源：ERP 退货匹配与平台快照</span>
            <span>截止：{{ trustMatchCutoff }}</span>
          </div>
        </div>
      </div>

      <div class="voc-trust-note">
        <span class="voc-trust-note-tag">口径提醒</span>
        <span v-if="hasEurope">
          所选站点 <strong>{{ selectedMarket }}</strong> 有 <strong>{{ formatNumber(report.selected.textCount) }} 条</strong>可用文字{{ report.selected.percentAllowed ? '' : '（不足 30 条，只报条数不报百分比）' }}；泛欧其余 {{ otherMarkets.length }} 个站点（{{ otherMarkets.join('、') }}）同 ASIN（{{ scope.asin }}）同 SKU（{{ scope.sku }}）作为独立口径并排补充，绝不混算，也不合并其他变体。
        </span>
        <span v-else>
          当前仅展示所选站点 <strong>{{ selectedMarket }}</strong>（{{ formatNumber(report.selected.textCount) }} 条可用文字{{ report.selected.percentAllowed ? '' : '，不足 30 条只报条数不报百分比' }}），仅统计同 ASIN（{{ scope.asin }}）同 SKU（{{ scope.sku }}），不合并其他变体。
        </span>
      </div>
    </section>

    <!-- Block 2: Fix First -->
    <section id="voc-sec-problems" class="voc-sec" aria-label="2. 先修什么">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">2. 先修什么（问题优先级）</h2>
          <span class="voc-badge" :class="activeScope === 'selected' ? 'voc-badge-warning' : 'voc-badge-accent'">
            口径：{{ activeScopeLabel }} · {{ formatNumber(activeBlock.textCount) }} 条
          </span>
          <span class="voc-sec-sub">
            两边都出现的问题排前，再按退货留言数、评论数；共 {{ activeBlock.fixFirst.length }} 项
          </span>
        </div>
        <div v-if="activeBlock.fixFirst.length > 0" class="voc-sec-actions">
          <button type="button" class="voc-btn" @click="toggleAllThemes">
            {{ allThemesExpanded ? '全部收起' : '全部展开原声' }}
          </button>
        </div>
      </div>

      <div class="voc-prob-list">
        <div v-if="activeBlock.fixFirst.length === 0" class="voc-sub-pane">
          <span class="voc-sec-sub">当前口径下暂无归类问题。</span>
        </div>

        <article
          v-for="(theme, idx) in activeBlock.fixFirst"
          :key="`${activeScope}-${theme.themeId}`"
          class="voc-prob-row"
          :class="severityRowClass(theme.maxSeverity)"
        >
          <div class="voc-prob-top">
            <div class="voc-prob-head-left">
              <span class="voc-prob-rank voc-num">#{{ idx + 1 }}</span>
              <h3 class="voc-prob-name" :title="tagTitle(theme.themeId)">{{ tagName(theme.themeId) }}</h3>
              <span class="voc-badge" :class="severityBadgeClass(theme.maxSeverity)">
                {{ severityLabel(theme.maxSeverity) }}
              </span>
              <span v-if="theme.reviewCount > 0 && theme.commentCount > 0" class="voc-badge voc-badge-accent">
                评论与退货均有
              </span>
              <span class="voc-badge">归口：{{ adviceFor(theme.themeId).owner }}</span>
            </div>
            <div class="voc-prob-counts">
              <span class="voc-count-box voc-num" :class="theme.reviewCount > 0 ? 'has-val' : 'is-zero'">
                评论 <strong>{{ formatNumber(theme.reviewCount) }}</strong> 条
              </span>
              <span class="voc-count-box voc-num" :class="theme.commentCount > 0 ? 'has-val-warn' : 'is-zero'">
                退货留言 <strong>{{ formatNumber(theme.commentCount) }}</strong> 条
              </span>
            </div>
          </div>

          <div class="voc-prob-meta">
            <div class="voc-prob-chips">
              <span class="voc-prob-meta-label">涉及站点</span>
              <template v-if="theme.byMarket.length > 0">
                <span
                  v-for="bm in theme.byMarket"
                  :key="bm.market"
                  class="voc-mkt-chip voc-num"
                  :class="{ 'is-chosen': bm.market === selectedMarket }"
                  :title="marketLabel(bm.market)"
                >
                  {{ bm.market }}
                  <template v-if="bm.reviewCount > 0 && bm.commentCount > 0">
                    评{{ bm.reviewCount }}/退{{ bm.commentCount }}
                  </template>
                  <template v-else-if="bm.reviewCount > 0">评{{ bm.reviewCount }}</template>
                  <template v-else>退{{ bm.commentCount }}</template>
                </span>
              </template>
              <span v-else>—</span>
            </div>
            <div class="voc-prob-chips">
              <span class="voc-prob-meta-label">细分标签</span>
              <template v-if="theme.pairs.length > 0">
                <span
                  v-for="pair in theme.pairs"
                  :key="`${pair.partId}-${pair.issueId}`"
                  class="voc-badge voc-num"
                  :title="tagTitle(pair.issueId)"
                >
                  {{ tagName(pair.partId) }} · {{ tagName(pair.issueId) }} {{ formatNumber(pair.textCount) }}
                </span>
              </template>
              <span v-else>—</span>
            </div>
          </div>

          <div class="voc-prob-plan">
            <div class="voc-plan-col">
              <span class="voc-plan-k">建议动作</span>{{ adviceFor(theme.themeId).action }}
            </div>
            <div class="voc-plan-col">
              <span class="voc-plan-k">后续复查</span>{{ adviceFor(theme.themeId).recheck }}
            </div>
            <div class="voc-prob-plan-actions">
              <button
                type="button"
                class="voc-btn"
                :aria-expanded="isThemeExpanded(theme.themeId)"
                @click="toggleTheme(theme.themeId)"
              >
                {{ isThemeExpanded(theme.themeId) ? '收起原声' : '展开原声' }}（{{ theme.itemRefs.length }} 条）
              </button>
              <button
                type="button"
                class="voc-btn voc-btn-link"
                @click="jumpToItemsFilter({ problem: theme.themeId })"
              >
                筛明细
              </button>
            </div>
          </div>

          <div v-if="isThemeExpanded(theme.themeId)" class="voc-prob-quotes">
            <template v-for="(refItem, rIdx) in theme.itemRefs" :key="rIdx">
              <div v-if="lookupItem(refItem)" class="voc-quote-row">
                <div class="voc-quote-row-head">
                  <button type="button" class="voc-btn voc-btn-link voc-mono" @click="jumpToItemRef(refItem)">
                    #{{ lookupItem(refItem)!.seqNo }}
                  </button>
                  <span
                    class="voc-mkt-chip"
                    :class="{ 'is-chosen': lookupItem(refItem)!.item.market === selectedMarket }"
                  >
                    {{ lookupItem(refItem)!.item.market }}
                  </span>
                  <span
                    class="voc-badge"
                    :class="{ 'voc-badge-warning': lookupItem(refItem)!.item.itemRef.source === 'return_comment' }"
                  >
                    <template v-if="lookupItem(refItem)!.item.itemRef.source === 'review'">
                      {{ lookupItem(refItem)!.item.star != null ? `${lookupItem(refItem)!.item.star} 星评论` : '评论（星级未知）' }}
                    </template>
                    <template v-else>
                      退货留言 · {{ reasonLabel(lookupItem(refItem)!.item.reasonCode) }}
                    </template>
                  </span>
                  <span class="voc-mono">{{ lookupItem(refItem)!.item.date || '未知' }}</span>
                  <span v-if="lookupItem(refItem)!.item.analysis?.stage">
                    阶段：{{ stageLabel(lookupItem(refItem)!.item.analysis?.stage) }}
                  </span>
                </div>
                <div class="voc-quote-zh">{{ lookupItem(refItem)!.item.analysis?.translationZh || '暂无译文' }}</div>
                <div class="voc-quote-orig">
                  <template
                    v-for="(seg, sIdx) in buildHighlightSegments(lookupItem(refItem)!.item.text, lookupItem(refItem)!.item.analysis?.mentions)"
                    :key="sIdx"
                  >
                    <mark v-if="seg.tone !== 'plain'" :class="seg.tone === 'pos' ? 'voc-hl-pos' : 'voc-hl-neg'">{{ seg.text }}</mark>
                    <template v-else>{{ seg.text }}</template>
                  </template>
                </div>
              </div>
            </template>
          </div>
        </article>
      </div>
    </section>

    <!-- Block 3: Part Reputation -->
    <section id="voc-sec-parts" class="voc-sec" aria-label="3. 部位口碑分布">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">3. 部位口碑分布（差评 vs 好评）</h2>
          <span class="voc-badge" :class="activeScope === 'selected' ? 'voc-badge-warning' : 'voc-badge-accent'">
            口径：{{ activeScopeLabel }}
          </span>
        </div>
        <span class="voc-sec-sub">点击任一部位可直达明细筛选</span>
      </div>
      <div v-if="activeBlock.partReputation.length === 0" class="voc-sub-pane">
        <span class="voc-sec-sub">当前口径下暂无部位口碑记录。</span>
      </div>
      <div v-else class="voc-pm-wrap">
        <div class="voc-pm-axis-head">
          <span>部位</span>
          <span class="voc-pm-axis-neg">负面</span>
          <span class="voc-pm-axis-neg">问题条数</span>
          <span />
          <span class="voc-pm-axis-pos">好评条数</span>
          <span class="voc-pm-axis-pos">正面</span>
        </div>
        <button
          v-for="row in activeBlock.partReputation"
          :key="row.partId"
          type="button"
          class="voc-pm-row"
          title="点击筛选该部位明细"
          @click="jumpToItemsFilter({ part: row.partId })"
        >
          <span class="voc-pm-name">{{ tagName(row.partId) }}</span>
          <span class="voc-pm-cnt voc-num" :class="row.issueTexts > 0 ? 'is-neg' : 'is-zero'">
            {{ formatNumber(row.issueTexts) }}
          </span>
          <span class="voc-pm-track is-left">
            <span
              v-if="row.issueTexts > 0"
              class="voc-pm-bar-neg"
              :style="{ width: barPercent(row.issueTexts, maxPartSide) }"
            />
          </span>
          <span class="voc-pm-divider" aria-hidden="true" />
          <span class="voc-pm-track">
            <span
              v-if="row.praiseTexts > 0"
              class="voc-pm-bar-pos"
              :style="{ width: barPercent(row.praiseTexts, maxPartSide) }"
            />
          </span>
          <span class="voc-pm-cnt voc-num" :class="row.praiseTexts > 0 ? 'is-pos' : 'is-zero'">
            {{ formatNumber(row.praiseTexts) }}
          </span>
        </button>
      </div>
      <div class="voc-provenance voc-provenance--bar voc-num">
        <span>来源：ERP 评论与退货留言（{{ activeScopeLabel }}）</span>
        <span>截止：{{ textCutoff }}</span>
      </div>
    </section>

    <!-- Block 4: Returns & Reason Mismatch -->
    <section id="voc-sec-returns" class="voc-sec" aria-label="4. 退货分析与原因码核对">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">4. 退货分析与原因码核对</h2>
          <span class="voc-badge" :class="activeScope === 'selected' ? 'voc-badge-warning' : 'voc-badge-accent'">
            口径：{{ activeScopeLabel }}
          </span>
          <span class="voc-sec-sub voc-num">
            共 {{ formatNumber(activeCoverage?.returnedUnits) }} 件退货，其中 {{ formatNumber(activeCoverage?.returnComments) }} 条带买家留言
          </span>
        </div>
        <span class="voc-badge voc-badge-warning voc-num">
          原因码与留言对不上：{{ activeBlock.returns.mismatches.length }} 条
        </span>
      </div>

      <div class="voc-split-returns">
        <div class="voc-sub-pane">
          <div class="voc-sub-head">
            <h3 class="voc-sub-title">
              退货原因排行<template v-if="currentReturnMarket">（{{ currentReturnMarket.market }} · {{ formatNumber(currentReturnMarket.returnedUnits) }} 件）</template>
            </h3>
            <span class="voc-sub-hint">
              {{ activeBlock.percentAllowed ? '按报告退货件数排序（不重算占比）' : '文字不足 30 条，仅报件数' }}
            </span>
          </div>
          <div v-if="activeReturnMarkets.length > 1" class="voc-mkt-tabs" role="tablist" aria-label="选择退货原因站点">
            <button
              v-for="rm in activeReturnMarkets"
              :key="rm.market"
              type="button"
              role="tab"
              class="voc-mkt-tab voc-num"
              :class="{ 'is-active': currentReturnMarket?.market === rm.market }"
              :aria-selected="currentReturnMarket?.market === rm.market"
              @click="selectedReturnMarketCode = rm.market"
            >
              {{ rm.market }} ({{ formatNumber(rm.returnedUnits) }})
            </button>
          </div>
          <div v-if="currentReturnMarket && currentReturnMarket.reasons.length > 0" class="voc-hbar-list">
            <div v-for="(r, rIdx) in currentReturnMarket.reasons" :key="rIdx" class="voc-hbar-row">
              <span class="voc-hbar-label" :title="r.code || '未写原因'">{{ reasonLabel(r.code) }}</span>
              <span class="voc-hbar-track">
                <span class="voc-hbar-fill-accent" :style="{ width: barPercent(r.units, maxReasonUnits) }" />
              </span>
              <span class="voc-hbar-val voc-num"><strong>{{ formatNumber(r.units) }}</strong> 件</span>
            </div>
          </div>
          <span v-else class="voc-sec-sub">暂无退货原因</span>
          <div class="voc-provenance voc-num">
            <span>来源：ERP 退货记录（{{ currentReturnMarket?.market || selectedMarket || '未知' }}）</span>
            <span>截止：{{ scopeCutoff }}</span>
          </div>
        </div>

        <div class="voc-sub-pane">
          <div class="voc-sub-head">
            <h3 class="voc-sub-title">分站点退货与文字对比</h3>
            <span class="voc-sub-hint">满期下单不足 100 件或匹配率低于 98% 不报率并写明原因</span>
          </div>
          <div class="voc-table-scroll" tabindex="0" role="region" aria-label="分站点退货与文字对比表">
            <table class="voc-data-table voc-returns-table">
              <thead>
                <tr>
                  <th>站点</th>
                  <th class="num-col">下单</th>
                  <th class="num-col">退货</th>
                  <th class="num-col">满 {{ matureDays }} 天退货率</th>
                  <th class="num-col">留言</th>
                  <th class="num-col">评论</th>
                  <th>主要退货原因</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="m in coverageRowsForScope"
                  :key="m.market"
                  :class="{ 'is-chosen-row': m.market === selectedMarket }"
                >
                  <td class="voc-num">
                    <strong :title="marketLabel(m.market)">{{ m.market }}</strong>
                    <span v-if="m.market === selectedMarket" class="voc-badge voc-badge-accent">所选</span>
                  </td>
                  <td class="num-col voc-num">{{ formatNumber(m.orderedUnits) }}</td>
                  <td class="num-col voc-num">{{ formatNumber(m.returnedUnits) }}</td>
                  <td class="num-col is-wrap">
                    <template v-if="m.cohort.suppressed === null && m.cohort.returnRate !== null">
                      <span class="voc-num">{{ formatRatioPercent(m.cohort.returnRate) }}</span>
                      <span v-if="formatUnitsPair(m.cohort.returnedUnits, m.cohort.orderedUnits)" class="voc-rate-sub voc-num">
                        {{ formatUnitsPair(m.cohort.returnedUnits, m.cohort.orderedUnits) }}
                      </span>
                    </template>
                    <template v-else-if="m.cohort.suppressed">
                      <span>{{ shortSuppressionReason(m) }}</span>
                      <span v-if="formatUnitsPair(m.cohort.returnedUnits, m.cohort.orderedUnits)" class="voc-rate-sub voc-num">
                        {{ formatUnitsPair(m.cohort.returnedUnits, m.cohort.orderedUnits) }}
                      </span>
                    </template>
                    <template v-else>未知</template>
                  </td>
                  <td class="num-col voc-num">{{ formatNumber(m.returnComments) }}</td>
                  <td class="num-col voc-num">{{ formatNumber(m.reviewTexts) }}</td>
                  <td class="is-wrap">
                    <template v-if="(returnMarketByCode.get(m.market)?.reasons ?? []).length > 0">
                      {{
                        (returnMarketByCode.get(m.market)?.reasons ?? [])
                          .slice(0, 2)
                          .map((r) => `${reasonLabel(r.code)} ${formatNumber(r.units)}`)
                          .join('、')
                      }}
                    </template>
                    <template v-else>—</template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="voc-provenance voc-num">
            <span>来源：ERP 订单、退货、评论与留言（{{ activeScopeLabel }}）</span>
            <span>截止：{{ textCutoff }}</span>
          </div>
        </div>
      </div>

      <div class="voc-mismatch-block">
        <div class="voc-sub-head">
          <h3 class="voc-sub-title">
            退货库存处置<template v-if="currentReturnMarket">（站点 {{ currentReturnMarket.market }} · 共 {{ formatNumber(currentReturnMarket.returnedUnits) }} 件）</template>
          </h3>
          <span class="voc-sub-hint">按平台退货处置结果统计件数</span>
        </div>
        <div v-if="currentReturnMarket && currentReturnMarket.dispositions.length > 0" class="voc-tag-list">
          <span
            v-for="(d, dIdx) in currentReturnMarket.dispositions"
            :key="dIdx"
            class="voc-badge voc-num"
            :title="d.code || '未写明'"
          >
            {{ dispositionLabelZh(d.code) }} <strong>{{ formatNumber(d.units) }}</strong> 件
          </span>
        </div>
        <span v-else class="voc-sec-sub">暂无处置记录</span>
      </div>

      <div class="voc-mismatch-block">
        <div class="voc-sub-head">
          <h3 class="voc-sub-title">原因码与留言对不上（{{ activeBlock.returns.mismatches.length }} 条）</h3>
          <span class="voc-sub-hint">左列平台原因码，右列买家留言真实问题</span>
        </div>
        <div v-if="activeBlock.returns.mismatches.length > 0" class="voc-mismatch-list">
          <div v-for="(mm, mmIdx) in activeBlock.returns.mismatches" :key="mmIdx" class="voc-mm-row">
            <div class="voc-mm-left">
              <div class="voc-quote-row-head">
                <button
                  v-if="lookupItem(mm.itemRef)"
                  type="button"
                  class="voc-btn voc-btn-link voc-mono"
                  @click="jumpToItemRef(mm.itemRef)"
                >
                  #{{ lookupItem(mm.itemRef)!.seqNo }}
                </button>
                <span
                  v-if="lookupItem(mm.itemRef)"
                  class="voc-mkt-chip"
                  :class="{ 'is-chosen': lookupItem(mm.itemRef)!.item.market === selectedMarket }"
                >
                  {{ lookupItem(mm.itemRef)!.item.market }}
                </span>
              </div>
              <div class="voc-mm-code" :title="mm.code || '未写原因'">原因码：{{ reasonLabel(mm.code) }}</div>
            </div>
            <div class="voc-mm-right">
              <div class="voc-mm-actual">实际留言：{{ mm.actualReason }}</div>
              <div v-if="lookupItem(mm.itemRef)?.item.analysis?.translationZh" class="voc-quote-zh">
                {{ lookupItem(mm.itemRef)!.item.analysis!.translationZh }}
              </div>
              <div v-if="lookupItem(mm.itemRef)" class="voc-quote-orig">
                {{ lookupItem(mm.itemRef)!.item.text }}
              </div>
            </div>
          </div>
        </div>
        <span v-else class="voc-sec-sub">当前口径未发现原因码与留言矛盾记录。</span>
      </div>
    </section>

    <!-- Block 5: Timing & Monthly Trend -->
    <section id="voc-sec-timing" class="voc-sec" aria-label="5. 故障发生时机与月度趋势">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">5. 故障发生时机与月度趋势</h2>
          <span class="voc-badge" :class="activeScope === 'selected' ? 'voc-badge-warning' : 'voc-badge-accent'">
            口径：{{ activeScopeLabel }}
          </span>
        </div>
        <span class="voc-sec-sub">红色为早期阶段（开箱 / 首次使用 / 前两次使用）</span>
      </div>
      <div class="voc-split-two">
        <div class="voc-sub-pane">
          <div class="voc-sub-head">
            <h3 class="voc-sub-title">严重问题发生阶段</h3>
            <span class="voc-sub-hint">按阶段分列严重问题条数（仅报条数）</span>
          </div>
          <div v-if="activeBlock.timing.stages.length > 0" class="voc-hbar-list">
            <div v-for="st in activeBlock.timing.stages" :key="st.stage" class="voc-hbar-row">
              <span class="voc-hbar-label">{{ stageLabel(st.stage) }}</span>
              <span class="voc-hbar-track">
                <span
                  :class="isEarlyStage(st.stage) ? 'voc-hbar-fill-danger' : 'voc-hbar-fill-warn'"
                  :style="{ width: barPercent(st.severeTexts, maxStageTexts) }"
                />
              </span>
              <span class="voc-hbar-val voc-num"><strong>{{ formatNumber(st.severeTexts) }}</strong> 条</span>
            </div>
          </div>
          <span v-else class="voc-sec-sub">暂无阶段记录</span>
          <div class="voc-provenance voc-num">
            <span>来源：ERP 评论与退货留言（{{ activeScopeLabel }}）</span>
            <span>截止：{{ textCutoff }}</span>
          </div>
        </div>

        <div class="voc-sub-pane">
          <div class="voc-sub-head">
            <h3 class="voc-sub-title">月度文字分布</h3>
            <div class="voc-legend-row">
              <span class="voc-legend-item"><span class="voc-legend-swatch is-praise" />好评（4–5星）</span>
              <span class="voc-legend-item"><span class="voc-legend-swatch is-danger" />低星（1–3星）</span>
              <span class="voc-legend-item"><span class="voc-legend-swatch is-warning" />退货留言</span>
            </div>
          </div>
          <div v-if="monthChart.groups.length > 0" class="voc-svg-wrap">
            <svg :viewBox="`0 0 ${monthChart.svgW} ${monthChart.svgH}`" role="img" aria-label="月度文字分布图">
              <g v-for="tick in monthChart.ticks" :key="tick.value">
                <line
                  :x1="monthChart.padL"
                  :y1="tick.y"
                  :x2="monthChart.svgW - monthChart.padR"
                  :y2="tick.y"
                  stroke="var(--voc-chart-grid)"
                  stroke-width="1"
                />
                <text
                  :x="monthChart.padL - 5"
                  :y="tick.y + 3.5"
                  text-anchor="end"
                  fill="var(--voc-text-muted)"
                  font-size="10"
                >
                  {{ tick.value }}
                </text>
              </g>
              <g v-for="grp in monthChart.groups" :key="grp.month">
                <template v-for="(bar, bIdx) in grp.series" :key="bIdx">
                  <rect
                    v-if="bar.value > 0"
                    :x="bar.x"
                    :y="bar.y"
                    :width="monthChart.barW"
                    :height="bar.h"
                    rx="1.5"
                    :fill="bar.color"
                  />
                  <text
                    v-if="bar.value > 0"
                    :x="bar.x + monthChart.barW / 2"
                    :y="bar.y - 3"
                    text-anchor="middle"
                    fill="var(--voc-text-muted)"
                    font-size="9"
                  >
                    {{ bar.value }}
                  </text>
                </template>
                <text
                  :x="grp.labelX"
                  :y="monthChart.svgH - 7"
                  text-anchor="middle"
                  fill="var(--voc-text-muted)"
                  font-size="10"
                >
                  {{ grp.label }}
                </text>
              </g>
            </svg>
          </div>
          <span v-else class="voc-sec-sub">暂无月度分布数据</span>
          <div class="voc-provenance voc-num">
            <span>来源：ERP 评论与退货留言（{{ activeScopeLabel }}）</span>
            <span>截止：{{ textCutoff }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- Block 6: Praise & Scenes -->
    <section id="voc-sec-praise" class="voc-sec" aria-label="6. 买家认可什么与使用场景">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">6. 买家认可什么与使用场景</h2>
          <span class="voc-badge" :class="activeScope === 'selected' ? 'voc-badge-warning' : 'voc-badge-accent'">
            口径：{{ activeScopeLabel }}
          </span>
        </div>
        <span class="voc-badge voc-badge-praise voc-num">
          好评标签 {{ activeBlock.praise.length }} 项 · 场景 {{ activeBlock.scenes.length }} 项
        </span>
      </div>
      <div class="voc-split-praise">
        <div class="voc-sub-pane">
          <div class="voc-sub-head">
            <h3 class="voc-sub-title">好评集中夸什么</h3>
            <span class="voc-sub-hint">每项附 1 条代表原声</span>
          </div>
          <div v-if="activeBlock.praise.length > 0" class="voc-praise-list">
            <div v-for="p in activeBlock.praise" :key="`${p.partId}-${p.praiseId}`" class="voc-praise-row">
              <div class="voc-praise-tag">
                <span class="voc-praise-name" :title="tagTitle(p.praiseId)">
                  {{ tagName(p.partId) }} · {{ tagName(p.praiseId) }}
                </span>
                <span class="voc-badge voc-badge-praise voc-num">{{ formatNumber(p.textCount) }} 条</span>
              </div>
              <div>
                <template v-if="pickPraiseSample(p.itemRefs)">
                  <div class="voc-quote-zh">
                    {{ pickPraiseSample(p.itemRefs)!.item.analysis?.translationZh || '暂无译文' }}
                  </div>
                  <div class="voc-quote-orig">
                    <button
                      type="button"
                      class="voc-btn voc-btn-link voc-mono"
                      @click="jumpToItemRef(pickPraiseSample(p.itemRefs)!.item.itemRef)"
                    >
                      #{{ pickPraiseSample(p.itemRefs)!.seqNo }}
                    </button>
                    <span>{{ pickPraiseSample(p.itemRefs)!.item.market }} · </span>
                    <span>{{ pickPraiseSample(p.itemRefs)!.item.text }}</span>
                  </div>
                </template>
                <span v-else class="voc-sec-sub">无原声引用</span>
              </div>
            </div>
          </div>
          <span v-else class="voc-sec-sub">暂无好评标签</span>
        </div>

        <div class="voc-sub-pane">
          <div class="voc-sub-head">
            <h3 class="voc-sub-title">明确提到的使用场景</h3>
            <span class="voc-sub-hint">点击序号可查看完整原声</span>
          </div>
          <div v-if="activeBlock.scenes.length > 0" class="voc-scene-list">
            <div v-for="sc in activeBlock.scenes" :key="sc.scene" class="voc-scene-row">
              <div class="voc-scene-head">
                <span class="voc-scene-title">{{ sc.scene }}</span>
                <span class="voc-prob-chips">
                  <span class="voc-badge voc-num">{{ formatNumber(sc.textCount) }} 条</span>
                  <template v-for="(sRef, sIdx) in sc.itemRefs.slice(0, 3)" :key="sIdx">
                    <button
                      v-if="lookupItem(sRef)"
                      type="button"
                      class="voc-btn voc-btn-link voc-mono"
                      @click="jumpToItemRef(sRef)"
                    >
                      #{{ lookupItem(sRef)!.seqNo }}
                    </button>
                  </template>
                </span>
              </div>
              <div
                v-if="sc.itemRefs.length > 0 && lookupItem(sc.itemRefs[0]!)?.item.analysis?.translationZh"
                class="voc-quote-orig"
              >
                {{ lookupItem(sc.itemRefs[0]!)!.item.analysis!.translationZh }}
              </div>
            </div>
          </div>
          <span v-else class="voc-sec-sub">暂无明确使用场景</span>
        </div>
      </div>
    </section>

    <!-- Block 7: Hidden Issues in Good Reviews -->
    <section id="voc-sec-hidden" class="voc-sec" aria-label="7. 好评里藏着的问题">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">7. 好评里藏着的问题</h2>
          <span class="voc-badge" :class="activeScope === 'selected' ? 'voc-badge-warning' : 'voc-badge-accent'">
            口径：{{ activeScopeLabel }}
          </span>
          <span class="voc-sec-sub">给了 4–5 星但正文仍点出缺陷的评论</span>
        </div>
        <span class="voc-badge voc-badge-warning voc-num">
          共 {{ activeBlock.hiddenInGoodReviews.length }} 条
        </span>
      </div>
      <div class="voc-table-scroll" tabindex="0" role="region" aria-label="好评里藏着的问题表">
        <table class="voc-data-table">
          <thead>
            <tr>
              <th class="num-col" style="width: 68px">序号</th>
              <th style="width: 52px">站点</th>
              <th class="num-col" style="width: 62px">星级</th>
              <th style="width: 200px">点出的问题</th>
              <th>原文证据与译文</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="activeBlock.hiddenInGoodReviews.length === 0" class="voc-empty-row">
              <td colspan="5">当前口径下暂无好评隐患记录。</td>
            </tr>
            <tr v-for="(h, hIdx) in activeBlock.hiddenInGoodReviews" :key="hIdx">
              <td class="num-col">
                <button
                  v-if="lookupItem(h.itemRef)"
                  type="button"
                  class="voc-btn voc-btn-link voc-mono"
                  @click="jumpToItemRef(h.itemRef)"
                >
                  #{{ lookupItem(h.itemRef)!.seqNo }}
                </button>
                <span v-else>—</span>
              </td>
              <td>
                <span
                  v-if="lookupItem(h.itemRef)"
                  class="voc-mkt-chip"
                  :class="{ 'is-chosen': lookupItem(h.itemRef)!.item.market === selectedMarket }"
                >
                  {{ lookupItem(h.itemRef)!.item.market }}
                </span>
                <span v-else>未知</span>
              </td>
              <td class="num-col voc-num">
                <span class="voc-badge voc-badge-praise">{{ formatNumber(h.star) }} 星</span>
              </td>
              <td>
                <div class="voc-tag-list">
                  <template v-for="mIdx in h.mentionIndexes" :key="mIdx">
                    <span
                      v-if="lookupItem(h.itemRef)?.item.analysis?.mentions[mIdx]"
                      class="voc-badge voc-badge-warning"
                    >
                      {{ tagName(lookupItem(h.itemRef)!.item.analysis!.mentions[mIdx]!.partId) }} · {{ tagName(lookupItem(h.itemRef)!.item.analysis!.mentions[mIdx]!.issueId) }}
                    </span>
                  </template>
                </div>
              </td>
              <td>
                <template v-for="mIdx in h.mentionIndexes" :key="`q-${mIdx}`">
                  <div v-if="lookupItem(h.itemRef)?.item.analysis?.mentions[mIdx]?.quote">
                    <mark class="voc-hl-neg">{{ lookupItem(h.itemRef)!.item.analysis!.mentions[mIdx]!.quote }}</mark>
                  </div>
                </template>
                <div v-if="lookupItem(h.itemRef)?.item.analysis?.translationZh" class="voc-sec-sub">
                  {{ lookupItem(h.itemRef)!.item.analysis!.translationZh }}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="voc-provenance voc-provenance--bar voc-num">
        <span>来源：ERP 4–5 星评论（{{ activeScopeLabel }}）</span>
        <span>截止：{{ reviewCutoff }}</span>
      </div>
    </section>

    <!-- Block 8: Filterable Item List -->
    <section id="voc-sec-items" class="voc-sec" aria-label="8. 逐条明细">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">8. 逐条明细（全部原声）</h2>
          <span class="voc-sec-sub">点开任一行查看原文、中文翻译与证据句；模型拿不准的标注为「待核」且不计入排行</span>
        </div>
        <div class="voc-sec-actions">
          <button type="button" class="voc-btn" @click="toggleAllFilteredItems">
            {{ allFilteredItemsExpanded ? '收起当前全部' : '展开当前全部' }}
          </button>
          <button type="button" class="voc-btn" @click="resetFilters">重置筛选</button>
        </div>
      </div>

      <div class="voc-filter-bar" role="region" aria-label="明细筛选栏">
        <div class="voc-f-field">
          <label for="voc-f-source">来源</label>
          <select id="voc-f-source" v-model="filterSource">
            <option value="">全部来源</option>
            <option value="review">评论</option>
            <option value="return_comment">退货留言</option>
          </select>
        </div>
        <div class="voc-f-field">
          <label for="voc-f-market">站点</label>
          <select id="voc-f-market" v-model="filterMarket">
            <option value="">全部站点</option>
            <option v-for="mk in marketOptions" :key="mk" :value="mk">
              {{ mk }}{{ mk === selectedMarket ? '（所选）' : '' }}
            </option>
          </select>
        </div>
        <div class="voc-f-field">
          <label for="voc-f-sentiment">情感</label>
          <select id="voc-f-sentiment" v-model="filterSentiment">
            <option value="">全部情感</option>
            <option value="negative">差评</option>
            <option value="neutral">中性</option>
            <option value="positive">好评</option>
          </select>
        </div>
        <div class="voc-f-field">
          <label for="voc-f-part">部位</label>
          <select id="voc-f-part" v-model="filterPart">
            <option value="">全部部位</option>
            <option v-for="pt in partOptions" :key="pt.id" :value="pt.id">{{ pt.name }}</option>
          </select>
        </div>
        <div class="voc-f-field">
          <label for="voc-f-problem">问题归类</label>
          <select id="voc-f-problem" v-model="filterProblem">
            <option value="">全部问题</option>
            <option v-for="pr in problemOptions" :key="pr.id" :value="pr.id">{{ pr.name }}</option>
            <option value="__UNGROUPED__">未归入主要问题</option>
          </select>
        </div>
        <div class="voc-f-field f-search">
          <label for="voc-f-search">搜索（序号/译文/原文/标签）</label>
          <input id="voc-f-search" v-model="filterSearch" type="search" placeholder="输入关键词、部位或序号" />
        </div>
        <div class="voc-f-status voc-num" aria-live="polite">
          显示 {{ filteredItems.length }} / {{ indexedItems.length }} 条
        </div>
      </div>

      <div class="voc-table-scroll" tabindex="0" role="region" aria-label="逐条明细表">
        <table class="voc-data-table">
          <thead>
            <tr>
              <th style="width: 74px">序号</th>
              <th style="width: 52px">站点</th>
              <th style="width: 88px">日期</th>
              <th style="width: 118px">星级 / 退货原因</th>
              <th>中文翻译</th>
              <th style="min-width: 170px">标签（部位 · 标签）</th>
              <th style="width: 66px">严重度</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="filteredItems.length === 0" class="voc-empty-row">
              <td colspan="7">当前筛选条件下无匹配记录，请调整筛选或点击「重置筛选」。</td>
            </tr>
            <template v-for="entry in filteredItems" :key="entry.key">
              <tr
                :id="`voc-item-row-${entry.seqNo}`"
                class="voc-item-main-row"
                :class="{
                  'is-expanded': Boolean(expandedItems[entry.key]),
                  'is-flash': flashedItemKey === entry.key,
                }"
                @click="toggleItem(entry.key)"
              >
                <td>
                  <button
                    type="button"
                    class="voc-exp-btn"
                    :aria-expanded="Boolean(expandedItems[entry.key])"
                    :aria-label="expandedItems[entry.key] ? `收起第 ${entry.seqNo} 条` : `展开第 ${entry.seqNo} 条`"
                    @click.stop="toggleItem(entry.key)"
                  >
                    {{ expandedItems[entry.key] ? '−' : '+' }}
                  </button>
                  <span class="voc-mono voc-seq-no">{{ entry.seqNo }}</span>
                </td>
                <td>
                  <span
                    class="voc-mkt-chip"
                    :class="{ 'is-chosen': entry.item.market === selectedMarket }"
                    :title="marketLabel(entry.item.market)"
                  >
                    {{ entry.item.market }}
                  </span>
                </td>
                <td class="voc-mono">{{ entry.item.date || '未知' }}</td>
                <td>
                  <template v-if="entry.item.itemRef.source === 'review'">
                    <span
                      class="voc-badge voc-num"
                      :class="
                        entry.item.star != null && entry.item.star <= 3
                          ? 'voc-badge-danger'
                          : entry.item.star != null
                            ? 'voc-badge-praise'
                            : ''
                      "
                    >
                      {{ entry.item.star != null ? `${entry.item.star} 星` : '星级未知' }}
                    </span>
                    <span class="voc-sec-sub"> 评论</span>
                  </template>
                  <template v-else>
                    <span class="voc-badge voc-badge-warning">退货</span>
                    <span :title="entry.item.reasonCode || '未写原因'"> {{ reasonLabel(entry.item.reasonCode) }}</span>
                  </template>
                </td>
                <td>
                  <template v-if="entry.item.analysis">
                    {{ entry.item.analysis.translationZh || '暂无译文' }}
                    <span v-if="entry.item.analysis.reasonMismatch" class="voc-badge voc-badge-warning">原因码不符</span>
                  </template>
                  <span v-else class="voc-sec-sub">待分析</span>
                </td>
                <td>
                  <div v-if="(entry.item.analysis?.mentions ?? []).length > 0" class="voc-tag-list">
                    <span
                      v-for="(m, mIdx) in entry.item.analysis!.mentions"
                      :key="mIdx"
                      class="voc-badge"
                      :class="mentionBadgeClass(m)"
                      :title="
                        m.needsReview
                          ? '模型拿不准或原句未通过核验，不计入上方排行与统计'
                          : tagTitle(m.polarity === 'positive' ? m.praiseId : m.issueId)
                      "
                    >
                      {{ mentionText(m) }}
                    </span>
                  </div>
                  <span v-else class="voc-sec-sub">—</span>
                </td>
                <td>
                  <span
                    v-if="entry.maxSeverity"
                    class="voc-badge voc-num"
                    :class="severityBadgeClass(entry.maxSeverity)"
                  >
                    {{ severityRank(entry.maxSeverity) }} · {{ severityLabel(entry.maxSeverity).slice(0, 1) }}
                  </span>
                  <span v-else class="voc-sec-sub">—</span>
                </td>
              </tr>
              <tr v-if="expandedItems[entry.key]" class="voc-item-detail-row">
                <td colspan="7">
                  <div class="voc-item-detail-box">
                    <div class="voc-item-detail-meta">
                      <span>来源：{{ sourceLabel(entry.item.itemRef.source) }}</span>
                      <span>情感：{{ sentimentLabel(entry.item.analysis?.sentiment) }}</span>
                      <span>阶段：{{ stageLabel(entry.item.analysis?.stage) }}</span>
                      <span v-if="(entry.item.analysis?.scenes ?? []).length > 0">
                        场景：{{ entry.item.analysis!.scenes.join('、') }}
                      </span>
                    </div>
                    <div v-if="entry.item.analysis?.reasonMismatch" class="voc-mm-actual">
                      原因码核对：平台写「{{ reasonLabel(entry.item.reasonCode) }}」，实际为「{{ entry.item.analysis.reasonMismatch.actualReason }}」
                    </div>
                    <div
                      v-if="(entry.item.analysis?.mentions ?? []).some((m) => m.needsReview)"
                      class="voc-review-note"
                    >
                      注：带「待核」标记的提及未计入排行与统计，请结合原文人工确认。
                    </div>
                    <div class="voc-item-orig-text">
                      <template
                        v-for="(seg, sIdx) in buildHighlightSegments(entry.item.text, entry.item.analysis?.mentions)"
                        :key="sIdx"
                      >
                        <mark v-if="seg.tone !== 'plain'" :class="seg.tone === 'pos' ? 'voc-hl-pos' : 'voc-hl-neg'">{{ seg.text }}</mark>
                        <template v-else>{{ seg.text }}</template>
                      </template>
                    </div>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <div class="voc-provenance voc-provenance--bar voc-num">
        <span>来源：ERP 评论与退货留言（{{ selectedMarket || '未知' }}<template v-if="hasEurope"> 及泛欧 {{ otherMarkets.length }} 站</template>）</span>
        <span>截止：{{ textCutoff }}</span>
      </div>
    </section>

    <!-- Block 9: Tag Library Preview -->
    <section id="voc-sec-labels" class="voc-sec" aria-label="9. 标签库预览">
      <div class="voc-sec-head">
        <div class="voc-sec-title-group">
          <h2 class="voc-sec-title">9. 标签库预览</h2>
          <span class="voc-badge" :class="activeScope === 'selected' ? 'voc-badge-warning' : 'voc-badge-accent'">
            口径：{{ activeScopeLabel }}
          </span>
          <span class="voc-sec-sub">点击任意标签可筛选对应的逐条原声</span>
        </div>
        <span class="voc-badge voc-num">
          负面 {{ negativeLibraryPairs.length }} 个 · 正面 {{ activeBlock.praise.length }} 个
        </span>
      </div>
      <div class="voc-lib-intro">
        全产品共用同一标签库，按「部位 · 标签」分开沉淀、查重并自动复用；改名或合并后历史报告自动同步（仅预览，不含标签管理）。
      </div>
      <div class="voc-lib-grid">
        <div class="voc-sub-pane">
          <div class="voc-sub-head">
            <h3 class="voc-sub-title">负面标签（{{ negativeLibraryPairs.length }}）</h3>
            <span class="voc-sub-hint">按报告条数展示</span>
          </div>
          <div v-if="negativeLibraryPairs.length > 0" class="voc-lib-chips">
            <button
              v-for="pair in negativeLibraryPairs"
              :key="`${pair.partId}-${pair.issueId}`"
              type="button"
              class="voc-lib-chip is-neg"
              :title="tagTitle(pair.issueId)"
              @click="
                jumpToItemsFilter({
                  part: pair.partId,
                  search: `${tagName(pair.partId)} · ${tagName(pair.issueId)}`,
                })
              "
            >
              <span>{{ tagName(pair.partId) }} · {{ tagName(pair.issueId) }}</span>
              <span class="voc-lib-cnt voc-num">{{ formatNumber(pair.textCount) }}</span>
            </button>
          </div>
          <span v-else class="voc-sec-sub">暂无</span>
        </div>
        <div class="voc-sub-pane">
          <div class="voc-sub-head">
            <h3 class="voc-sub-title">正面标签（{{ activeBlock.praise.length }}）</h3>
            <span class="voc-sub-hint">按报告条数展示</span>
          </div>
          <div v-if="activeBlock.praise.length > 0" class="voc-lib-chips">
            <button
              v-for="p in activeBlock.praise"
              :key="`${p.partId}-${p.praiseId}`"
              type="button"
              class="voc-lib-chip is-pos"
              :title="tagTitle(p.praiseId)"
              @click="
                jumpToItemsFilter({
                  part: p.partId,
                  search: `${tagName(p.partId)} · ${tagName(p.praiseId)}`,
                })
              "
            >
              <span>{{ tagName(p.partId) }} · {{ tagName(p.praiseId) }}</span>
              <span class="voc-lib-cnt voc-num">{{ formatNumber(p.textCount) }}</span>
            </button>
          </div>
          <span v-else class="voc-sec-sub">暂无</span>
        </div>
      </div>
    </section>

    <!-- Method Footer -->
    <footer id="voc-sec-footer" class="voc-sec" aria-label="方法说明与数据边界">
      <div class="voc-report-footer">
        <div class="voc-rf-item">
          <strong>数字由程序计算</strong>
          条数、星级分布、退货率与订单匹配率均由程序按统一口径统计；文字不足 30 条只报条数，不报百分比。
        </div>
        <div class="voc-rf-item">
          <strong>标注与建议需人工复核</strong>
          中文翻译、情感判断、部位标签及改进建议由模型生成，拿不准的已标「待核」且不计入排行。
        </div>
        <div class="voc-rf-item">
          <strong>评论覆盖范围</strong>
          评论仅来自 ERP 已抓取数据，不等同于亚马逊前台全部历史评论，评估口碑时请结合退货记录同看。
        </div>
        <div class="voc-rf-item">
          <strong>买家隐私脱敏</strong>
          送入分析前的正文已对邮箱、电话、订单号与网址做打码处理，不含买家个人信息、内部人员姓名与利润数据。
        </div>
      </div>
    </footer>
  </article>
</template>
