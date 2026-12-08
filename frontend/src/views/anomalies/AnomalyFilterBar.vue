<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue'
import { useId } from 'vue'
import type { QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'
import { ANOMALY_ASIN_MAX, ANOMALY_REGION_FILTERS, type AnomalyRegionFilter } from '../../types/anomalies'

defineProps<{ region: AnomalyRegionFilter; asin: string; dirty: boolean; issues: QueryIssue[]; loading: boolean }>()
const emit = defineEmits<{
  region: [value: AnomalyRegionFilter]; 'update:asin': [value: string]; apply: []; discard: []; refresh: []
}>()
const uid = useId()
</script>

<template>
  <form class="an-bar" role="search" :aria-label="t('anomalies.ws.scope')" @submit.prevent="issues.length === 0 && emit('apply')">
    <div class="an-f">
      <span :id="`${uid}-region`" class="an-f__l">{{ t('anomalies.filter.region') }}</span>
      <el-radio-group :model-value="region" :aria-labelledby="`${uid}-region`" @update:model-value="emit('region', $event as AnomalyRegionFilter)">
        <el-radio-button v-for="entry in ANOMALY_REGION_FILTERS" :key="entry" :value="entry">{{ t(`anomalies.region.${entry}`) }}</el-radio-button>
      </el-radio-group>
    </div>
    <div class="an-f an-f--search">
      <label :for="`${uid}-asin`" class="an-f__l">{{ t('anomalies.filter.asin') }}</label>
      <el-input :id="`${uid}-asin`" class="an-f__asin" :model-value="asin" :maxlength="ANOMALY_ASIN_MAX"
        :placeholder="t('anomalies.filter.asinPlaceholder')" clearable @update:model-value="emit('update:asin', $event)" />
      <el-button native-type="submit" type="primary" :disabled="issues.length > 0">{{ t('anomalies.filter.search') }}</el-button>
    </div>
    <div v-if="dirty" class="an-bar__draft">
      <span class="an-bar__dirty" role="status">{{ t('query.unapplied') }}</span>
      <el-button native-type="button" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
    </div>
    <el-tooltip :content="t('anomalies.filter.refreshHint')" placement="bottom">
      <el-button class="an-bar__refresh" native-type="button" :icon="Refresh" :loading="loading" @click="emit('refresh')">{{ t('anomalies.filter.refresh') }}</el-button>
    </el-tooltip>
    <ul v-if="issues.length > 0" class="an-bar__issues" aria-live="polite">
      <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
    </ul>
  </form>
</template>
