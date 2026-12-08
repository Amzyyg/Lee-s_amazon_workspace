<script setup lang="ts">
// Group navigator (DESIGN_APPROVAL 4.3): list on lg+, select on md and below.
import { computed } from 'vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import { useBreakpoint } from '../../../composables/useBreakpoint'
import { t } from '../../../i18n'
import type { TermGroup } from '../../../types/advertising'

const props = defineProps<{ groups: TermGroup[]; modelValue: string | null; loading: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string | null] }>()

const bp = useBreakpoint()
const asSelect = computed(() => bp.below('lg'))

function label(group: TermGroup): string {
  const campaign = group.campaignName ?? group.campaignId
  const adGroup = group.adGroupName ?? group.adGroupId ?? t('terms.noAdGroup')
  return `${campaign} / ${adGroup}`
}

const current = computed(() => props.groups.filter((group) => group.relationToCurrent === 'current'))
const related = computed(() => props.groups.filter((group) => group.relationToCurrent === 'related'))
const other = computed(() => props.groups.filter((group) => group.relationToCurrent === null))

const sections = computed(() => [
  { key: 'current', title: t('terms.currentCampaign'), items: current.value },
  { key: 'related', title: t('terms.relatedCampaigns'), items: related.value },
  { key: 'other', title: t('terms.otherGroups'), items: other.value },
])

function select(value: string | null): void {
  emit('update:modelValue', value)
}

function onSelect(value: string | undefined | null): void {
  select(value ? value : null)
}
</script>

<template>
  <el-select
    v-if="asSelect"
    class="gnav-select"
    :model-value="modelValue ?? ''"
    filterable
    :loading="loading"
    :aria-label="t('terms.groups')"
    @update:model-value="onSelect"
  >
    <el-option value="" :label="t('terms.allGroups')" />
    <el-option v-for="group in groups" :key="group.groupKey" :value="group.groupKey" :label="label(group)" />
  </el-select>
  <nav v-else class="gnav yfn-panel" :aria-label="t('terms.groups')">
    <button type="button" class="gnav__item" :class="{ 'gnav__item--active': modelValue === null }" :aria-current="modelValue === null ? 'true' : undefined" @click="select(null)">
      {{ t('terms.allGroups') }}
    </button>
    <template v-for="section in sections" :key="section.key">
      <template v-if="section.items.length > 0">
        <h3 class="gnav__section yfn-section-title">{{ section.title }}</h3>
        <button
          v-for="group in section.items"
          :key="group.groupKey"
          type="button"
          class="gnav__item"
          :class="{ 'gnav__item--active': modelValue === group.groupKey }"
          :aria-current="modelValue === group.groupKey ? 'true' : undefined"
          @click="select(group.groupKey)"
        >
          <span class="gnav__label">{{ label(group) }}</span>
          <TagBadge :label="group.itemCount === null ? t('value.unknown') : String(group.itemCount)" />
        </button>
      </template>
    </template>
    <p v-if="!loading && groups.length === 0" class="gnav__empty">{{ t('terms.noGroups') }}</p>
  </nav>
</template>

<style scoped>
.gnav-select {
  width: 100%;
}

.gnav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--yfn-space-2);
  max-height: calc(100vh - 220px);
  overflow-y: auto;
}

.gnav__section {
  margin: var(--yfn-space-2) var(--yfn-space-2) 2px;
}

.gnav__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--yfn-space-2);
  min-height: 32px;
  padding: 2px var(--yfn-space-2);
  border: 0;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.gnav__item:hover {
  background: var(--yfn-surface-sunken);
}

.gnav__item--active {
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-weight: var(--yfn-fw-semibold);
}

.gnav__label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.gnav__empty {
  margin: var(--yfn-space-2);
  color: var(--yfn-text-muted);
}
</style>
