<script setup lang="ts">
// Selection tray shared by search terms and targets. The selection survives paging, sorting, page size, aggregation,
// comparison, tab and drilldown changes; only new dates clear it. Copy writes distinct original strings, one per line.
import { computed } from 'vue'
import CopyButton from '../../../components/value/CopyButton.vue'
import { t } from '../../../i18n'
import type { SelectionNotice } from '../../../types/adsWorkflow'

const props = defineProps<{
  title: string
  count: number
  groupCount: number
  lines: string[]
  simOpen: boolean
  simLabel: string
  notice: SelectionNotice | null
  blocked?: number
  emptyHint: string
}>()
const emit = defineEmits<{ openSim: []; clear: []; dismiss: [] }>()

const text = computed(() => props.lines.join('\n'))
</script>

<template>
  <div class="ads-tray" :class="{ 'ads-tray--selected': count > 0 }" role="group" :aria-label="title">
    <span class="ads-chip" :class="{ 'ads-chip--on': count > 0 }">{{ title }} <strong class="yfn-num">{{ count }}</strong></span>
    <span v-if="count > 0" class="ads-chip">{{ t('ads.select.groups', { count: groupCount }) }}</span>
    <span v-if="(blocked ?? 0) > 0" class="ads-chip ads-chip--warn" :title="t('ads.select.copyOnly')">{{ t('ads.select.blocked', { count: blocked ?? 0 }) }}</span>
    <el-tooltip :content="count > 0 ? t('ads.select.keptHint') : emptyHint" placement="bottom"><span class="ads-sub" tabindex="0">?</span></el-tooltip>
    <CopyButton v-if="count > 0" :text="text" :label="title" />
    <el-button size="small" :type="simOpen ? 'primary' : 'default'" :aria-expanded="simOpen" @click="emit('openSim')">{{ simLabel }}</el-button>
    <el-button size="small" :disabled="count === 0" @click="emit('clear')">{{ t('ads.select.clear') }}</el-button>
    <span v-if="notice" class="ads-notice" role="alert">
      {{ t('ads.select.limit', { max: notice.max, requested: notice.requested }) }}
      <el-button link size="small" @click="emit('dismiss')">{{ t('ads.select.dismiss') }}</el-button>
    </span>
  </div>
</template>

<style scoped>
.ads-tray { min-height: 32px; padding: 4px 8px; border: 1px solid var(--yfn-border); border-radius: 4px; }
.ads-tray--selected { background: var(--yfn-brand-50); border-color: var(--yfn-brand-200); box-shadow: inset 2px 0 0 var(--yfn-brand-600); }
</style>
