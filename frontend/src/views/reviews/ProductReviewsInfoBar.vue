<script setup lang="ts">
// One info line for a Product Reviews panel: row count, completeness, data-as-of, warnings, then the tools
// (scope & source, columns, reload). The partial state is documented for every published source, so it is a
// permanent badge with its own tooltip rather than a banner that would push the table down on every load.
import { computed } from 'vue'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import type { ScopeChip } from '../../components/layout/scope'
import ColumnGroupChooser from '../../components/table/ColumnGroupChooser.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import type { MetricGroupDef } from '../../config/metrics'
import { t } from '../../i18n'
import type { ResponseMeta } from '../../types/common'
import { formatCount } from '../../utils/format'

const props = defineProps<{
  meta: ResponseMeta | null
  count: number | null
  chips: ScopeChip[]
  /** True when the chips come from the client request because no response exists yet. */
  provisional: boolean
  /** Static source note plus the limitations that no longer take a paragraph. */
  notes: string[]
  subtitle: string
  loading: boolean
  groups: readonly MetricGroupDef[]
  modelValue: string[]
}>()
const emit = defineEmits<{
  reload: []
  'update:modelValue': [value: string[]]
}>()

const completenessTone = computed(() => 'neutral' as const)

const completenessLabel = computed(() => (props.meta?.completeness === 'unavailable' ? t('provenance.unavailable') : ''))
</script>

<template>
  <div class="rv-info">
    <span class="rv-info__lead">
      <span class="rv-info__k">{{ t('provenance.count') }}</span>
      <strong class="yfn-num">{{ formatCount(count) ?? t('provenance.countUnavailable') }}</strong>
    </span>

    <AppliedScope :chips="chips" :provisional="provisional" />

    <template v-if="meta">
      <TagBadge v-if="meta.completeness === 'unavailable'" :tone="completenessTone" :label="completenessLabel" />
      <el-popover v-if="meta.warnings.length > 0" trigger="click" placement="bottom-start" :width="360">
        <template #reference>
          <button type="button" class="rv-chip rv-chip--warn">{{ t('provenance.warnings', { count: meta.warnings.length }) }}</button>
        </template>
        <ul class="rv-pop">
          <li v-for="(warning, index) in meta.warnings" :key="index">{{ warning }}</li>
        </ul>
      </el-popover>
    </template>

    <span class="rv-info__tools">
      <ColumnGroupChooser :groups="groups" :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)" />
      <el-tooltip :content="t('reviews.reloadHint')" placement="top">
        <el-button size="small" :disabled="loading" @click="emit('reload')">{{ t('reviews.reload') }}</el-button>
      </el-tooltip>
    </span>
  </div>
</template>
