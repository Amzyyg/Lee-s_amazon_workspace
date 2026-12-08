<script setup lang="ts">
// One info line for an FBA panel, following the Sales info bar: row count, the applied date range, completeness
// and data-as-of, the warning count, the carried scope, then the tools (scope & source, columns, reload).
// Only static explanation, applied-scope chips and full provenance go into the popover; a completeness gap, a
// warning count, the carried scope and its clear/back actions stay on the line.
import { computed } from 'vue'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import ProvenanceBar from '../../components/layout/ProvenanceBar.vue'
import type { ScopeChip } from '../../components/layout/scope'
import ColumnGroupChooser from '../../components/table/ColumnGroupChooser.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import type { MetricGroupDef } from '../../config/metrics'
import { t } from '../../i18n'
import type { ResponseMeta } from '../../types/common'
import { formatCount, formatTimestamp } from '../../utils/format'

const props = defineProps<{
  meta: ResponseMeta | null
  count: number | null
  chips: ScopeChip[]
  provisional: boolean
  /** Applied range; only the ledger tabs show it. */
  range: { start: string; end: string } | null
  /** Carried exact identity from the source tab, if any. */
  carried: ScopeChip | null
  carryRegion: string
  carryAccount: string | null
  /** Label of the "back to source tab" action; empty when there is no carried scope. */
  backLabel: string
  /** Static mode note plus the source limitations that no longer take a paragraph. */
  notes: string[]
  subtitle: string
  loading: boolean
  groups: readonly MetricGroupDef[]
  modelValue: string[]
}>()
const emit = defineEmits<{
  reload: []
  clearCarry: []
  backToSource: []
  'update:modelValue': [value: string[]]
}>()

const completenessTone = computed(() => {
  switch (props.meta?.completeness) {
    case 'complete':
      return 'success' as const
    case 'partial':
      return 'warning' as const
    default:
      return 'neutral' as const
  }
})

const completenessLabel = computed(() => {
  switch (props.meta?.completeness) {
    case 'complete':
      return t('provenance.complete')
    case 'partial':
      return t('provenance.partial')
    case 'unavailable':
      return t('provenance.unavailable')
    default:
      return ''
  }
})
</script>

<template>
  <div class="fb-info">
    <span>
      <span class="fb-info__k">{{ t('provenance.count') }}</span>
      <strong class="yfn-num">{{ formatCount(count) ?? t('provenance.countUnavailable') }}</strong>
    </span>

    <span v-if="range" class="fb-chip yfn-num" :title="t('filter.dateRange')">{{ range.start }} ~ {{ range.end }}</span>

    <template v-if="meta">
      <TagBadge :tone="completenessTone" :label="completenessLabel" />
      <span><span class="fb-info__k">{{ t('provenance.asOf') }}</span> {{ formatTimestamp(meta.asOf) ?? t('provenance.asOfUnknown') }}</span>
      <el-popover v-if="meta.warnings.length > 0" trigger="click" placement="bottom-start" :width="360">
        <template #reference>
          <button type="button" class="fb-chip fb-chip--warn">{{ t('provenance.warnings', { count: meta.warnings.length }) }}</button>
        </template>
        <ul class="fb-pop">
          <li v-for="(warning, index) in meta.warnings" :key="index">{{ warning }}</li>
        </ul>
      </el-popover>
    </template>

    <span v-if="carried" class="fb-chip fb-chip--info fb-chip--carry">
      <strong>{{ carried.label }}</strong>
      <span>{{ carried.value }}</span>
      <span v-if="carryRegion" class="fb-info__note">{{ t('fba.carry.regionNote', { region: carryRegion }) }}</span>
      <el-tooltip :content="t('fba.carry.accountHint', { account: carryAccount ?? '' })" placement="top">
        <span class="fb-info__account">{{ t('fba.carry.account') }}</span>
      </el-tooltip>
      <el-button link @click="emit('clearCarry')">{{ t('fba.carry.clear') }}</el-button>
      <el-button link @click="emit('backToSource')">{{ backLabel }}</el-button>
    </span>

    <span class="fb-info__tools">
      <el-popover trigger="click" placement="bottom-end" :width="520" popper-class="fb-pop-popper">
        <template #reference>
          <button type="button" class="fb-chip">{{ t('fba.scopeSource') }}</button>
        </template>
        <div class="fb-pop">
          <p class="fb-pop__p">{{ subtitle }}</p>
          <p v-for="note in notes" :key="note" class="fb-pop__p">{{ note }}</p>
          <AppliedScope :chips="chips" :provisional="provisional" />
          <ProvenanceBar :meta="meta" :count="count" />
        </div>
      </el-popover>
      <ColumnGroupChooser :groups="groups" :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)" />
      <el-tooltip :content="t('fba.reload.hint')" placement="top">
        <el-button :disabled="loading" @click="emit('reload')">{{ t('fba.reload') }}</el-button>
      </el-tooltip>
    </span>
  </div>
</template>
