<script setup lang="ts">
// Market-traffic status and dispatch strip; project and site are selected in the page header.
import { computed } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { RunRecord, ScopeDetail } from '../../types/operations'
import { formatShanghai, periodFull, runStateLabel, runTone } from './operationsFormat'

const props = defineProps<{
  marketTraffic: boolean
  scope: ScopeDetail | null
  run: RunRecord | null
  refreshBusy: boolean
  refreshBlockedReason: string | null
}>()
const emit = defineEmits<{ setup: []; refresh: [] }>()

const activeKeywords = computed(() => props.scope?.keywords.filter((keyword) => keyword.removedAt === null).length ?? 0)
const runTime = computed(() => {
  const run = props.run
  if (!run) return null
  return formatShanghai(run.finishedAt ?? run.startedAt ?? run.requestedAt)
})
</script>

<template>
  <section class="oss" :aria-label="t('ops.strip.scope')">
    <dl class="oss__items">
      <template v-if="marketTraffic && scope">
        <div class="oss__item">
          <dt>{{ t('ops.strip.provider') }}</dt>
          <dd v-if="scope.provider">
            <strong>{{ scope.provider.name }}</strong>
            <TagBadge v-if="scope.provider.state === 'schemaUnconfirmed'" tone="warning" :label="t('ops.pv.unconfirmed')" />
          </dd>
          <dd v-else class="yfn-muted">{{ t('ops.strip.providerNone') }}</dd>
        </div>
        <div class="oss__item">
          <dt>{{ t('ops.strip.keywords') }}</dt>
          <dd class="yfn-num">{{ t('ops.strip.keywordsValue', { n: activeKeywords }) }}</dd>
        </div>
        <div class="oss__item">
          <dt>{{ t('ops.strip.latestWeek') }}</dt>
          <dd class="yfn-num">{{ scope.latestAvailableWeek ? periodFull(scope.latestAvailableWeek) : t('ops.strip.noWeek') }}</dd>
        </div>
        <div class="oss__item">
          <dt>{{ t('ops.strip.run') }}</dt>
          <dd v-if="run">
            <TagBadge :tone="runTone(run.state)" :label="runStateLabel(run.state)" />
            <span class="yfn-num">{{ runTime }}</span>
          </dd>
          <dd v-else class="yfn-muted">{{ t('ops.strip.noRun') }}</dd>
        </div>
      </template>
    </dl>
    <div v-if="marketTraffic" class="oss__actions">
      <span v-if="refreshBlockedReason" class="oss__reason">{{ refreshBlockedReason }}</span>
      <el-button size="small" :disabled="!scope" @click="emit('setup')">{{ t('ops.strip.setup') }}</el-button>
      <el-button
        size="small"
        type="primary"
        :disabled="!scope || refreshBusy || refreshBlockedReason !== null"
        :loading="refreshBusy"
        @click="emit('refresh')"
      >
        {{ refreshBusy ? t('ops.strip.refreshing') : t('ops.strip.refresh') }}
      </el-button>
    </div>
  </section>
</template>

<style scoped>
/* Rendered inside PageFrame's .frame__command card: single-row telemetry strip without double-bordering. */
.oss {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-width: 0;
  color: var(--yfn-text-body);
  font-size: var(--yfn-fs-xs);
}

.oss__items {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 0;
  margin: 0;
  min-width: 0;
}

.oss__item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  padding: 1px 10px;
  border-right: 1px solid var(--yfn-border-subtle);
}

.oss__item:first-child {
  padding-left: 0;
}

.oss__item:last-child {
  border-right: 0;
}

.oss__item dt {
  color: var(--yfn-text-muted);
  font-weight: var(--yfn-fw-medium);
  white-space: nowrap;
}

.oss__item dd {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin: 0;
  color: var(--yfn-text-primary);
  font-weight: var(--yfn-fw-medium);
  overflow-wrap: anywhere;
}

.oss__item dd strong {
  font-weight: var(--yfn-fw-semibold);
}

.oss__link {
  font-weight: var(--yfn-fw-semibold);
}

.oss__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.oss__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.oss__reason {
  padding: 1px 7px;
  border: 1px solid var(--yfn-warning-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 17px;
}

@media (max-width: 767px) {
  .oss__items {
    flex-direction: column;
    align-items: flex-start;
  }

  .oss__item {
    padding: 1px 0;
    border-right: 0;
  }

  .oss__actions {
    width: 100%;
    margin-left: 0;
  }
}
</style>
