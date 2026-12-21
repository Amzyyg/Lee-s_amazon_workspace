<script setup lang="ts">
// Primary ABA provider of one project + site (DESIGN.md 7.1). Exactly one; another provider is never called and
// nothing switches automatically. A schemaUnconfirmed provider stays selectable with the server reason.
// Keys are global: each row shows the shared ring counts (null = unreadable) and links to 服务密钥.
import { loadMessageBox } from '../../plugins/elementPlus'
import { ref, watch } from 'vue'
import { setPrimaryProvider } from '../../api/operations'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { CredentialRingCounts, ProviderId, ProviderInfo, ScopeRef } from '../../types/operations'
import { unitLabel } from './operationsFormat'
import { useWriteAction } from './useWriteAction'
import { credentialsRoute } from './viewTypes'

const props = defineProps<{
  scope: ScopeRef
  providers: ProviderInfo[]
  current: ProviderId | null
  disabled: boolean
  /** Shared ring counts per provider from /api/shared-services/options; null when that read is unavailable. */
  rings: Partial<Record<ProviderId, CredentialRingCounts>> | null
}>()
const emit = defineEmits<{ changed: []; unavailable: [reason: string] }>()

const choice = ref<ProviderId | null>(props.current)
watch(
  () => props.current,
  (value) => {
    choice.value = value
  },
)
const writer = useWriteAction((reason) => emit('unavailable', reason))

async function save(): Promise<void> {
  const target = props.providers.find((item) => item.providerId === choice.value)
  if (!target || target.providerId === props.current) return
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(t('ops.pv.confirm', { name: target.name }), t('ops.pv.title'), {
      confirmButtonText: t('ops.confirm'),
      cancelButtonText: t('ops.cancel'),
      type: 'warning',
    })
  } catch {
    return
  }
  const scope = { projectId: props.scope.projectId, siteCode: props.scope.siteCode }
  const result = await writer.run((signal) => setPrimaryProvider(scope, target.providerId, signal))
  if (result) emit('changed')
}

function onChoice(value: string | number | boolean | undefined): void {
  if (typeof value === 'string') choice.value = value as ProviderId
}
</script>

<template>
  <section class="opp" :aria-label="t('ops.pv.title')">
    <h3 class="opp__title">{{ t('ops.pv.title') }}</h3>
    <el-radio-group class="opp__group" :model-value="choice ?? ''" :disabled="disabled || writer.busy.value" @update:model-value="onChoice">
      <el-radio v-for="item in providers" :key="item.providerId" :value="item.providerId" class="opp__option" border>
        <span class="opp__name">
          {{ item.name }} <span class="od-mono yfn-muted">{{ item.providerId }}</span>
          <TagBadge v-if="item.providerId === current" tone="brand" :label="t('ops.pv.current')" />
          <TagBadge v-if="item.state === 'schemaUnconfirmed'" tone="warning" :label="t('ops.pv.unconfirmed')" />
        </span>
        <span class="opp__meta"><span class="od-mono">{{ item.interfaceId }}</span> · {{ t('ops.pv.unit') }} {{ unitLabel(item.unit) }}</span>
        <span class="opp__meta">{{ t('ops.pv.rule') }}：{{ item.countingRule }}</span>
        <span v-if="item.state === 'schemaUnconfirmed'" class="opp__warn">
          {{ t('ops.pv.unconfirmedWarn') }}<template v-if="item.unavailableReason"> {{ item.unavailableReason }}</template>
        </span>
        <span class="opp__meta">
          <template v-if="rings && rings[item.providerId]">
            {{ t('ops.pv.ring', { active: rings[item.providerId]!.active, invalid: rings[item.providerId]!.invalid, disabled: rings[item.providerId]!.disabled }) }}
          </template>
          <template v-else>{{ t('ops.pv.ringUnreadable') }}</template>
          · <RouterLink :to="credentialsRoute(item.providerId)" @click.stop>{{ t('ops.pv.manageKeys') }}</RouterLink>
        </span>
      </el-radio>
    </el-radio-group>
    <div>
      <el-button size="small" type="primary" :loading="writer.busy.value" :disabled="disabled || choice === null || choice === current" @click="save">
        {{ t('ops.pv.save') }}
      </el-button>
    </div>
    <p v-if="writer.error.value" class="opp__error" role="alert">{{ writer.error.value }}</p>
  </section>
</template>

<style scoped>
.opp {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.opp__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
}

.opp__title::before {
  content: '';
  width: 3px;
  height: 11px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
}

.opp__group {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

.opp__option {
  height: auto;
  margin: 0;
  padding: 7px 10px;
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  white-space: normal;
}

.opp__option.is-checked {
  background: var(--yfn-brand-50);
}

.opp__option :deep(.el-radio__label) {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.opp__name {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
}

.opp__meta {
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
}

.opp__warn {
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
}

.opp__error {
  margin: 0;
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}
</style>
