<script setup lang="ts">
import { computed as vueComputed, nextTick, ref, watch } from 'vue'
import type { BaTabId } from '../../api/businessAnalysis'
import { useBaPalette, type BaTone } from './baColors'
import { fmt } from './baFormat'
import type { BaActionItem, BaTableColumn } from './baUiTypes'
import BaActionsPanel from './components/BaActionsPanel.vue'
import BaBadge from './components/BaBadge.vue'
import BaCollapsible from './components/BaCollapsible.vue'
import BaDataTable from './components/BaDataTable.vue'
import BaPanel from './components/BaPanel.vue'
import BaSparkline from './components/BaSparkline.vue'
import type { BaNavParams } from './tabRegistry'
import {
  formatMonthSpanFull,
  formatMonthSpanShort,
  type ParetoClass,
  type ParetoComputed,
  type ParetoItem,
  type ParetoLossCause,
} from './tab-pareto'

const props = defineProps<{
  computed: ParetoComputed
  actions: readonly BaActionItem[]
  filterCls: ParetoClass | null
  filterProf: 'pos' | 'neg' | null
  filterCauses: readonly ParetoLossCause[]
  filterFlag: 'clearance' | 'hidden' | null
  pinnedQ: string
  isMobile: boolean
  go: (tab: BaTabId, params?: BaNavParams) => void
}>()

const emit = defineEmits<{
  resetFilter: []
  updateQuery: [value: string]
}>()

const palette = useBaPalette()
const detailRef = ref<InstanceType<typeof BaCollapsible> | null>(null)
const detailOpen = ref(Boolean(props.pinnedQ))

watch(
  () => props.pinnedQ,
  (q) => {
    if (q) detailOpen.value = true
  },
)

const shortSpan = vueComputed(() => formatMonthSpanShort(props.computed.clearanceMonths))
const fullSpan = vueComputed(() => formatMonthSpanFull(props.computed.clearanceMonths))

const topItems = vueComputed(() => props.computed.items.slice(0, 10))
const maxTopSales = vueComputed(() => (topItems.value.length > 0 ? Math.max(1, topItems.value[0]!.sales) : 1))

const filteredRows = vueComputed<ParetoItem[]>(() =>
  props.computed.items.filter((it) => {
    if (props.filterFlag === 'clearance' && it.clearanceSites.length === 0) return false
    if (props.filterFlag === 'hidden' && it.hiddenSites.length === 0) return false
    if (props.filterCls && it.cls !== props.filterCls) return false
    if (props.filterProf === 'pos' && it.profit < 0) return false
    if (props.filterProf === 'neg' && it.profit >= 0) return false
    if (props.filterCauses.length > 0 && (!it.cause || !props.filterCauses.includes(it.cause))) return false
    return true
  }),
)

const hasFilter = vueComputed(
  () =>
    Boolean(
      props.filterCls ||
        props.filterProf ||
        props.filterCauses.length > 0 ||
        props.filterFlag ||
        props.pinnedQ,
    ),
)

const filterSummary = vueComputed(() =>
  [
    props.pinnedQ ? `定位:${props.pinnedQ}` : '',
    props.filterFlag === 'clearance' ? '清仓候选' : props.filterFlag === 'hidden' ? '整体赚此站亏' : '',
    props.filterCls ? `${props.filterCls}级` : '',
    props.filterProf === 'pos' ? '赚钱' : props.filterProf === 'neg' ? '亏损' : '',
    props.filterCauses.length > 0 ? props.filterCauses.join('/') : '',
  ]
    .filter(Boolean)
    .join(' · '),
)

const countText = vueComputed(
  () => `${hasFilter.value ? '筛选后 ' : '共 '}${fmt.int(filteredRows.value.length)} 个 ASIN`,
)

const columns = vueComputed<ReadonlyArray<BaTableColumn<ParetoItem>>>(() => [
  { key: 'asin', label: 'ASIN', sortable: true },
  { key: 'title', label: '标题', format: (v) => String(v || '—').slice(0, 26) },
  { key: 'manager', label: '负责人', sortable: true },
  { key: 'cls', label: '分级', align: 'center', sortable: true },
  { key: 'sales', label: '销售额', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'profit', label: '净利润', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'margin', label: '利润率', align: 'right', sortable: true, format: (v) => fmt.pct(v as number | null) },
  { key: 'ad', label: '广告费', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'refund', label: '退款额', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'cause', label: '亏损原因', sortable: true },
  { key: 'lastMonthProfit', label: `${shortSpan.value}走势` },
  { key: 'action', label: '建议动作' },
  { key: 'flagText', label: '标记' },
])

function clsTone(cls: ParetoClass): BaTone {
  if (cls === 'A') return 'pos'
  if (cls === 'B') return 'info'
  return 'warn'
}

function openAndScroll(): void {
  detailOpen.value = true
  detailRef.value?.setOpen(true)
  void nextTick(() => {
    detailRef.value?.scrollIntoView()
  })
}

defineExpose({ openAndScroll })
</script>

