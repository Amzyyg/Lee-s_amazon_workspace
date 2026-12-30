<script setup lang="ts">
import { computed, ref } from 'vue'
import './consoleChat.css'
import type { ResearchSession } from '../research/useResearchAgent'
import type { Session as VocSession } from '../voc/useVocAgent'
import ConsoleReportPanel from './ConsoleReportPanel.vue'
import PackageReportView from './PackageReportView.vue'
import { selectCoreColumns, type CoreColumnSelection } from './consoleSpaces'
import {
  describeZeroRowsNotice,
  formatCellValue,
  formatDisplayTime,
  type InternalQueryColumn,
  type SourceQuerySlot,
} from './internalData'
import type { PackageRun } from './packageTypes'
import type { AgentId, ExportFormat } from './useAgentConsole'

export type ArtifactPaneKind = 'agent' | 'package' | 'internal'

const props = withDefaults(
  defineProps<{
    kind: ArtifactPaneKind
    full: boolean
    // Agent report props
    agentId?: AgentId
    researchSession?: ResearchSession | null
    vocSession?: VocSession | null
    reportTab?: 'onepage' | 'full'
    onePageHtml?: string
    onePageLoading?: boolean
    onePageError?: string
    downloading?: boolean
    downloadError?: string
    // Package report props
    packageRun?: PackageRun | null
    // Internal data result props
    internalSlot?: SourceQuerySlot | null
    jijiaSlot?: SourceQuerySlot | null
    jijiaPreview?: boolean
    delayedDatasetKeys?: readonly string[]
  }>(),
  {
    agentId: 'category',
    researchSession: null,
    vocSession: null,
    reportTab: 'onepage',
    onePageHtml: '',
    onePageLoading: false,
    onePageError: '',
    downloading: false,
    downloadError: '',
    packageRun: null,
    internalSlot: null,
    jijiaSlot: null,
    jijiaPreview: false,
    delayedDatasetKeys: () => [],
  },
)

const emit = defineEmits<{
  (e: 'update:report-tab', value: 'onepage' | 'full'): void
  (e: 'toggle-full'): void
  (e: 'close'): void
  (e: 'download', format: ExportFormat): void
  (e: 'reload-onepage'): void
  (e: 'locate-step', stepId: string): void
}>()

const showMoreInternalCols = ref(false)
const showMoreJijiaCols = ref(false)

const delayedSet = computed(() => new Set(props.delayedDatasetKeys))

const internalCols = computed<CoreColumnSelection>(() =>
  selectCoreColumns(props.internalSlot?.result?.columns ?? [], 6),
)
const jijiaCols = computed<CoreColumnSelection>(() =>
  selectCoreColumns(props.jijiaSlot?.result?.columns ?? [], 6),
)

const showAllInternalEffective = computed(() => props.full || showMoreInternalCols.value)
const showAllJijiaEffective = computed(() => props.full || showMoreJijiaCols.value)

function isExtraCol(col: InternalQueryColumn, sel: CoreColumnSelection): boolean {
  return sel.extraIds.has(col.id)
}

function slotHasContent(slot: SourceQuerySlot | null | undefined): boolean {
  if (!slot) return false
  return Boolean(slot.result || slot.error || slot.loading)
}

function isPartialSlot(slot: SourceQuerySlot | null | undefined): boolean {
  const res = slot?.result
  if (!res) return false
  return res.state === 'incomplete' || res.truncated
}

function slotStateChip(slot: SourceQuerySlot | null | undefined): { text: string; cls: string } | null {
  const res = slot?.result
  if (!res) return null
  if (res.state === 'incomplete' || res.truncated) return { text: '部分结果', cls: 'chip-warn' }
  if (res.state === 'empty') return { text: '无匹配数据', cls: '' }
  return { text: '已返回', cls: 'chip-ok' }
}

const internalTitle = computed(() => {
  const hasInt = slotHasContent(props.internalSlot)
  const hasJj = slotHasContent(props.jijiaSlot)
  if (hasInt && hasJj) return '内部库与积加查询结果'
  if (hasJj) return props.jijiaSlot?.capabilityLabel || '积加只读查询结果'
  return props.internalSlot?.capabilityLabel || '内部库查询结果'
})
</script>

