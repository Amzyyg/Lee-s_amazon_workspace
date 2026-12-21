<script setup lang="ts">
import { computed as vueComputed, nextTick, ref, watch } from 'vue'
import { useBaPalette } from './baColors'
import { fmt } from './baFormat'
import type { BaKpiItem, BaTableColumn } from './baUiTypes'
import BaActionsPanel from './components/BaActionsPanel.vue'
import BaAsinLinks from './components/BaAsinLinks.vue'
import BaBadge from './components/BaBadge.vue'
import BaCollapsible from './components/BaCollapsible.vue'
import BaDataTable from './components/BaDataTable.vue'
import BaKpiGrid from './components/BaKpiGrid.vue'
import BaPanel from './components/BaPanel.vue'
import BaVerdict from './components/BaVerdict.vue'
import type { BaTabProps } from './tabRegistry'
import QuadrantCharts from './QuadrantCharts.vue'
import {
  buildQuadrantActions,
  fmtRelBench,
  groupColor,
  QUADRANT_GROUP_MAP,
  QUADRANT_GROUPS,
  type QuadrantComputed,
  type QuadrantGroupId,
  type QuadrantItem,
} from './tab-quadrant'

const props = defineProps<BaTabProps<QuadrantComputed, 'quadrant'>>()

function isGroupId(v: string | undefined): v is QuadrantGroupId {
  return Boolean(v && v in QUADRANT_GROUP_MAP)
}

const palette = useBaPalette()
const detailRef = ref<InstanceType<typeof BaCollapsible> | null>(null)
const selectedGroup = ref<QuadrantGroupId | null>(
  isGroupId(props.state.params.group) ? props.state.params.group : null,
)
const detailOpen = ref(Boolean(selectedGroup.value))

watch(
  () => props.state.params.group,
  (g) => {
    const next = isGroupId(g) ? g : null
    selectedGroup.value = next
    if (next) detailOpen.value = true
  },
)

watch(
  () => props.state.site,
  () => {
    if (!isGroupId(props.state.params.group)) selectedGroup.value = null
  },
)

const winShort = vueComputed(() =>
  props.state.window === '3m' ? '近3月' : props.state.window === '12m' ? '近12月' : '近6月',
)
const winSpaced = vueComputed(() =>
  props.state.window === '3m' ? '近 3 月' : props.state.window === '12m' ? '近 12 月' : '近 6 月',
)

const totals = vueComputed(() => {
  const res = props.computed
  let totCur = 0
  let totPrev = 0
  let totProfit = 0
  for (const g of QUADRANT_GROUPS) {
    totCur += res.summary[g.id].cur
    totPrev += res.summary[g.id].prev
    totProfit += res.profitSums[g.id]
  }
  const yoy = totPrev > 0 ? totCur / totPrev - 1 : null
  const totMargin = totCur > 0 ? totProfit / totCur : null
  return { totCur, totPrev, totProfit, yoy, totMargin }
})

const verdictText = vueComputed(() => {
  const res = props.computed
  if (res.items.length === 0) return `当前筛选条件下暂无${winSpaced.value}与去年同期对比数据。`
  const { totCur, yoy } = totals.value
  const pot = res.summary.potential
  const dog = res.summary.dog
  const potM = pot.cur > 0 ? res.profitSums.potential / pot.cur : null
  return (
    `${winSpaced.value}销售 ${fmt.wan(totCur)}（同比 ${fmt.signedPct(yoy)}）：明星 ${res.summary.star.count} 个领跑盈利，` +
    `但潜力 ${pot.count} 个增收不增利（利润率仅 ${fmt.pct(potM)}），瘦狗 ${dog.count} 个双降需止血。`
  )
})

const verdictHealthy = vueComputed(() => {
  const m = totals.value.totMargin
  return m != null && m >= props.computed.marginLine
})

