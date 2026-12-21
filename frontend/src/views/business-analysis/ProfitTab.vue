<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fmt } from './baFormat'
import BaActionsPanel from './components/BaActionsPanel.vue'
import BaChart from './components/BaChart.vue'
import BaCollapsible from './components/BaCollapsible.vue'
import BaDataTable from './components/BaDataTable.vue'
import BaKpiGrid from './components/BaKpiGrid.vue'
import BaNote from './components/BaNote.vue'
import BaPanel from './components/BaPanel.vue'
import BaVerdict from './components/BaVerdict.vue'
import type { BaKpiItem, BaTableColumn } from './baUiTypes'
import type { BaTabProps } from './tabRegistry'
import {
  PROFIT_GRAIN_OPTIONS,
  buildAnomalyBarOption,
  buildFxStackedOption,
  buildHundredStackOption,
  buildMarginBridgeOption,
  buildProfitActions,
  buildReconOption,
  buildTrendOption,
  buildWaterfallOption,
  shortYm,
  type ProfitAsinAnomalyRow,
  type ProfitComputed,
} from './tab-profit'

const props = defineProps<BaTabProps<ProfitComputed, 'profit'>>()

const curMode = ref<'excluding_pln' | 'all_currencies'>(
  props.state.site === 'PL' ? 'all_currencies' : 'excluding_pln',
)
const chosenMonth = ref<string>(props.computed.lastMonth)
const costView = ref<'h100' | 'pct' | 'wan' | 'trend'>('h100')
const rankMode = ref<'drop' | 'loss'>('drop')

watch(
  () => [props.state.site, props.computed.months, props.computed.excl.length] as const,
  ([site, months, exclLen]) => {
    if (site === 'PL' && exclLen === 0) curMode.value = 'all_currencies'
    if (months.length && !months.includes(chosenMonth.value)) {
      chosenMonth.value = months[months.length - 1]!
    }
  },
  { immediate: true },
)

const wfList = computed(() => (curMode.value === 'excluding_pln' ? props.computed.excl : props.computed.allCur))
const activeOpsMap = computed(() => (curMode.value === 'excluding_pln' ? props.computed.opsMap : props.computed.opsAllMap))
const firstLabel = computed(() => shortYm(props.computed.firstMonth))
const lastLabel = computed(() => shortYm(props.computed.lastMonth))
const monthSpanLabel = computed(() =>
  props.computed.firstMonth && props.computed.lastMonth && props.computed.firstMonth !== props.computed.lastMonth
    ? `${firstLabel.value.replace('月', '')}–${lastLabel.value}`
    : lastLabel.value,
)

const wFirst = computed(() => wfList.value.find((w) => w.month === props.computed.firstMonth) ?? wfList.value[0] ?? null)
const wLast = computed(
  () => wfList.value.find((w) => w.month === props.computed.lastMonth) ?? wfList.value[wfList.value.length - 1] ?? null,
)
const chosen = computed(() => wfList.value.find((w) => w.month === chosenMonth.value) ?? wLast.value)

const fxHit = computed(() => (chosen.value ? props.computed.calcFxHit(chosen.value) : null))
const fxLast = computed(() => (wLast.value ? props.computed.calcFxHit(wLast.value) : fxHit.value))

const opsChosenWan = computed(() => {
  const c = chosen.value
  if (!c) return 0
  return Number(((activeOpsMap.value[c.month] || 0) / 10000).toFixed(1))
})

const plnSeparateInfo = computed(() => {
  const c = chosen.value
  if (!c) return null
  const exRow = props.computed.excl.find((w) => w.month === c.month)
  const allRow = props.computed.allCur.find((w) => w.month === c.month)
  if (!exRow || !allRow) return null
  return {
    month: c.month,
    salesDiff: Number((allRow.sales_ex_vat_wan - exRow.sales_ex_vat_wan).toFixed(1)),
    profitDiff: Number((allRow.profit_wan - exRow.profit_wan).toFixed(1)),
    marginDiff: Number((allRow.margin - exRow.margin).toFixed(1)),
  }
})

const promoMonthNotes = computed(() =>
  wfList.value.map((w) => `${w.month}：促销折扣已在销售额中扣除，占 ${Math.abs(w.promo_in_sales ?? 0).toFixed(1)}%`),
)