<template>
  <BaPanel
    v-if="topItems.length > 0"
    title="主力 Top 10 商品近 3 个月利润是在走强还是走弱？"
    :note="`单位：人民币（万元） · 近 12 月销售额前 10 名及 ${fullSpan}净利轨迹（蓝点盈利 / 红点亏损，点击跳盈亏平衡）`"
  >
    <div class="yfn-mcards">
      <div
        v-for="(it, idx) in topItems"
        :key="it.asin"
        class="yfn-mcard is-clickable"
        @click="go('breakeven', { q: it.asin })"
      >
        <div class="yfn-mcard-head">
          <div class="yfn-flags">
            <span class="yfn-action-rank">#{{ idx + 1 }}</span>
            <span class="yfn-mcard-title">{{ it.asin }}</span>
            <BaBadge :text="`${it.cls}类`" :tone="clsTone(it.cls)" />
          </div>
          <BaBadge
            :text="`${it.profit >= 0 ? '赚钱' : '亏损'} ${fmt.pct(it.margin)}`"
            :tone="it.profit >= 0 ? 'pos' : 'neg'"
          />
        </div>
        <div class="yfn-mcard-sub">{{ it.title || '—' }}</div>
        <div class="yfn-pairbar-row">
          <span class="yfn-note">
            销 {{ fmt.wan(it.sales) }} ({{ fmt.pct(computed.totalSales > 0 ? it.sales / computed.totalSales : 0) }})
          </span>
          <div class="yfn-pairbar-track">
            <div
              class="yfn-pairbar-fill"
              :style="{
                width: `${Math.max(6, Math.round((it.sales / maxTopSales) * 100))}%`,
                background: it.profit >= 0 ? palette.pos : palette.neg,
              }"
            />
          </div>
          <span :class="it.profit >= 0 ? 'yfn-num-pos' : 'yfn-num-neg'">利 {{ fmt.wan(it.profit) }}</span>
        </div>
        <div class="yfn-mcard-foot">
          <span class="yfn-note">{{ shortSpan }}利润走势</span>
          <BaSparkline :values="it.monthProfits" :months="computed.clearanceMonths" show-nums />
        </div>
      </div>
    </div>
  </BaPanel>

  <BaActionsPanel :items="actions" />

  <BaCollapsible
    ref="detailRef"
    v-model:open="detailOpen"
    title="全部商品明细清单（点卡片/行跳盈亏平衡）"
    :count-text="countText"
  >
    <div v-if="hasFilter" class="yfn-toolbar-group" style="margin-bottom: 8px">
      <BaBadge :text="`已筛选：${filterSummary}`" tone="info" />
      <button type="button" class="yfn-btn" @click="emit('resetFilter')">重置筛选</button>
    </div>

    <BaDataTable
      :columns="columns"
      :rows="filteredRows"
      :page-size="15"
      :query="pinnedQ"
      :sort="{ key: 'sales', dir: 'desc' }"
      :is-mobile="isMobile"
      row-clickable
      @update:query="(q) => emit('updateQuery', q)"
      @row-click="(r) => go('breakeven', { q: r.asin })"
    >
      <template #cell="{ col, row, formatted }">
        <BaBadge v-if="col.key === 'cls'" :text="`${row.cls}类`" :tone="clsTone(row.cls)" />
        <span v-else-if="col.key === 'profit'" :class="row.profit >= 0 ? 'yfn-num-pos' : 'yfn-num-neg'">
          {{ fmt.cny(row.profit) }}
        </span>
        <BaBadge
          v-else-if="col.key === 'cause'"
          :text="row.cause || '赚钱'"
          :tone="row.cause ? (row.cause === '怎么都亏' ? 'neg' : 'warn') : 'pos'"
        />
        <BaSparkline
          v-else-if="col.key === 'lastMonthProfit'"
          :values="row.monthProfits"
          :months="computed.clearanceMonths"
        />
        <template v-else-if="col.key === 'flagText'">
          <BaBadge v-if="row.flagText" :text="row.flagText" :tone="String(row.flagText).includes('清仓') ? 'neg' : 'warn'" />
          <span v-else>—</span>
        </template>
        <template v-else>{{ formatted }}</template>
      </template>

      <template #card="{ row }">
        <div class="yfn-mcard is-clickable" @click="go('breakeven', { q: row.asin })">
          <div class="yfn-mcard-head">
            <div class="yfn-flags">
              <span class="yfn-mcard-title">{{ row.asin }}</span>
              <BaBadge :text="`${row.cls}类`" :tone="clsTone(row.cls)" />
              <span v-if="row.manager" class="yfn-note">{{ row.manager }}</span>
            </div>
            <BaBadge
              :text="row.cause || '赚钱'"
              :tone="row.cause ? (row.cause === '怎么都亏' ? 'neg' : 'warn') : 'pos'"
            />
          </div>
          <div class="yfn-mcard-sub">{{ row.title || '—' }}</div>
          <div class="yfn-mcard-grid">
            <div class="yfn-mcard-kv">
              <span class="yfn-mcard-k">销售额</span>
              <span class="yfn-mcard-v">{{ fmt.cny(row.sales) }}</span>
            </div>
            <div class="yfn-mcard-kv">
              <span class="yfn-mcard-k">净利润</span>
              <span class="yfn-mcard-v">{{ fmt.cny(row.profit) }} ({{ fmt.pct(row.margin) }})</span>
            </div>
            <div class="yfn-mcard-kv">
              <span class="yfn-mcard-k">广告费</span>
              <span class="yfn-mcard-v">{{ fmt.cny(row.ad) }}</span>
            </div>
            <div class="yfn-mcard-kv">
              <span class="yfn-mcard-k">退款额</span>
              <span class="yfn-mcard-v">{{ fmt.cny(row.refund) }}</span>
            </div>
          </div>
          <div class="yfn-mcard-foot">
            <BaSparkline :values="row.monthProfits" :months="computed.clearanceMonths" show-nums />
            <span>{{ row.flagText ? `${row.flagText} · ${row.action}` : row.action }}</span>
          </div>
        </div>
      </template>
    </BaDataTable>
  </BaCollapsible>
</template>
