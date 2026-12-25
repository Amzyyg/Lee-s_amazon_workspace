<script setup lang="ts">
import { computed, defineComponent, h, ref, type PropType, type VNodeChild } from 'vue'
import {
  resolveEvidenceDisplay,
  type ResearchCategoryCard,
  type ResearchEntry,
  type ResearchEvidenceItem,
  type ResearchEvidenceWindow,
  type ResearchProductCard,
  type ResearchReport,
  type ResearchReportColumn,
  type ResearchReportSection,
  type ResearchReportTable,
  type ResearchSegment,
} from './useResearchAgent'

const props = defineProps<{
  report: ResearchReport
  entry: ResearchEntry
}>()

const activeEvidenceId = ref<string | null>(null)
const expandedTables = ref<Record<string, boolean>>({})
const TABLE_PREVIEW_ROWS = 12

const isCategory = computed(() => props.entry === 'category')
const safeCards = computed(() => (Array.isArray(props.report?.cards) ? props.report.cards : []))
const safeSections = computed(() =>
  Array.isArray(props.report?.sections) ? props.report.sections : [],
)
const safeLimitations = computed(() =>
  Array.isArray(props.report?.limitations) ? props.report.limitations : [],
)
const categoryCards = computed(() => safeCards.value as ResearchCategoryCard[])
const productCards = computed(() => safeCards.value as ResearchProductCard[])

const activeEvidence = computed<ResearchEvidenceItem | null>(() => {
  const id = activeEvidenceId.value
  if (!id) return null
  return props.report.evidence?.[id] ?? null
})

function toggleEvidence(id: string): void {
  activeEvidenceId.value = activeEvidenceId.value === id ? null : id
}

function formatScalar(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '未知'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '未知'
  const t = value.trim()
  return t === '' ? '未知' : t
}

function formatIsoDate(iso: string | null): string {
  if (!iso) return ''
  const t = iso.trim()
  if (!t) return ''
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : t
}

function formatLocalDateTime(iso: string | null | undefined): string {
  if (!iso || typeof iso !== 'string') return '未知'
  const t = iso.trim()
  if (!t) return '未知'
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return t
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatEvidenceWindow(win: ResearchEvidenceWindow | null | undefined): string {
  if (!win) return '未知'
  const start = formatIsoDate(win.start)
  const end = formatIsoDate(win.end)
  const observed = win.observedAt ? formatLocalDateTime(win.observedAt) : ''
  const parts: string[] = []
  if (start && end) parts.push(`${start} 至 ${end}`)
  else if (start) parts.push(`${start} 起`)
  else if (end) parts.push(`截至 ${end}`)
  if (observed && observed !== '未知') parts.push(`数据观察于 ${observed}`)
  return parts.length > 0 ? parts.join(' · ') : '未知'
}

function isTableExpanded(key: string): boolean {
  return Boolean(expandedTables.value[key])
}

function toggleTableExpanded(key: string): void {
  expandedTables.value = {
    ...expandedTables.value,
    [key]: !expandedTables.value[key],
  }
}

function visibleTableRows(
  rows: readonly Record<string, ResearchSegment>[],
  key: string,
): readonly Record<string, ResearchSegment>[] {
  if (rows.length <= TABLE_PREVIEW_ROWS || isTableExpanded(key)) return rows
  return rows.slice(0, TABLE_PREVIEW_ROWS)
}

function ratingLabel(rating: unknown): string {
  if (rating === 'priority') return '优先关注'
  if (rating === 'watch') return '暂时观望'
  if (rating === 'insufficient') return '证据不足'
  return '未知'
}

function ratingClass(rating: unknown): string {
  if (rating === 'priority') return 'ra-badge--primary'
  if (rating === 'watch') return 'ra-badge--warn'
  return 'ra-badge--muted'
}

function isValidSegmentList(value: unknown): value is readonly ResearchSegment[] {
  return Array.isArray(value) && value.length > 0
}

function safeAsinList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((v) => String(v).trim()).filter(Boolean)
}

const NUMERIC_VALUE_RE = /^[+-]?[$¥€£]?\d[\d,.]*(?:\s*(?:%|万|亿|件|条|天|元|个|次))?$/