const verdictInfo = computed(() => {
  const c = chosen.value
  const wf0 = wFirst.value
  const wfEnd = wLast.value
  if (!c) {
    return {
      text: '当前筛选条件下暂无已发布的财务 063 月度结算数据。',
      tone: 'warn' as const,
      statusText: '暂无结算',
    }
  }
  const cLabel = shortYm(c.month)
  const scope = props.state.site === 'ALL' ? '全欧' : props.state.site
  const tone = c.profit_wan >= 0 ? ('pos' as const) : ('neg' as const)
  const statusText = c.profit_wan >= 0 ? `${cLabel}盈利` : `${cLabel}亏损预警`
  if (!wf0 || c.month === wf0.month) {
    const cmpPart =
      wfEnd && wfEnd.month !== c.month
        ? `；后续至 ${shortYm(wfEnd.month)} 利润率变为 ${wfEnd.margin.toFixed(1)}%（${wfEnd.profit_wan.toFixed(1)}万）`
        : ''
    return {
      text: `${scope} ${cLabel}财务不含税销售 ${c.sales_ex_vat_wan.toFixed(1)} 万，结算净利 ${c.profit_wan >= 0 ? '+' : ''}${c.profit_wan.toFixed(1)} 万（利润率 ${c.margin.toFixed(1)}%）：采购占 ${(-c.purchase).toFixed(1)}%、广告占 ${(-c.ads).toFixed(1)}%${cmpPart}。`,
      tone,
      statusText,
    }
  }
  const mDiff = c.margin - wf0.margin
  const adsDiff = -c.ads - -wf0.ads
  const purDiff = -c.purchase - -wf0.purchase
  const fxPts = fxHit.value?.totalPts ?? 0
  return {
    text: `${scope} ${cLabel}财务结算净利 ${c.profit_wan >= 0 ? '+' : ''}${c.profit_wan.toFixed(1)} 万（利润率 ${c.margin.toFixed(1)}%），较 ${shortYm(wf0.month)} ${wf0.margin.toFixed(1)}%（${wf0.profit_wan >= 0 ? '+' : ''}${wf0.profit_wan.toFixed(1)}万）${mDiff <= 0 ? `回落 ${Math.abs(mDiff).toFixed(1)}` : `提升 ${mDiff.toFixed(1)}`} 个百分点：广告占比${adsDiff >= 0 ? `上升 ${adsDiff.toFixed(1)}` : `下降 ${Math.abs(adsDiff).toFixed(1)}`} 个百分点、采购占比${purDiff >= 0 ? `上升 ${purDiff.toFixed(1)}` : `下降 ${Math.abs(purDiff).toFixed(1)}`} 个百分点，叠加汇率估算影响 ${fxPts > 0 ? '-' : '+'}${Math.abs(fxPts).toFixed(2)} 个百分点。`,
    tone,
    statusText,
  }
})

const kpiItems = computed<BaKpiItem[]>(() => {
  const c = chosen.value
  if (!c) return []
  const fx = fxHit.value
  const fxPts = fx?.totalPts ?? 0
  const opsLabel = curMode.value === 'excluding_pln' && props.state.site === 'ALL' ? '经营净利(不含PL)' : '经营净利(072)'
  return [
    {
      key: 'sales',
      label: `${c.month} 不含税销售`,
      value: `${c.sales_ex_vat_wan.toFixed(1)}万`,
      sub: curMode.value === 'excluding_pln' ? '已剔除 PLN' : '含全部币种',
      tone: 'pos',
      statusWord: '结算',
    },
    {
      key: 'fin',
      label: `${c.month} 财务净利`,
      value: `${c.profit_wan.toFixed(1)}万`,
      sub: `利润率 ${c.margin.toFixed(1)}%`,
      tone: c.profit_wan >= 0 ? 'pos' : 'neg',
      statusWord: c.profit_wan >= 0 ? '盈利' : '亏损',
    },
    {
      key: 'ops',
      label: `${c.month} ${opsLabel}`,
      value: `${opsChosenWan.value.toFixed(1)}万`,
      sub: `口径差 ${(c.profit_wan - opsChosenWan.value).toFixed(1)}万`,
      tone: opsChosenWan.value >= 0 ? 'pos' : 'neg',
      statusWord: opsChosenWan.value >= 0 ? '盈利' : '亏损',
    },
    {
      key: 'fx',
      label: `汇率影响(估算 vs ${firstLabel.value})`,
      value: `${fxPts > 0 ? '-' : '+'}${Math.abs(fxPts).toFixed(2)} 个百分点`,
      sub: `约 ${(fx?.wanImpact ?? 0).toFixed(1)}万（采购头程 ${(fx?.cogsPct ?? 0).toFixed(1)}%）`,
      tone: fxPts > 0.2 ? 'neg' : 'pos',
      statusWord: fxPts > 0.2 ? '贬值侵蚀' : '平稳',
    },
  ]
})

