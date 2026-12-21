<script setup lang="ts">
// One provider of the GLOBAL key area (SHARED_SERVICES_DESIGN.md 3.1): catalogue facts, contract state, the
// implemented consumers that use this ring, ring counts, the ordered ring and the write-only add form.
import { ref } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { SharedProvider } from '../../types/sharedServices'
import { unitLabel } from '../operations/operationsFormat'
import McpCredentialForm from './McpCredentialForm.vue'
import McpCredentialList from './McpCredentialList.vue'

defineProps<{ provider: SharedProvider; disabled: boolean; highlighted: boolean }>()
const emit = defineEmits<{ changed: []; unavailable: [reason: string] }>()

const savedHint = ref<string | null>(null)
const addOpen = ref(false)

function onSaved(hint: string): void {
  savedHint.value = hint
  addOpen.value = false
  emit('changed')
}
</script>

<template>
  <section class="od-panel mpc" :class="{ 'mpc--highlight': highlighted }" :data-provider="provider.providerId" tabindex="-1" :aria-label="provider.name">
    <header class="mpc__head">
      <div class="mpc__head-left">
        <h2 class="od-panel__title">{{ provider.name }}</h2>
        <span class="mpc__id od-mono">{{ provider.providerId }}</span>
        <TagBadge v-if="provider.state === 'schemaUnconfirmed'" tone="warning" :label="t('mcpsvc.card.unconfirmed')" />
      </div>
      <div class="mpc__head-right yfn-num">
        <span class="mpc__ring-pill">{{ t('mcpsvc.card.ring', { active: provider.ring.active, invalid: provider.ring.invalid, disabled: provider.ring.disabled }) }}</span>
        <el-button size="small" type="primary" plain :disabled="disabled" @click="addOpen = true">+ {{ t('mcpsvc.form.secret') }}</el-button>
      </div>
    </header>

    <div class="mpc__body">
      <aside class="mpc__context">
        <dl class="mpc__spec">
          <div class="mpc__spec-row">
            <dt>{{ t('mcpsvc.card.interface') }}</dt>
            <dd class="od-mono">{{ provider.interfaceId }}</dd>
          </div>
          <div class="mpc__spec-row">
            <dt>{{ t('mcpsvc.card.unit') }}</dt>
            <dd>{{ unitLabel(provider.unit) }}</dd>
          </div>
          <div class="mpc__spec-row">
            <dt>{{ t('mcpsvc.card.consumers') }}</dt>
            <dd v-if="provider.consumers.length > 0" class="mpc__consumers">
              <span v-for="consumer in provider.consumers" :key="consumer.moduleKey + consumer.interfaceId" class="mpc__consumer">
                {{ consumer.label }}（{{ consumer.moduleKey }}）
              </span>
            </dd>
            <dd v-else class="yfn-muted">{{ t('mcpsvc.card.noConsumers') }}</dd>
          </div>
        </dl>
        <p class="od-note mpc__rule">{{ t('mcpsvc.card.rule') }}：{{ provider.countingRule }}</p>
        <p v-if="provider.state === 'schemaUnconfirmed'" class="mpc__warn">
          {{ t('mcpsvc.card.unconfirmedNote') }}<template v-if="provider.unavailableReason"> {{ provider.unavailableReason }}</template>
        </p>
      </aside>

      <div class="mpc__workspace">
        <div v-if="provider.credentials.length === 0" class="mpc__empty">
          <p class="od-note">{{ t('mcpsvc.card.noKeys') }}</p>
        </div>
        <McpCredentialList v-else :credentials="provider.credentials" :disabled="disabled" @changed="emit('changed')" @unavailable="(reason) => emit('unavailable', reason)" />
        <p v-if="savedHint" class="mpc__saved" role="status">{{ t('mcpsvc.form.saved', { hint: savedHint }) }}</p>
      </div>
    </div>

    <el-dialog
      v-model="addOpen"
      :title="`${provider.name} · ${t('mcpsvc.form.save')}`"
      width="min(520px, calc(100vw - 24px))"
      destroy-on-close
    >
      <McpCredentialForm
        :provider-id="provider.providerId"
        :provider-name="provider.name"
        :disabled="disabled"
        @saved="onSaved"
        @cancel="addOpen = false"
        @unavailable="(reason) => emit('unavailable', reason)"
      />
    </el-dialog>
  </section>
</template>

<style scoped>
.mpc {
  transition: background-color var(--yfn-dur-slow) var(--yfn-ease), border-color var(--yfn-dur-slow) var(--yfn-ease);
}

.mpc--highlight {
  background: var(--ss-highlight-bg);
  border-color: var(--yfn-brand-600);
}

@media (prefers-reduced-motion: reduce) {
  .mpc {
    transition: none;
  }
}

.mpc__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.mpc__head-left,
.mpc__head-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}

.mpc__id {
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.mpc__ring-pill {
  padding: 1px 8px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.mpc__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  min-width: 0;
}

.mpc__context,
.mpc__workspace {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.mpc__context {
  padding: 8px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.mpc__spec {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
}

.mpc__spec-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.mpc__spec-row:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}

.mpc__spec dt {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-muted);
}

.mpc__spec dd {
  margin: 0;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.mpc__consumers {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.mpc__consumer {
  display: inline-block;
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.mpc__rule {
  padding-top: 2px;
}

.mpc__warn {
  margin: 0;
  padding: 5px 8px;
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
}

.mpc__empty {
  padding: 10px 12px;
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.mpc__saved {
  margin: 0;
  padding: 5px 8px;
  border: 1px solid var(--yfn-success-border);
  border-left: 3px solid var(--yfn-success-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-success-50);
  color: var(--yfn-success-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

@media (min-width: 1180px) {
  .mpc__body {
    grid-template-columns: 272px minmax(0, 1fr);
  }
}
</style>
