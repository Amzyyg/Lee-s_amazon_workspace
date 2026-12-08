<script setup lang="ts">
import type { ScopeChip } from '../../components/layout/scope'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { ResponseMeta } from '../../types/common'
import type { FbaExactIdentity } from '../../types/inventory'
import { formatCount } from '../../utils/format'

defineProps<{
  title: string
  description: string
  meta: ResponseMeta | null
  count: number | null
  chips: ScopeChip[]
  provisional: boolean
  notes: string[]
  range?: { start: string; end: string }
  carried?: ScopeChip | null
  carryRegion?: string
  exact?: FbaExactIdentity
  backLabel?: string
  loading: boolean
}>()
const emit = defineEmits<{ reload: []; clearCarry: []; backToSource: [] }>()
const idKeys = ['sku', 'msku', 'asin', 'fnsku'] as const
</script>

<template>
  <header class="fbw-pub">
    <div class="fbw-heading">
      <div class="fbw-heading__main">
        <h2 :title="description">{{ title }}</h2>
        <div class="fbw-status">
          <span v-if="meta" class="fbw-stat-pill">
            <small>{{ t('provenance.count') }}</small>
            <b class="yfn-num">{{ formatCount(count) ?? t('provenance.countUnavailable') }}</b>
          </span>
          <span v-if="range" class="fb-chip yfn-num" :title="t('filter.dateRange')">{{ range.start }} ~ {{ range.end }}</span>
          <template v-if="meta">
            <TagBadge v-if="meta.completeness !== 'complete'" :tone="meta.completeness === 'partial' ? 'warning' : 'neutral'" :label="t(`provenance.${meta.completeness}`)" />
          </template>
          <details v-if="meta?.warnings.length" class="fbw-warnings">
            <summary class="fb-chip fb-chip--warn">{{ t('provenance.warnings', { count: meta.warnings.length }) }}</summary>
            <ul><li v-for="(warning, i) in meta.warnings" :key="i">{{ warning }}</li></ul>
          </details>
        </div>
      </div>
      <div class="fbw-heading__tools">
        <el-button size="small" :title="t('fba.reload.hint')" :loading="loading" @click="emit('reload')">{{ t('fba.reload') }}</el-button>
      </div>
    </div>
    <div v-if="carried" class="fbw-carry">
      <b>{{ t('fbw.carry.identity') }}</b>
      <span v-if="exact?.warehouseId">{{ t('fba.column.warehouse') }}: {{ carried.value }}<template v-if="carried.value !== exact.warehouseId"> ({{ exact.warehouseId }})</template></span>
      <template v-if="exact">
        <span v-if="exact.sourceAccount">{{ t('fba.carry.accountHint', { account: exact.sourceAccount }) }}</span>
        <template v-for="key in idKeys" :key="key"><span v-if="exact[key]" class="yfn-mono">{{ t(`listing.${key}`) }}: {{ exact[key] }}</span></template>
        <span v-if="exact.country">{{ t('fba.column.country') }}: {{ exact.country }}</span>
        <span v-if="exact.disposition">{{ t('fba.column.disposition') }}: {{ exact.disposition }}</span>
      </template>
      <span v-if="carryRegion" class="fbw-carry__region">{{ t('fba.carry.regionNote', { region: carryRegion }) }}</span>
      <span class="fbw-carry__actions">
        <el-button link size="small" @click="emit('clearCarry')">{{ t('fba.carry.clear') }}</el-button>
        <el-button link size="small" @click="emit('backToSource')">{{ backLabel }}</el-button>
      </span>
    </div>
  </header>
</template>
