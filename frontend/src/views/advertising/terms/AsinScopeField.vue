<script setup lang="ts">
// v1.2 Advertised-ASIN field (DESIGN_APPROVAL_V1_2 4.1). Sits in the Terms QueryBar primary row right after
// "Current campaign". It edits the DRAFT only; Apply writes `asin` to the URL. The first ASIN is never chosen
// silently: one ASIN resolves automatically (URL stays empty), several ASINs require an explicit choice.
import { computed } from 'vue'
import QueryField from '../../../components/form/QueryField.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import { t } from '../../../i18n'
import type { AsinScopeOptions } from '../../../types/adsParity'
import { asinNotOfferedBy } from '../termCodec'

const props = withDefaults(
  defineProps<{
    modelValue: string | null
    options: AsinScopeOptions | null
    loading?: boolean
    /** The options request failed (distinct from a server "unavailable" answer). */
    failed?: boolean
    /** A current campaign is chosen in the draft. */
    campaignChosen: boolean
  }>(),
  { loading: false, failed: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: string | null] }>()

const state = computed(() => props.options?.state ?? null)
const offered = computed(() => props.options?.options ?? [])
// Absence from the option list is evidence only for a RESOLVED answer (single / multiple / none). An `unavailable`
// answer lists nothing and therefore says nothing about the chosen ASIN, so it is never called "not offered".
const notOffered = computed(() => asinNotOfferedBy(props.options, props.modelValue))

// Enabled only when a choice is required (several ASINs) or when a resolved answer proves the chosen ASIN is not
// offered, so it can be cleared. Loading, a failed request, an unavailable answer and no campaign keep it disabled.
const disabled = computed(
  () =>
    !props.campaignChosen ||
    props.loading ||
    props.failed ||
    props.options === null ||
    state.value === 'unavailable' ||
    (state.value !== 'multiple' && !notOffered.value),
)

/** What the closed select shows. Automatic resolution is displayed, but not written to the draft. */
const shown = computed(() => {
  if (props.modelValue !== null) return props.modelValue
  if (state.value === 'single') return props.options?.autoSelectedAsin ?? ''
  return ''
})

const placeholder = computed(() => {
  if (!props.campaignChosen) return t('asin.field')
  if (props.loading && props.options === null) return t('options.loading')
  return t('asin.placeholder')
})

// Warning-coloured reason line (always visible text, DESIGN_APPROVAL 8.4).
const reason = computed<string | null>(() => {
  if (!props.campaignChosen) return null
  if (props.failed) return t('asin.failed')
  if (props.options === null) return null
  if (notOffered.value) return t('asin.notOffered', { asin: props.modelValue ?? '' })
  switch (state.value) {
    case 'unavailable':
      return props.options.unavailableReason ?? t('asin.unavailable')
    case 'none':
      return t('asin.none')
    case 'multiple':
      return props.modelValue === null ? t('asin.chooseOne', { count: offered.value.length }) : null
    default:
      return null
  }
})

// Muted hint line when there is no reason to show.
const hint = computed<string | null>(() => {
  if (!props.campaignChosen) return t('asin.needCampaign')
  if (props.loading && props.options === null) return t('asin.loading')
  if (state.value === 'single') return t('asin.single')
  if (state.value === 'multiple' && props.modelValue !== null) return t('asin.chosen')
  return null
})

function onChange(value: string | undefined | null): void {
  emit('update:modelValue', value ? value : null)
}
</script>

<template>
  <QueryField :label="t('asin.field')" width="lg" :reason="reason" :hint="hint">
    <template #default="{ id }">
      <el-select
        :id="id"
        :model-value="shown"
        filterable
        clearable
        :disabled="disabled"
        :loading="loading"
        :placeholder="placeholder"
        @update:model-value="onChange"
      >
        <el-option v-for="option in offered" :key="option.asin" :label="option.asin" :value="option.asin">
          <span class="asf__option">
            <span class="yfn-mono">{{ option.asin }}</span>
            <span class="yfn-muted asf__count">
              {{
                option.relatedCampaignCount === null
                  ? t('asin.relatedCountUnknown')
                  : t('asin.relatedCount', { count: option.relatedCampaignCount })
              }}
            </span>
            <TagBadge v-if="option.stateBasis === 'historical'" :label="t('asin.historical')" />
            <TagBadge v-else-if="option.stateBasis === 'unknown'" :label="t('asin.stateUnknown')" tone="warning" />
          </span>
        </el-option>
      </el-select>
    </template>
  </QueryField>
</template>

<style scoped>
.asf__option {
  display: flex;
  gap: var(--yfn-space-2);
  align-items: center;
}

.asf__count {
  margin-left: auto;
  font-size: var(--yfn-fs-xs);
}
</style>