function isEmptyOrUnknownText(text: string): boolean {
  const t = text.trim()
  return t === '' || t === '未知' || t === '—' || t === '-' || t === 'N/A'
}

function isNumericColumn(table: ResearchReportTable, col: ResearchReportColumn): boolean {
  if (col.align === 'right') return true
  if (col.align === 'left' || col.align === 'center') return false
  if (!Array.isArray(table.rows)) return false
  let sawNumeric = false
  for (const row of table.rows) {
    if (!row || typeof row !== 'object') continue
    const seg = row[col.key]
    if (!seg || typeof seg !== 'object') continue
    if ('evidenceId' in seg && typeof seg.evidenceId === 'string') {
      const ev = props.report.evidence?.[seg.evidenceId]
      if (ev && typeof ev.value === 'number' && Number.isFinite(ev.value)) sawNumeric = true
      else if (ev && typeof ev.value === 'string' && NUMERIC_VALUE_RE.test(ev.value.trim())) {
        sawNumeric = true
      } else if (ev && ev.value !== null) {
        return false
      }
    } else if ('text' in seg && typeof seg.text === 'string') {
      if (isEmptyOrUnknownText(seg.text)) continue
      if (NUMERIC_VALUE_RE.test(seg.text.trim())) sawNumeric = true
      else return false
    } else {
      return false
    }
  }
  return sawNumeric
}

function collectEvidenceIds(segments: readonly ResearchSegment[] | null | undefined, out: Set<string>): void {
  if (!Array.isArray(segments)) return
  for (const seg of segments) {
    if (seg && typeof seg === 'object' && 'evidenceId' in seg && typeof seg.evidenceId === 'string' && seg.evidenceId) {
      out.add(seg.evidenceId)
    }
  }
}

const RESEARCH_SCOPE_LABELS: Record<string, string> = {
  category: '类目市场调研',
  product: '指定产品调研',
  'category · Top 100': '类目市场调研 · Top 100',
  'category · Top 200': '类目市场调研 · Top 200',
  'category · 排名 101–200': '类目市场调研 · 排名 101–200',
  'category · 排名 101-200': '类目市场调研 · 排名 101–200',
}

function formatEvidenceScope(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '未知'
  const key = raw.trim()
  if (!key) return '未知'
  return RESEARCH_SCOPE_LABELS[key] ?? '未知'
}

function buildProvenance(evidenceIds: Iterable<string>): { source: string; cutoff: string } {
  const scopes: string[] = []
  const seenScopes = new Set<string>()
  let latestEnd = ''
  let latestObserved = ''

  for (const id of evidenceIds) {
    const ev = props.report.evidence?.[id]
    if (!ev) continue
    const sc = formatEvidenceScope(ev.scope)
    if (sc !== '未知' && !seenScopes.has(sc)) {
      seenScopes.add(sc)
      scopes.push(sc)
    }
    const end = formatIsoDate(ev.window?.end ?? null)
    if (end && end > latestEnd) latestEnd = end
    const obs = ev.window?.observedAt ? formatLocalDateTime(ev.window.observedAt) : ''
    if (obs && obs !== '未知' && obs > latestObserved) latestObserved = obs
  }

  const source =
    scopes.length === 0
      ? '未知'
      : scopes.length <= 2
        ? scopes.join('、')
        : `${scopes.slice(0, 2).join('、')} 等 ${scopes.length} 项口径`

  const reportObserved = formatLocalDateTime(props.report.observedAt)
  const cutoff = latestEnd || latestObserved || (reportObserved !== '未知' ? reportObserved : '未知')
  return { source, cutoff }
}

