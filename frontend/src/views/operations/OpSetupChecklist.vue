<script setup lang="ts">
// Readiness checklist (DESIGN.md 11.2). Derived from the scope read only; the dispatch 409 stays authoritative.
import { computed } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { ScopeDetail } from '../../types/operations'
import { credentialsRoute, type SetupSection } from './viewTypes'

const props = defineProps<{ scope: ScopeDetail }>()
const emit = defineEmits<{ setup: [section: SetupSection] }>()

const activeKeywords = computed(() => props.scope.keywords.filter((keyword) => keyword.removedAt === null).length)
/** Active keys of the primary provider in the GLOBAL ring. */
const activeKeys = computed(() => props.scope.credentials?.active ?? 0)
const isNew = computed(
  () => activeKeywords.value === 0 && props.scope.primaryProviderId === null && props.scope.storedWeeks === 0 && props.scope.lastRun === null,
)
const items = computed<Array<{ id: string; section: SetupSection | null; done: boolean; label: string }>>(() => [
  { id: 'keywords', section: 'keywords' as const, done: activeKeywords.value > 0, label: t('ops.check.keywords', { n: activeKeywords.value }) },
  {
    id: 'provider',
    section: 'provider' as const,
    done: props.scope.provider !== null,
    label: props.scope.provider ? t('ops.check.provider', { name: props.scope.provider.name }) : t('ops.check.providerNone'),
  },
  { id: 'keys', section: null, done: activeKeys.value > 0, label: t('ops.check.keys', { n: activeKeys.value }) },
  {
    id: 'contract',
    section: 'provider' as const,
    done: props.scope.provider !== null && props.scope.provider.state === 'documented',
    label: props.scope.provider?.state === 'schemaUnconfirmed' ? t('ops.check.contractUnconfirmed') : t('ops.check.contractDocumented'),
  },
])
</script>

<template>
  <section class="od-panel osc">
    <div class="od-panel__head">
      <h2 class="od-panel__title">{{ t('ops.check.title') }}</h2>
      <span v-if="isNew" class="od-pill od-pill--warn">{{ t('ops.check.newScope') }}</span>
    </div>
    <p v-if="scope.provider?.state === 'schemaUnconfirmed' && scope.provider.unavailableReason" class="od-note">
      {{ scope.provider.unavailableReason }}
    </p>
    <ul class="osc__list">
      <li v-for="item in items" :key="item.id" class="osc__item">
        <TagBadge :tone="item.done ? 'success' : 'warning'" :label="item.done ? t('ops.check.done') : t('ops.check.todo')" />
        <span class="osc__label">{{ item.label }}</span>
        <template v-if="!item.done">
          <el-button v-if="item.section" size="small" link type="primary" @click="emit('setup', item.section)">{{ t('ops.check.go') }}</el-button>
          <RouterLink v-else class="osc__link" :to="credentialsRoute(scope.primaryProviderId)">{{ t('ops.check.keysGo') }}</RouterLink>
        </template>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.osc__list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.osc__item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
}

.osc__label {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--yfn-text-body);
}

.osc__link {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-brand-600);
  text-decoration: none;
}

.osc__link:hover {
  text-decoration: underline;
}
</style>