const verdictMeta = vueComputed(() => {
  const curWin = props.data.meta.windows.cur
  const range = curWin && curWin.length === 2 ? ` ${curWin[0]}~${curWin[1]}` : ''
  return `经营口径（${winShort.value}${range} vs 去年同期 · SKU×站点）`
})

const kpis = vueComputed<BaKpiItem[]>(() => {
  const res = props.computed
  const { totCur, totPrev, yoy, totMargin } = totals.value
  const pot = res.summary.potential
  const dog = res.summary.dog
  const oldCnt = res.summary.star.count + res.summary.cow.count + pot.count + dog.count
  const mTone: 'pos' | 'warn' | 'neg' =
    totMargin != null && totMargin >= res.marginLine
      ? 'pos'
      : totMargin != null && totMargin >= 0
        ? 'warn'
        : 'neg'
  const mWord =
    totMargin != null && totMargin >= res.marginLine
      ? '健康'
      : totMargin != null && totMargin >= 0
        ? '薄利'
        : '亏损'
  return [
    { label: `${winSpaced.value}销售额`, value: fmt.wan(totCur), sub: `去年同期 ${fmt.wan(totPrev)}`, tone: 'pos', statusWord: '规模' },
    {
      label: '整体同比增速',
      value: fmt.signedPct(yoy),
      sub: `差额 ${fmt.signedWan(totCur - totPrev)}`,
      tone: totCur >= totPrev ? 'pos' : 'neg',
      statusWord: totCur >= totPrev ? '上涨' : '下滑',
    },
    {
      label: '整体净利润率',
      value: fmt.pct(totMargin),
      sub: `健康分界线 ${fmt.pct(res.marginLine, 1)}`,
      tone: mTone,
      statusWord: mWord,
    },
    {
      label: '老品 / 新品 / 停售',
      value: `${oldCnt} / ${res.summary.new.count} / ${res.summary.ceased.count}`,
      sub: `明星 ${res.summary.star.count} · 瘦狗 ${dog.count}`,
    },
  ]
})

function groupMargin(gid: QuadrantGroupId): number | null {
  const s = props.computed.summary[gid]
  return s.cur > 0 ? props.computed.profitSums[gid] / s.cur : null
}

function pairBarPct(val: number, gid: QuadrantGroupId): string {
  const s = props.computed.summary[gid]
  const maxPair = Math.max(s.cur, s.prev, 1)
  return val > 0 ? `${Math.max(4, Math.round((val / maxPair) * 100))}%` : '0%'
}

function toggleGroupCard(gid: QuadrantGroupId): void {
  const next = selectedGroup.value === gid ? null : gid
  selectedGroup.value = next
  if (props.state.params.group) props.setParams({ group: next })
  if (next) {
    detailOpen.value = true
    detailRef.value?.setOpen(true)
  }
}

function selectGroupAndOpen(gid: QuadrantGroupId): void {
  selectedGroup.value = gid
  detailOpen.value = true
  detailRef.value?.setOpen(true)
  void nextTick(() => {
    detailRef.value?.scrollIntoView()
  })
}

function clearGroupFilter(): void {
  selectedGroup.value = null
  if (props.state.params.group) props.setParams({ group: null })
}

const actions = vueComputed(() => buildQuadrantActions(props.computed, selectGroupAndOpen, props.go))

const filteredRows = vueComputed(() =>
  selectedGroup.value ? props.computed.items.filter((it) => it.group === selectedGroup.value) : props.computed.items,
)

const countText = vueComputed(() =>
  selectedGroup.value
    ? `已筛「${QUADRANT_GROUP_MAP[selectedGroup.value].label}」${fmt.int(filteredRows.value.length)} 条`
    : `全部 ${fmt.int(filteredRows.value.length)} 条`,
)