const cardsProvenance = computed(() => {
  const ids = new Set<string>()
  if (isCategory.value) {
    for (const c of categoryCards.value) {
      collectEvidenceIds(c?.support, ids)
      collectEvidenceIds(c?.counter, ids)
      collectEvidenceIds(c?.changeCondition, ids)
    }
  } else {
    for (const c of productCards.value) {
      if (typeof c?.priceEvidenceId === 'string' && c.priceEvidenceId) ids.add(c.priceEvidenceId)
      collectEvidenceIds(c?.name, ids)
      collectEvidenceIds(c?.mainSpec, ids)
      collectEvidenceIds(c?.backupSpec, ids)
      collectEvidenceIds(c?.improvement, ids)
      collectEvidenceIds(c?.support, ids)
      collectEvidenceIds(c?.counter, ids)
      collectEvidenceIds(c?.validation, ids)
    }
  }
  return buildProvenance(ids)
})

function sectionTableProvenance(sec: ResearchReportSection): { source: string; cutoff: string } {
  const ids = new Set<string>()
  collectEvidenceIds(sec?.intro, ids)
  if (sec?.table && Array.isArray(sec.table.rows)) {
    for (const row of sec.table.rows) {
      if (!row || typeof row !== 'object') continue
      for (const seg of Object.values(row)) {
        if (seg && typeof seg === 'object' && 'evidenceId' in seg && typeof seg.evidenceId === 'string' && seg.evidenceId) {
          ids.add(seg.evidenceId)
        }
      }
    }
  }
  return buildProvenance(ids)
}

function isSeparatorOnlyText(seg: ResearchSegment | undefined): boolean {
  if (!seg || typeof seg !== 'object' || !('text' in seg) || typeof seg.text !== 'string') return false
  const t = seg.text.trim()
  return t === '' || /^[,，、;；·•|/\\\s-]+$/.test(t)
}

function isStandaloneCardEvidence(list: readonly ResearchSegment[], idx: number): boolean {
  const hasSentenceText = list.some(
    (s) => s && typeof s === 'object' && 'text' in s && typeof s.text === 'string' && !isSeparatorOnlyText(s),
  )
  if (!hasSentenceText) return true
  const prev = list[idx - 1]
  const next = list[idx + 1]
  const prevFree = !prev || isSeparatorOnlyText(prev) || ('evidenceId' in prev)
  const nextFree = !next || isSeparatorOnlyText(next) || ('evidenceId' in next)
  return prevFree && nextFree
}

const SegmentRuns = defineComponent({
  name: 'SegmentRuns',
  props: {
    segments: { type: Array as PropType<readonly ResearchSegment[] | null | undefined>, default: () => [] },
    cardContext: { type: Boolean, default: false },
  },
  setup(segProps) {
    return (): VNodeChild => {
      const list = segProps.segments
      if (!Array.isArray(list) || list.length === 0) return '未知'
      const nodes: VNodeChild[] = []
      list.forEach((seg, idx) => {
        if (!seg || typeof seg !== 'object') {
          nodes.push('未知')
          return
        }
        if ('text' in seg && typeof seg.text === 'string') {
          if (segProps.cardContext && isSeparatorOnlyText(seg)) {
            const prev = list[idx - 1]
            const next = list[idx + 1]
            const prevStandalone =
              prev && typeof prev === 'object' && 'evidenceId' in prev && isStandaloneCardEvidence(list, idx - 1)
            const nextStandalone =
              next && typeof next === 'object' && 'evidenceId' in next && isStandaloneCardEvidence(list, idx + 1)
            if (prevStandalone || nextStandalone) return
          }
          nodes.push(seg.text)
          return
        }
        if ('evidenceId' in seg && typeof seg.evidenceId === 'string') {
          const ev = props.report?.evidence?.[seg.evidenceId]
          const resolved = resolveEvidenceDisplay(props.report?.evidence, seg.evidenceId)
          const selected = activeEvidenceId.value === seg.evidenceId
          const chip = h(
            'button',
            {
              key: `${seg.evidenceId}-${idx}`,
              type: 'button',
              class: [
                'ra-evi-chip',
                'ra-num',
                resolved.missing ? 'is-missing' : '',
                selected ? 'is-active' : '',
              ],
              'aria-expanded': selected ? 'true' : 'false',
              title: '点击查看该数据的窗口、样本与缺失数',
              onClick: () => toggleEvidence(seg.evidenceId),
            },
            resolved.text,
          )
          if (segProps.cardContext && isStandaloneCardEvidence(list, idx)) {
            nodes.push(
              h('span', { key: `datum-${seg.evidenceId}-${idx}`, class: 'ra-evi-datum' }, [
                h('span', { class: 'ra-evi-datum__label' }, formatScalar(ev?.label)),
                chip,
              ]),
            )
            return
          }
          nodes.push(chip)
          return
        }
        nodes.push('未知')
      })
      return nodes
    }
  },
})

