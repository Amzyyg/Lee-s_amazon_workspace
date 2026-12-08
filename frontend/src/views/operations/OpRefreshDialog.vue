<script setup lang="ts">
// Refresh confirmation (DESIGN.md 7.3): lists the exact scope, module, provider + interface, active keyword count
// and the provider's official counting rule in its native unit before the only dispatch of this page.
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import type { ScopeDetail } from '../../types/operations'
import { unitLabel } from './operationsFormat'

defineProps<{ open: boolean; scope: ScopeDetail | null; activeKeywords: number }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; confirm: [] }>()

const bp = useBreakpoint()
</script>

<template>
  <el-dialog
    :model-value="open"
    :title="t('ops.rf.title')"
    :fullscreen="bp.below('sm')"
    width="520px"
    @update:model-value="(value: boolean) => emit('update:open', value)"
  >
    <dl v-if="scope" class="od-dl ord">
      <div>
        <dt>{{ t('ops.rf.project') }}</dt>
        <dd>{{ scope.projectName }}</dd>
      </div>
      <div>
        <dt>{{ t('ops.rf.site') }}</dt>
        <dd>{{ scope.siteLabel }}</dd>
      </div>
      <div>
        <dt>{{ t('ops.rf.module') }}</dt>
        <dd>{{ scope.modules.find((module) => module.moduleKey === 'marketTraffic')?.label ?? 'marketTraffic' }}</dd>
      </div>
      <div>
        <dt>{{ t('ops.rf.provider') }}</dt>
        <dd>
          {{ scope.provider?.name ?? t('ops.strip.providerNone') }}
          <span v-if="scope.provider" class="od-mono yfn-muted">{{ scope.provider.interfaceId }}</span>
        </dd>
      </div>
      <div>
        <dt>{{ t('ops.rf.keywords') }}</dt>
        <dd>{{ activeKeywords }}</dd>
      </div>
      <div v-if="scope.provider">
        <dt>{{ t('ops.rf.rule') }}</dt>
        <dd>{{ scope.provider.countingRule }}（{{ unitLabel(scope.provider.unit) }}）</dd>
      </div>
    </dl>
    <p class="od-note">{{ t('ops.rf.window') }}</p>
    <p class="ord__only">{{ t('ops.rf.only') }}</p>
    <template #footer>
      <el-button size="small" @click="emit('update:open', false)">{{ t('ops.cancel') }}</el-button>
      <el-button size="small" type="primary" @click="emit('confirm')">{{ t('ops.rf.confirm') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.ord {
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  padding: 8px 10px;
  margin-bottom: 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
}

.ord__only {
  margin: 6px 0 0;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}
</style>
