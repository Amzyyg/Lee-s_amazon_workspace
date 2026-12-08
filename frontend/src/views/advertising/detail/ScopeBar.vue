<script setup lang="ts">
// Active drilldown scope: ad group, then ad group + target. IDs are the identity; names are display memory (or the
// server's resolved echo after a reload). Selections are NOT touched by changing the scope.
import { computed } from 'vue'
import { t } from '../../../i18n'
import type { DrillScope, ReportScopeEcho } from '../../../types/adsWorkflow'
import type { DetailTab } from '../detailCodec'

const props = defineProps<{ scope: DrillScope; echo: ReportScopeEcho | null; tab: DetailTab }>()
const emit = defineEmits<{ clearTarget: []; clearScope: [] }>()

const sameEcho = computed(() => (props.echo && props.echo.adGroupId === props.scope.adGroupId ? props.echo : null))
const groupName = computed(() => props.scope.adGroupName ?? sameEcho.value?.adGroupName ?? null)
const targetLabel = computed(() => {
  const target = props.scope.target
  if (!target) return null
  return target.label ?? (sameEcho.value && sameEcho.value.targetId === target.id ? sameEcho.value.targetLabel : null)
})
</script>

<template>
  <div class="sb" role="region" :aria-label="t('ads.scope.title')" aria-live="polite">
    <span class="sb__k">{{ t('ads.scope.title') }}</span>
    <ol class="sb__crumbs">
      <li>
        <span class="ads-chip ads-chip--on">
          <span class="yfn-sr-only">{{ t('ads.col.adGroup') }} </span>{{ groupName ?? `ID ${scope.adGroupId}` }}
          <code v-if="groupName" class="sb__id">ID {{ scope.adGroupId }}</code>
        </span>
      </li>
      <li v-if="scope.target">
        <span class="sb__sep" aria-hidden="true">›</span>
        <span class="ads-chip ads-chip--info">
          <span class="yfn-sr-only">{{ t('ads.col.target') }} </span>{{ targetLabel ?? `ID ${scope.target.id}` }}
          <button type="button" class="ads-link-btn sb__x" :aria-label="t('ads.scope.removeTarget')" :title="t('ads.scope.removeTarget')" @click="emit('clearTarget')">×</button>
        </span>
      </li>
    </ol>
    <el-button size="small" @click="emit('clearScope')">{{ t('ads.scope.clear') }}</el-button>
    <span v-if="sameEcho && !sameEcho.matched" class="ads-chip ads-chip--warn" role="note">{{ t('ads.scope.noData') }}</span>
  </div>
</template>

<style scoped>
.sb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-2);
  min-height: 32px;
  padding: 3px var(--yfn-bar-px);
  border-bottom: 1px solid var(--yfn-border);
  background: var(--yfn-brand-50);
  box-shadow: inset 3px 0 0 var(--yfn-brand-600);
}

.sb__k {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-brand-700);
}

.sb__crumbs {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.sb__crumbs > li {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.sb__sep {
  color: var(--yfn-text-muted);
}

.sb__id {
  font-family: var(--yfn-font-mono);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-regular);
  color: var(--yfn-text-muted);
}

.sb__x {
  padding: 0 2px;
  font-weight: var(--yfn-fw-bold);
}

.sb__note {
  display: inline;
}
</style>