function scrollToSection(id: string): void {
  if (typeof document === 'undefined') return
  const el = document.getElementById(`ra-sec-${id}`)
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <article class="ra-report" :aria-label="report.title || '调研报告'">
    <header class="ra-report__head">
      <div class="ra-report__head-row">
        <h2 class="ra-report__title">{{ report.title || '调研报告' }}</h2>
        <span class="ra-report__meta ra-num">观测时间：{{ formatLocalDateTime(report.observedAt) }}</span>
      </div>
      <nav v-if="safeSections.length > 0" class="ra-report__anchors" aria-label="报告章节导航">
        <button
          v-for="sec in safeSections"
          :key="sec.id"
          type="button"
          class="ra-anchor-btn"
          @click="scrollToSection(sec.id)"
        >
          {{ formatScalar(sec.title) }}
        </button>
      </nav>
    </header>

    <div
      v-if="activeEvidenceId"
      class="ra-evi-detail"
      role="region"
      aria-label="数据口径详情"
    >
      <div class="ra-evi-detail__head">
        <strong class="ra-evi-detail__title">
          {{ formatScalar(activeEvidence?.label) }}：{{ resolveEvidenceDisplay(report.evidence, activeEvidenceId).text }}
        </strong>
        <button type="button" class="ra-btn ra-btn--sm" @click="activeEvidenceId = null">关闭</button>
      </div>
      <dl class="ra-evi-detail__grid">
        <div>
          <dt>统计窗口</dt>
          <dd class="ra-num">{{ formatEvidenceWindow(activeEvidence?.window) }}</dd>
        </div>
        <div>
          <dt>样本口径 / 分母</dt>
          <dd class="ra-num">{{ formatScalar(activeEvidence?.denominator) }}</dd>
        </div>
        <div>
          <dt>缺失数</dt>
          <dd class="ra-num">{{ formatScalar(activeEvidence?.missingCount) }}</dd>
        </div>
        <div>
          <dt>统计范围</dt>
          <dd>{{ formatEvidenceScope(activeEvidence?.scope) }}</dd>
        </div>
        <div class="ra-evi-detail__full">
          <dt>来源记录数</dt>
          <dd class="ra-num">
            {{
              activeEvidence?.sourceCount != null
                ? `${activeEvidence.sourceCount} 条`
                : '未知'
            }}
          </dd>
        </div>
      </dl>
    </div>

    <div class="ra-report__body">
      <!-- Decision Cards (only renders cards present in report.cards) -->
      <section v-if="safeCards.length > 0" class="ra-rep-card" aria-label="核心判断卡片">
        <div class="ra-rep-card__head">
          <h3 class="ra-rep-card__title">{{ isCategory ? '类目研究优先级' : '产品定位建议' }}</h3>
          <span class="ra-rep-card__hint">点击任意数字可查看窗口、样本与缺失数</span>
        </div>

        <div v-if="isCategory" class="ra-decision-stack">
          <div v-for="(card, idx) in categoryCards" :key="`cat-${idx}`" class="ra-dec-item">
            <div class="ra-dec-item__top">
              <strong class="ra-dec-item__name">{{ formatScalar(card?.type) }}</strong>
              <div class="ra-dec-item__tags">
                <span class="ra-badge" :class="ratingClass(card?.rating)">{{ ratingLabel(card?.rating) }}</span>
                <span v-if="card?.window" class="ra-dec-item__win">{{ formatScalar(card.window) }}</span>
              </div>
            </div>
            <div class="ra-evi-pair">
              <div class="ra-evi-col ra-evi-col--pro">
                <span class="ra-evi-col__lbl">支持证据</span>
                <p class="ra-evi-col__txt">
                  <SegmentRuns v-if="isValidSegmentList(card?.support)" :segments="card.support" card-context />
                  <template v-else>未知</template>
                </p>
              </div>
              <div class="ra-evi-col ra-evi-col--con">
                <span class="ra-evi-col__lbl">反面证据与风险</span>
                <p class="ra-evi-col__txt">
                  <SegmentRuns v-if="isValidSegmentList(card?.counter)" :segments="card.counter" card-context />
                  <template v-else>未知</template>
                </p>
              </div>
            </div>
            <div v-if="isValidSegmentList(card?.changeCondition)" class="ra-dec-foot">
              <span class="ra-dec-foot__lbl">判断变化条件</span>
              <p class="ra-evi-col__txt">
                <SegmentRuns :segments="card.changeCondition" card-context />
              </p>
            </div>
          </div>
        </div>

        <div v-else class="ra-decision-stack">
          <div v-for="(card, idx) in productCards" :key="`prod-${idx}`" class="ra-dec-item">
            <div class="ra-dec-item__top">
              <strong class="ra-dec-item__name">
                <SegmentRuns v-if="isValidSegmentList(card?.name)" :segments="card.name" card-context />
                <template v-else>未知</template>
              </strong>
              <span class="ra-dec-item__price">
                市场标价中位数：
                <SegmentRuns
                  v-if="typeof card?.priceEvidenceId === 'string' && card.priceEvidenceId !== ''"
                  :segments="[{ evidenceId: card.priceEvidenceId }]"
                />
                <span v-else>未知</span>
              </span>
            </div>
            <div class="ra-dec-specs">
              <div class="ra-dec-spec-box">
                <span>主推规格</span>
                <strong>
                  <SegmentRuns v-if="isValidSegmentList(card?.mainSpec)" :segments="card.mainSpec" card-context />
                  <template v-else>未知</template>
                </strong>
              </div>
              <div class="ra-dec-spec-box">
                <span>备选规格</span>
                <strong>
                  <SegmentRuns v-if="isValidSegmentList(card?.backupSpec)" :segments="card.backupSpec" card-context />
                  <template v-else>未知</template>
                </strong>
              </div>
              <div class="ra-dec-spec-box">
                <span>对标 ASIN</span>
                <strong class="ra-mono">
                  {{ safeAsinList(card?.benchmarkAsins).length > 0 ? safeAsinList(card?.benchmarkAsins).join('、') : '未知' }}
                </strong>
              </div>
              <div class="ra-dec-spec-box">
                <span>重点改进</span>
                <strong>
                  <SegmentRuns v-if="isValidSegmentList(card?.improvement)" :segments="card.improvement" card-context />
                  <template v-else>未知</template>
                </strong>
              </div>
            </div>
            <div class="ra-evi-pair">
              <div class="ra-evi-col ra-evi-col--pro">
                <span class="ra-evi-col__lbl">支持证据</span>
                <p class="ra-evi-col__txt">
                  <SegmentRuns v-if="isValidSegmentList(card?.support)" :segments="card.support" card-context />
                  <template v-else>未知</template>
                </p>
              </div>
              <div class="ra-evi-col ra-evi-col--con">
                <span class="ra-evi-col__lbl">反面证据与风险</span>
                <p class="ra-evi-col__txt">
                  <SegmentRuns v-if="isValidSegmentList(card?.counter)" :segments="card.counter" card-context />
                  <template v-else>未知</template>
                </p>
              </div>
            </div>
            <div v-if="isValidSegmentList(card?.validation)" class="ra-dec-foot">
              <span class="ra-dec-foot__lbl">落地前验证</span>
              <p class="ra-evi-col__txt"><SegmentRuns :segments="card.validation" card-context /></p>
            </div>
          </div>
        </div>
        <div class="ra-provenance ra-num">
          <span>来源：{{ cardsProvenance.source }}</span>
          <span>截止：{{ cardsProvenance.cutoff }}</span>
        </div>
      </section>

      <!-- Sections with Tables -->
      <section
        v-for="(sec, sIdx) in safeSections"
        :id="`ra-sec-${sec?.id ?? sIdx}`"
        :key="sec?.id ?? sIdx"
        class="ra-rep-card"
      >
        <div class="ra-rep-card__head">
          <h3 class="ra-rep-card__title">{{ formatScalar(sec?.title) }}</h3>
        </div>
        <p v-if="isValidSegmentList(sec?.intro)" class="ra-rep-intro">
          <SegmentRuns :segments="sec.intro" />
        </p>
        <div
          v-if="sec?.table && Array.isArray(sec.table.columns) && Array.isArray(sec.table.rows)"
          class="ra-table-block"
        >
          <div
            class="ra-table-wrap"
            tabindex="0"
            role="region"
            :aria-label="`${formatScalar(sec.title)}数据表`"
          >
            <table class="ra-table">
              <thead>
                <tr>
                  <th
                    v-for="(col, cIdx) in sec.table.columns"
                    :key="col.key"
                    scope="col"
                    :class="{
                      'is-sticky-col': cIdx === 0,
                      'is-num': cIdx > 0 && isNumericColumn(sec.table, col),
                      'is-center': cIdx > 0 && col.align === 'center',
                    }"
                  >
                    {{ formatScalar(col.label) }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, rIdx) in visibleTableRows(sec.table.rows, String(sec?.id ?? sIdx))"
                  :key="rIdx"
                >
                  <template v-for="(col, cIdx) in sec.table.columns" :key="col.key">
                    <th
                      v-if="cIdx === 0"
                      scope="row"
                      class="ra-row-head is-sticky-col"
                    >
                      <SegmentRuns v-if="row && typeof row === 'object' && row[col.key]" :segments="[row[col.key]!]" />
                      <template v-else>未知</template>
                    </th>
                    <td
                      v-else
                      :class="{
                        'is-num': isNumericColumn(sec.table, col),
                        'is-center': col.align === 'center',
                      }"
                    >
                      <SegmentRuns v-if="row && typeof row === 'object' && row[col.key]" :segments="[row[col.key]!]" />
                      <template v-else>未知</template>
                    </td>
                  </template>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="sec.table.rows.length > TABLE_PREVIEW_ROWS" class="ra-table-foot">
            <span class="ra-table-foot__info ra-num">
              {{
                isTableExpanded(String(sec?.id ?? sIdx))
                  ? `已显示全部 ${sec.table.rows.length} 行`
                  : `当前显示前 ${TABLE_PREVIEW_ROWS} 行，共 ${sec.table.rows.length} 行`
              }}
            </span>
            <button
              type="button"
              class="ra-btn ra-btn--sm"
              @click="toggleTableExpanded(String(sec?.id ?? sIdx))"
            >
              {{
                isTableExpanded(String(sec?.id ?? sIdx))
                  ? `收起（仅看前 ${TABLE_PREVIEW_ROWS} 行）`
                  : `展开全部 ${sec.table.rows.length} 行`
              }}
            </button>
          </div>
          <div class="ra-provenance ra-num">
            <span>来源：{{ sectionTableProvenance(sec).source }}</span>
            <span>截止：{{ sectionTableProvenance(sec).cutoff }}</span>
          </div>
        </div>
      </section>

      <!-- Limitations -->
      <section v-if="safeLimitations.length > 0" class="ra-rep-card ra-rep-card--limit" aria-label="数据局限说明">
        <div class="ra-rep-card__head">
          <h3 class="ra-rep-card__title">数据局限与说明</h3>
        </div>
        <p class="ra-evi-col__txt">
          <SegmentRuns :segments="safeLimitations" />
        </p>
      </section>
    </div>
  </article>
</template>

<style scoped>
.ra-report {
  container-type: inline-size;
}

.ra-table {
  font-variant-numeric: tabular-nums;
}

.ra-table-wrap {
  max-width: 100%;
  overflow-x: auto;
}

.ra-table th.is-num,
.ra-table td.is-num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ra-provenance {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  font-size: 11.5px;
  color: var(--ba-ink-3, var(--yfn-text-muted));
}

@container (max-width: 560px) {
  .ra-evi-pair {
    grid-template-columns: minmax(0, 1fr);
  }

  .ra-dec-specs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 380px) {
  .ra-dec-specs {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