<template>
  <!-- 1. Package Report -->
  <section
    v-if="kind === 'package' && packageRun?.report"
    class="report-area ac-artifact-pane"
    :class="{ 'is-expanded': full }"
    aria-label="功能包报告面板"
  >
    <header class="rep-head">
      <div class="ctl-grp">
        <button
          type="button"
          class="btn btn-sm narrow-back-btn"
          aria-label="返回步骤"
          @click="emit('close')"
        >
          ← 返回
        </button>
        <strong class="ac-art-title" :title="packageRun.report.title">{{ packageRun.report.title }}</strong>
      </div>
      <div class="ctl-grp">
        <button
          type="button"
          class="btn btn-sm"
          data-expand-btn="true"
          :aria-pressed="full ? 'true' : 'false'"
          :aria-label="full ? '还原窄栏' : '一键放大'"
          @click="emit('toggle-full')"
        >
          {{ full ? '还原窄栏' : '一键放大' }}
        </button>
        <button
          type="button"
          class="btn btn-sm"
          aria-label="收起报告面板"
          @click="emit('close')"
        >
          收起
        </button>
      </div>
    </header>
    <div class="rep-scroll">
      <PackageReportView
        :report="packageRun.report"
        :steps="packageRun.steps"
        :run-state="packageRun.state"
        :run-gaps="packageRun.gaps"
        :updated-at="packageRun.updatedAt"
        @locate-step="emit('locate-step', $event)"
      />
    </div>
  </section>

  <!-- 2. Internal Data & Jijia Stacked Results -->
  <section
    v-else-if="kind === 'internal'"
    class="report-area ac-artifact-pane"
    :class="{ 'is-expanded': full }"
    aria-label="内部数据查询结果面板"
  >
    <header class="rep-head">
      <div class="ctl-grp">
        <button
          type="button"
          class="btn btn-sm narrow-back-btn"
          aria-label="返回查询条件"
          @click="emit('close')"
        >
          ← 返回
        </button>
        <strong class="ac-art-title" :title="internalTitle">{{ internalTitle }}</strong>
      </div>
      <div class="ctl-grp">
        <button
          type="button"
          class="btn btn-sm"
          data-expand-btn="true"
          :aria-pressed="full ? 'true' : 'false'"
          :aria-label="full ? '还原窄栏' : '一键放大'"
          @click="emit('toggle-full')"
        >
          {{ full ? '还原窄栏' : '一键放大' }}
        </button>
        <button
          type="button"
          class="btn btn-sm"
          aria-label="收起结果面板"
          @click="emit('close')"
        >
          收起
        </button>
      </div>
    </header>

    <div class="rep-scroll ac-art-body">
      <div class="ac-split-tip" role="note">
        <span><strong>口径声明：</strong>两边口径不同，未合并，不设跨源合计。</span>
        <span v-if="full && (internalCols.hasExtra || jijiaCols.hasExtra)" class="tag tag-brand">已显示全部列</span>
      </div>

      <!-- Upper Block: Internal DB -->
      <article v-if="slotHasContent(internalSlot)" class="ac-art-card ac-art-card--db" aria-label="内部库查询结果">
        <header class="ac-art-card-hd">
          <div class="ctl-grp">
            <span class="chip chip-brand">内部库（只读）</span>
            <strong>{{ internalSlot?.capabilityLabel || '内部库' }}</strong>
            <span v-if="internalSlot?.reused" class="tag tag-brand">复用已查</span>
            <span v-if="slotStateChip(internalSlot)" class="chip" :class="slotStateChip(internalSlot)!.cls">
              {{ slotStateChip(internalSlot)!.text }}
            </span>
            <span
              v-if="internalSlot?.capabilityId && delayedSet.has(internalSlot.capabilityId)"
              class="chip chip-warn"
            >
              数据延迟
            </span>
          </div>
          <span v-if="internalSlot?.result" class="num ac-art-row-cnt">
            {{ internalSlot.result.rows.length }} 行 · {{ internalSlot.result.columns.length }} 列
          </span>
        </header>

        <div v-if="internalSlot?.loading" class="ac-art-empty" role="status">
          正在查询内部库…
        </div>
        <div v-else-if="internalSlot?.error" class="inline-banner is-err" role="alert">
          <span>{{ internalSlot.error }}</span>
        </div>
        <template v-else-if="internalSlot?.result">
          <div class="ac-art-meta">
            <span><strong>范围：</strong>{{ internalSlot.result.scope || '未标明' }}</span>
            <span><strong>数据时间：</strong><span class="num">{{ formatDisplayTime(internalSlot.result.asOf) }}</span></span>
            <span><strong>查询时间：</strong><span class="num">{{ formatDisplayTime(internalSlot.result.fetchedAt) }}</span></span>
          </div>

          <div v-if="isPartialSlot(internalSlot)" class="inline-banner" role="status">
            <span><strong>部分结果：</strong>本次内部库返回不完整或已截断，空缺值显示为“—”，不代表 0。</span>
          </div>

          <div v-if="internalSlot.result.gaps.length > 0" class="inline-banner" role="status">
            <strong>数据缺口与口径提示：</strong>
            <ul class="ac-art-gap-list">
              <li v-for="(gap, gIdx) in internalSlot.result.gaps" :key="gIdx">{{ gap }}</li>
            </ul>
          </div>

          <div
            v-if="internalSlot.result.rows.length === 0"
            :class="describeZeroRowsNotice(internalSlot.result).isWarning ? 'inline-banner' : 'ac-art-empty'"
            :role="describeZeroRowsNotice(internalSlot.result).isWarning ? 'status' : undefined"
          >
            {{ describeZeroRowsNotice(internalSlot.result).text }}
          </div>

          <div
            v-else
            class="ac-wide-table-wrap"
            :class="{ 'is-show-all': showAllInternalEffective }"
          >
            <table class="ac-wide-table">
              <thead>
                <tr>
                  <th
                    v-for="col in internalSlot.result.columns"
                    :key="col.id"
                    scope="col"
                    :class="{ 'ac-extra-col': isExtraCol(col, internalCols) }"
                  >
                    {{ col.label }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rIdx) in internalSlot.result.rows" :key="rIdx">
                  <td
                    v-for="col in internalSlot.result.columns"
                    :key="col.id"
                    :class="{
                      'ac-extra-col': isExtraCol(col, internalCols),
                      'is-num': formatCellValue(row[col.id]).isNumeric,
                      'is-empty': formatCellValue(row[col.id]).isEmpty,
                    }"
                  >
                    {{ formatCellValue(row[col.id]).text }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div
            v-if="internalCols.hasExtra && !full && internalSlot.result.rows.length > 0"
            class="ac-art-col-hint"
          >
            <span v-if="!showMoreInternalCols">
              当前展示 {{ internalCols.coreColumns.length }} 个核心列，已折叠其余 {{ internalCols.extraColumns.length }} 列。
            </span>
            <span v-else>已展开内部库全部 {{ internalSlot.result.columns.length }} 列。</span>
            <button
              type="button"
              class="btn btn-sm"
              :aria-pressed="showMoreInternalCols ? 'true' : 'false'"
              @click="showMoreInternalCols = !showMoreInternalCols"
            >
              {{ showMoreInternalCols ? '收起次要列' : '展开更多列' }}
            </button>
          </div>
        </template>
      </article>

      <!-- Lower Block: Jijia Read-Only (Strictly Stacked Below Internal DB) -->
      <article v-if="slotHasContent(jijiaSlot)" class="ac-art-card ac-art-card--jj" aria-label="积加查询结果">
        <header class="ac-art-card-hd">
          <div class="ctl-grp">
            <span class="chip chip-info">积加只读</span>
            <strong>{{ jijiaSlot?.capabilityLabel || '积加自有只读' }}</strong>
            <span v-if="jijiaPreview" class="chip chip-warn">模拟数据</span>
            <span v-if="slotStateChip(jijiaSlot)" class="chip" :class="slotStateChip(jijiaSlot)!.cls">
              {{ slotStateChip(jijiaSlot)!.text }}
            </span>
          </div>
          <span v-if="jijiaSlot?.result" class="num ac-art-row-cnt">
            {{ jijiaSlot.result.rows.length }} 行 · {{ jijiaSlot.result.columns.length }} 列
          </span>
        </header>

        <div v-if="jijiaSlot?.loading" class="ac-art-empty" role="status">
          正在查询积加…
        </div>
        <div v-else-if="jijiaSlot?.error" class="inline-banner is-err" role="alert">
          <span>{{ jijiaSlot.error }}</span>
        </div>
        <template v-else-if="jijiaSlot?.result">
          <div class="ac-art-meta">
            <span><strong>范围：</strong>{{ jijiaSlot.result.scope || '未标明' }}</span>
            <span><strong>数据时间：</strong><span class="num">{{ formatDisplayTime(jijiaSlot.result.asOf) }}</span></span>
            <span><strong>查询时间：</strong><span class="num">{{ formatDisplayTime(jijiaSlot.result.fetchedAt) }}</span></span>
          </div>

          <div v-if="isPartialSlot(jijiaSlot)" class="inline-banner" role="status">
            <span><strong>部分结果：</strong>本次积加返回不完整或已截断，不可据此判定无匹配或销量为 0。</span>
          </div>

          <div v-if="jijiaSlot.result.gaps.length > 0" class="inline-banner" role="status">
            <strong>数据缺口与口径提示：</strong>
            <ul class="ac-art-gap-list">
              <li v-for="(gap, gIdx) in jijiaSlot.result.gaps" :key="gIdx">{{ gap }}</li>
            </ul>
          </div>

          <div
            v-if="jijiaSlot.result.rows.length === 0"
            :class="describeZeroRowsNotice(jijiaSlot.result).isWarning ? 'inline-banner' : 'ac-art-empty'"
            :role="describeZeroRowsNotice(jijiaSlot.result).isWarning ? 'status' : undefined"
          >
            {{ describeZeroRowsNotice(jijiaSlot.result).text }}
          </div>

          <div
            v-else
            class="ac-wide-table-wrap"
            :class="{ 'is-show-all': showAllJijiaEffective }"
          >
            <table class="ac-wide-table">
              <thead>
                <tr>
                  <th
                    v-for="col in jijiaSlot.result.columns"
                    :key="col.id"
                    scope="col"
                    :class="{ 'ac-extra-col': isExtraCol(col, jijiaCols) }"
                  >
                    {{ col.label }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rIdx) in jijiaSlot.result.rows" :key="rIdx">
                  <td
                    v-for="col in jijiaSlot.result.columns"
                    :key="col.id"
                    :class="{
                      'ac-extra-col': isExtraCol(col, jijiaCols),
                      'is-num': formatCellValue(row[col.id]).isNumeric,
                      'is-empty': formatCellValue(row[col.id]).isEmpty,
                    }"
                  >
                    {{ formatCellValue(row[col.id]).text }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div
            v-if="jijiaCols.hasExtra && !full && jijiaSlot.result.rows.length > 0"
            class="ac-art-col-hint"
          >
            <span v-if="!showMoreJijiaCols">
              当前展示 {{ jijiaCols.coreColumns.length }} 个核心列，已折叠其余 {{ jijiaCols.extraColumns.length }} 列。
            </span>
            <span v-else>已展开积加全部 {{ jijiaSlot.result.columns.length }} 列。</span>
            <button
              type="button"
              class="btn btn-sm"
              :aria-pressed="showMoreJijiaCols ? 'true' : 'false'"
              @click="showMoreJijiaCols = !showMoreJijiaCols"
            >
              {{ showMoreJijiaCols ? '收起次要列' : '展开更多列' }}
            </button>
          </div>
        </template>
      </article>

      <div v-if="!slotHasContent(internalSlot) && !slotHasContent(jijiaSlot)" class="ac-art-empty" role="status">
        暂无已返回的查询结果，请在左侧选择数据集并发起查询。
      </div>
    </div>
  </section>

  <!-- 3. Agent Report (Research ①② & VOC) -->
  <div v-else class="ac-art-agent-wrap" data-console-chat :class="{ 'is-expanded': full }">
    <div v-if="downloadError" class="inline-banner is-err ac-dl-err" role="alert">
      <span>{{ downloadError }}</span>
    </div>
    <ConsoleReportPanel
      :agent-id="agentId"
      :research-session="researchSession"
      :voc-session="vocSession"
      :tab="reportTab"
      :full="full"
      :one-page-html="onePageHtml"
      :one-page-loading="onePageLoading"
      :one-page-error="onePageError"
      :downloading="downloading"
      @update:tab="emit('update:report-tab', $event)"
      @toggle-full="emit('toggle-full')"
      @close="emit('close')"
      @download="emit('download', $event)"
      @reload-onepage="emit('reload-onepage')"
    />
  </div>
</template>