const columns: ReadonlyArray<BaTableColumn<QuadrantItem>> = [
  { key: 'sku', label: 'SKU', sortable: true },
  { key: 'site', label: '站点', align: 'center', sortable: true },
  { key: 'asins', label: 'ASIN' },
  { key: 'group', label: '分组', sortable: true },
  { key: 'cur_sales', label: '本期销售', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'prev_sales', label: '去年同期', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  {
    key: 'sortGrowth',
    label: '同比/相对大盘',
    align: 'right',
    sortable: true,
    format: (_v, r) => (r.group === 'new' ? (r.relGrowth != null ? fmtRelBench(r.relGrowth) : '观察期') : fmt.signedPct(r.growth)),
  },
  { key: 'margin', label: '利润率', align: 'right', sortable: true, format: (v) => fmt.pct(v as number | null) },
  { key: 'priceChange', label: '原币均价变化', align: 'right', sortable: true, format: (v) => fmt.signedPct(v as number | null) },
  { key: 'adShare', label: '广告占比', align: 'right', sortable: true, format: (v) => fmt.pct(v as number | null) },
  { key: 'refundShare', label: '退款占比', align: 'right', sortable: true, format: (v) => fmt.pct(v as number | null) },
  { key: 'issue', label: '主要问题', sortable: true },
  { key: 'action', label: '建议动作' },
]
</script>

<template>
  <div style="display: flex; flex-direction: column; gap: inherit; min-width: 0">
    <BaVerdict
      :text="verdictText"
      :tone="verdictHealthy ? 'pos' : 'warn'"
      :status-text="verdictHealthy ? '增长健康' : '增收薄利'"
      :meta="verdictMeta"
    />

    <BaKpiGrid :items="kpis" />

    <BaPanel
      title="六个生命周期分组各自体量与利润如何？"
      note="单位：人民币（万元） · 点卡片筛选底部明细，点「看拆解」跳销量变化拆解"
    >
      <div class="yfn-group-grid">
        <div
          v-for="g in QUADRANT_GROUPS"
          :key="g.id"
          class="yfn-gcard"
          :class="{ 'is-selected': selectedGroup === g.id }"
          @click="toggleGroupCard(g.id)"
        >
          <div class="yfn-gcard-head">
            <div class="yfn-flags">
              <BaBadge :text="`${g.label} · ${g.statusWord}`" :tone="g.tone" />
            </div>
            <button type="button" class="yfn-btn" @click.stop="go('decomp', { group: g.id })">看拆解</button>
          </div>
          <div class="yfn-mcard-kv">
            <span class="yfn-mcard-title">{{ fmt.int(computed.summary[g.id].count) }} 条</span>
            <span class="yfn-note">利润率 {{ fmt.pct(groupMargin(g.id)) }}</span>
          </div>
          <div class="yfn-pairbar-row">
            <span class="yfn-note">今</span>
            <div class="yfn-pairbar-track">
              <div
                class="yfn-pairbar-fill"
                :style="{ width: pairBarPct(computed.summary[g.id].cur, g.id), background: groupColor(g.id, palette) }"
              />
            </div>
            <span class="yfn-mono">{{ fmt.wan(computed.summary[g.id].cur) }}</span>
          </div>
          <div class="yfn-pairbar-row">
            <span class="yfn-note">去</span>
            <div class="yfn-pairbar-track">
              <div
                class="yfn-pairbar-fill"
                :style="{ width: pairBarPct(computed.summary[g.id].prev, g.id), background: palette.muted }"
              />
            </div>
            <span class="yfn-mono">{{ fmt.wan(computed.summary[g.id].prev) }}</span>
          </div>
        </div>
      </div>
    </BaPanel>

    <QuadrantCharts :computed="computed" :is-mobile="isMobile" :go="go" />

    <BaActionsPanel :items="actions" />

    <BaCollapsible
      ref="detailRef"
      v-model:open="detailOpen"
      title="全部 SKU × 站点明细清单（点行跳销量变化拆解）"
      :count-text="countText"
    >
      <div v-if="selectedGroup" class="yfn-toolbar-group" style="margin-bottom: 8px">
        <BaBadge :text="`当前筛选：${QUADRANT_GROUP_MAP[selectedGroup].label}`" :tone="QUADRANT_GROUP_MAP[selectedGroup].tone" />
        <button type="button" class="yfn-btn" @click="clearGroupFilter">清除筛选</button>
      </div>

      <BaDataTable
        :columns="columns"
        :rows="filteredRows"
        :page-size="15"
        :sort="{ key: 'cur_sales', dir: 'desc' }"
        :is-mobile="isMobile"
        row-clickable
        @row-click="(r) => go('decomp', { sku: r.sku, site: r.site })"
      >
        <template #cell="{ col, row, formatted }">
          <BaAsinLinks v-if="col.key === 'asins'" :asins="row.asins" :max-show="2" @pick="(a) => go('pareto', { q: a })" />
          <span v-else-if="col.key === 'group'" class="yfn-flags">
            <BaBadge :text="QUADRANT_GROUP_MAP[row.group as QuadrantGroupId].label" :tone="QUADRANT_GROUP_MAP[row.group as QuadrantGroupId].tone" />
            <BaBadge v-if="row.newStatus" :text="row.newStatus" :tone="row.isRelisted ? 'warn' : undefined" />
          </span>
          <template v-else-if="col.key === 'issue'">
            <BaBadge v-if="row.issue !== '—'" :text="row.issue" tone="warn" />
            <span v-else>—</span>
          </template>
          <template v-else>{{ formatted }}</template>
        </template>

        <template #card="{ row }">
          <div class="yfn-mcard is-clickable" @click="go('decomp', { sku: row.sku, site: row.site })">
            <div class="yfn-mcard-head">
              <div class="yfn-flags">
                <span class="yfn-mcard-title">{{ row.sku }} · {{ row.site }}</span>
                <BaBadge :text="QUADRANT_GROUP_MAP[row.group as QuadrantGroupId].label" :tone="QUADRANT_GROUP_MAP[row.group as QuadrantGroupId].tone" />
                <BaBadge v-if="row.newStatus" :text="row.newStatus" :tone="row.isRelisted ? 'warn' : undefined" />
              </div>
              <BaBadge v-if="row.issue !== '—'" :text="row.issue" tone="warn" />
            </div>
            <div class="yfn-mcard-grid">
              <div class="yfn-mcard-kv"><span class="yfn-mcard-k">本期销售</span><span class="yfn-mcard-v">{{ fmt.cny(row.cur_sales) }}</span></div>
              <div class="yfn-mcard-kv"><span class="yfn-mcard-k">去年同期</span><span class="yfn-mcard-v">{{ fmt.cny(row.prev_sales) }}</span></div>
              <div class="yfn-mcard-kv">
                <span class="yfn-mcard-k">同比/相对</span>
                <span class="yfn-mcard-v">{{ row.group === 'new' ? (row.relGrowth != null ? fmtRelBench(row.relGrowth) : '观察期') : fmt.signedPct(row.growth) }}</span>
              </div>
              <div class="yfn-mcard-kv"><span class="yfn-mcard-k">净利润率</span><span class="yfn-mcard-v">{{ fmt.pct(row.margin) }}</span></div>
              <div class="yfn-mcard-kv"><span class="yfn-mcard-k">原币单价变化</span><span class="yfn-mcard-v">{{ fmt.signedPct(row.priceChange) }}</span></div>
              <div class="yfn-mcard-kv"><span class="yfn-mcard-k">广告 / 退款</span><span class="yfn-mcard-v">{{ fmt.pct(row.adShare) }} / {{ fmt.pct(row.refundShare) }}</span></div>
            </div>
            <div class="yfn-mcard-foot">
              <BaAsinLinks :asins="row.asins" :max-show="2" @pick="(a) => go('pareto', { q: a })" />
              <span>动作：{{ row.action }}</span>
            </div>
          </div>
        </template>
      </BaDataTable>
    </BaCollapsible>
  </div>
</template>