const anomalyRows = computed(() => (rankMode.value === 'drop' ? props.computed.topDrop : props.computed.topNovLoss))
const actions = computed(() => buildProfitActions(props.computed, wFirst.value, wLast.value, fxLast.value, props.go))

const anomalyColumns = computed<ReadonlyArray<BaTableColumn<ProfitAsinAnomalyRow>>>(() => [
  { key: 'asin', label: 'ASIN', sortable: true },
  { key: 'title', label: '标题', wrapCard: true, format: (v) => String(v || '—').slice(0, 24) },
  { key: 's09', label: `${firstLabel.value}销售`, align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 's11', label: `${lastLabel.value}销售`, align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'm09', label: `${firstLabel.value}利润率`, align: 'right', sortable: true, format: (v) => fmt.pct(v as number | null) },
  { key: 'm11', label: `${lastLabel.value}利润率`, align: 'right', sortable: true, format: (v) => fmt.pct(v as number | null) },
  { key: 'profitDrop', label: `${firstLabel.value.replace('月', '')}→${lastLabel.value}利润变化`, align: 'right', sortable: true, format: (v) => fmt.signedCny(v as number) },
  { key: 'adShare11', label: `${lastLabel.value}广告占比`, align: 'right', sortable: true, format: (v) => fmt.pct(v as number | null) },
  { key: 'cogsChg', label: '头程采购占比变化', align: 'right', sortable: true, format: (v) => fmt.signedPct(v as number | null) },
])
</script>

