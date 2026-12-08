<script setup lang="ts">
// Compact info line of a report: applied range, an honest delayed-source warning (a real data limit) and notes.
import { computed } from 'vue'
import { t } from '../../../i18n'
import type { SourceLatest } from '../../../types/adsWorkflow'

const props = defineProps<{ start: string; end: string; sources: SourceLatest[]; notes: string[] }>()

const behind = computed(() => props.sources.some((source) => source.latestDate === null || source.latestDate < props.end))
</script>

<template>
  <div v-if="(behind && sources.length > 0) || notes.length > 0" class="ri">
    <el-popover v-if="behind && sources.length > 0" placement="bottom-start" trigger="hover" :width="340">
      <template #reference>
        <span class="ads-chip ads-chip--warn" tabindex="0">
          {{ t('ads.source.delayed') }}
        </span>
      </template>
      <p class="ri__warn">{{ t('ads.source.delayedHint') }}</p>
      <ul class="ri__list">
        <li v-for="source in sources" :key="source.source">
          <strong>{{ source.source }}</strong>:
          {{ source.latestDate ? t('ads.source.latest', { date: source.latestDate }) : t('ads.source.none') }}
        </li>
      </ul>
    </el-popover>
    <el-popover v-if="notes.length > 0" placement="bottom-start" trigger="hover" :width="360">
      <template #reference><span class="ads-chip" tabindex="0">{{ t('ads.notes.title') }} ({{ notes.length }})</span></template>
      <ul class="ri__list"><li v-for="(note, index) in notes" :key="index">{{ note }}</li></ul>
    </el-popover>
  </div>
</template>

<style scoped>
.ri {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-2);
}

.ri__warn {
  margin: 0 0 var(--yfn-space-1);
  color: var(--yfn-warning-600);
}

.ri__list {
  margin: 0;
  padding-left: var(--yfn-space-4);
  font-size: var(--yfn-fs-sm);
}
</style>