<template>
  <BaVerdict
    :text="verdictInfo.text"
    :tone="verdictInfo.tone"
    :status-text="verdictInfo.statusText"
    meta="按结算·不含增值税"
  />

  <div v-if="state.site === 'PL' && props.computed.excl.length === 0" class="yfn-banner">
    <span>波兰站（PL）结算币种为 PLN，「剔除 PLN」下无记录，已自动切换为「全部币种」展示。</span>
  </div>

  <div class="yfn-toolbar">
    <div class="yfn-toolbar-group">
      <div class="yfn-seg">
        <button
          type="button"
          class="yfn-seg-btn"
          :class="{ 'is-active': curMode === 'excluding_pln' }"
          :disabled="state.site === 'PL' && props.computed.excl.length === 0"
          @click="curMode = 'excluding_pln'"
        >
          剔除 PLN(默认)
        </button>
        <button
          type="button"
          class="yfn-seg-btn"
          :class="{ 'is-active': curMode === 'all_currencies' }"
          @click="curMode = 'all_currencies'"
        >
          全部币种
        </button>
      </div>
      <div v-if="props.computed.months.length" class="yfn-seg">
        <button
          v-for="m in props.computed.months"
          :key="m"
          type="button"
          class="yfn-seg-btn"
          :class="{ 'is-active': chosen?.month === m }"
          @click="chosenMonth = m"
        >
          {{ shortYm(m) }}
        </button>
      </div>
    </div>

    <div class="yfn-toolbar-group">
      <span class="yfn-note">口径</span>
      <div class="yfn-seg">
        <button
          v-for="g in PROFIT_GRAIN_OPTIONS"
          :key="g.id"
          type="button"
          class="yfn-seg-btn"
          :class="{ 'is-active': state.grain === g.id }"
          @click="setQuery({ grain: g.id })"
        >
          {{ g.label }}
        </button>
      </div>
    </div>
  </div>

  <div class="yfn-panel" style="padding: 8px 11px">
    <div style="display: flex; flex-direction: column; gap: 3px">
      <BaNote text="数据说明：近月财务 063 日结算成本可能低于 ERP 月度利润表（如 11 月约低销售额的 1.2%），因此近月 063 利润读数可能略高于 ERP 月报。" />
      <BaNote
        v-if="plnSeparateInfo"
        :text="`波兰站 PLN 单列（${plnSeparateInfo.month}）：销售 ${plnSeparateInfo.salesDiff >= 0 ? '+' : ''}${plnSeparateInfo.salesDiff.toFixed(1)} 万，净利影响 ${plnSeparateInfo.profitDiff >= 0 ? '+' : ''}${plnSeparateInfo.profitDiff.toFixed(1)} 万（利润率 ${plnSeparateInfo.marginDiff >= 0 ? '+' : ''}${plnSeparateInfo.marginDiff.toFixed(1)} 个百分点）。`"
      />
    </div>
  </div>

  <BaKpiGrid v-if="kpiItems.length" :items="kpiItems" />

  <div v-if="wfList.length" class="yfn-story-grid">
    <BaPanel
      v-if="wFirst && wLast && wFirst.month !== wLast.month"
      :title="`${firstLabel}到${lastLabel}利润率为什么${wLast.margin - wFirst.margin <= 0 ? '掉了' : '变了'} ${Math.abs(wLast.margin - wFirst.margin).toFixed(1)} 个百分点？`"
      :note="`各成本项 ${firstLabel.replace('月', '')}→${lastLabel} 对利润率的影响（个百分点，向左红条=成本上升拖累）`"
    >
      <BaChart :option="(p) => buildMarginBridgeOption(wFirst!, wLast!, p)" label="利润率变动拆解桥" />
    </BaPanel>

    <BaPanel
      title="每卖 100 元（不含税），钱都被谁吃掉了？"
      :note="
        costView === 'h100'
          ? `${monthSpanLabel}每 100 元销售成本与净利去向对比`
          : costView === 'trend'
            ? `${monthSpanLabel}各成本项占比走势（重点标出采购与广告）`
            : `${chosen?.month ?? ''} 单月成本拆解瀑布图`
      "
    >
      <template #actions>
        <div class="yfn-seg">
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': costView === 'h100' }" @click="costView = 'h100'">百元去向</button>
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': costView === 'pct' }" @click="costView = 'pct'">单月瀑布%</button>
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': costView === 'wan' }" @click="costView = 'wan'">单月瀑布(万)</button>
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': costView === 'trend' }" @click="costView = 'trend'">占比走势</button>
        </div>
      </template>

      <BaChart
        v-if="costView === 'h100'"
        :option="(p) => buildHundredStackOption(wfList, p)"
        label="百元销售成本去向"
      />
      <BaChart
        v-else-if="costView === 'trend'"
        :option="(p) => buildTrendOption(wfList, p)"
        label="成本项占比走势"
      />
      <BaChart
        v-else-if="chosen"
        :option="(p) => buildWaterfallOption(chosen!, costView === 'wan' ? 'wan' : 'pct', p)"
        height="280px"
        label="单月成本拆解瀑布图"
      />

      <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 2px">
        <BaNote v-for="noteTxt in promoMonthNotes" :key="noteTxt" :text="noteTxt" />
      </div>
    </BaPanel>
  </div>

  <div v-if="wfList.length" class="yfn-story-grid">
    <BaPanel
      title="财务结算利润和经营下单利润对得上吗？"
      :note="`财务 063 按结算、不含增值税；经营 072 按下单（${curMode === 'excluding_pln' && state.site === 'ALL' ? '剔除 PL' : '匹配当前范围'}，单位：万元）`"
    >
      <BaChart
        :option="(p) => buildReconOption(wfList, activeOpsMap, curMode === 'excluding_pln' && state.site === 'ALL', p)"
        label="财务结算与经营下单利润对账"
      />
    </BaPanel>

    <BaPanel
      title="欧元与英镑汇率变动吃掉了多少利润（估算）？"
      :note="`上下分区展示汇率（无双轴），下方为 ${chosen?.month ?? ''} 较 ${firstLabel} 各币种估算冲击`"
    >
      <BaChart class="yfn-chart--short" :option="(p) => buildFxStackedOption(props.computed.fxMonths, props.computed.fxMap, p)" label="汇率走势" />
      <div v-if="fxHit" class="yfn-mcard-grid" style="margin-top: 8px">
        <div v-for="d in fxHit.details" :key="d.cur" class="yfn-mcard-kv">
          <span class="yfn-mcard-k">{{ d.cur }} ({{ fmt.pct(d.share, 0) }})</span>
          <span class="yfn-mcard-v is-wrap" :class="{ 'yfn-num-neg': d.pts > 0.05 }">
            {{ d.pts > 0 ? '-' : '+' }}{{ Math.abs(d.pts).toFixed(2) }} 个百分点
          </span>
        </div>
      </div>
    </BaPanel>
  </div>

  <BaPanel
    :title="`哪 15 个 ASIN 利润跌得最凶或${lastLabel}亏得最多？`"
    :note="`财务 063 口径折算人民币（剔除 PLN） · 点右上切换「利润跳水」与「${lastLabel}亏损」`"
  >
    <template #actions>
      <div class="yfn-seg">
        <button type="button" class="yfn-seg-btn" :class="{ 'is-active': rankMode === 'drop' }" @click="rankMode = 'drop'">
          {{ firstLabel.replace('月', '') }}→{{ lastLabel }}下滑 Top15
        </button>
        <button type="button" class="yfn-seg-btn" :class="{ 'is-active': rankMode === 'loss' }" @click="rankMode = 'loss'">
          {{ lastLabel }}净亏 Top15
        </button>
      </div>
    </template>
    <BaNote v-if="!anomalyRows.length" text="当前站点暂无财务 063 ASIN 异动记录。" />
    <BaChart
      v-else
      :option="(p) => buildAnomalyBarOption(anomalyRows, rankMode, props.computed.firstMonth, props.computed.lastMonth, p)"
      :height="`${Math.max(250, anomalyRows.length * 22 + 44)}px`"
      label="异动 ASIN 排行"
    />
  </BaPanel>

  <BaActionsPanel :items="actions" />

  <BaCollapsible title="异常商品 Top 15 明细与财务数据口径提示" count-text="15 个重点异动 ASIN + 4 项已知数据说明" :open="false">
    <BaDataTable
      :columns="anomalyColumns"
      :rows="anomalyRows"
      :page-size="15"
      :sort="{ key: rankMode === 'drop' ? 'profitDrop' : 'p11', dir: 'asc' }"
      :is-mobile="isMobile"
    >
      <template #cell="{ col, row, formatted }">
        <template v-if="col.key === 'asin'">
          <button
            v-if="(row as ProfitAsinAnomalyRow).hasTitle"
            type="button"
            class="yfn-link yfn-link-btn"
            @click.stop="go('pareto', { site: 'ALL', q: (row as ProfitAsinAnomalyRow).asin })"
          >
            {{ (row as ProfitAsinAnomalyRow).asin }}
          </button>
          <span v-else class="yfn-mono">{{ (row as ProfitAsinAnomalyRow).asin }}</span>
        </template>
        <span
          v-else-if="col.key === 'profitDrop'"
          :class="(row as ProfitAsinAnomalyRow).profitDrop < 0 ? 'yfn-num-neg' : 'yfn-num-pos'"
        >
          {{ formatted }}
        </span>
        <template v-else>{{ formatted }}</template>
      </template>
    </BaDataTable>

    <div class="yfn-mcard" style="margin-top: 10px">
      <div class="yfn-mcard-title">财务数据问题与口径说明</div>
      <ul style="margin: 4px 0 0; padding-left: 18px; font-size: 11.5px">
        <li>PLN 行采购成本约为销售额 10 倍，已默认剔除并单列对比</li>
        <li>ERP 月度表把各币种直接相加，原表总数不可直接用于人民币汇总</li>
        <li>SD 广告、汇兑损益字段在源表为 0，汇率影响为按各币种销售权重估算</li>
        <li>近月 063 日结算成本可能低于 ERP 月度报表（如 11 月约低销售额的 1.2%），近月 063 利润读数可能偏高</li>
      </ul>
    </div>
  </BaCollapsible>
</template>
