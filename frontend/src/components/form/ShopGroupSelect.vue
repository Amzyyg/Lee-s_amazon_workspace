<script setup lang="ts">
// Shop select grouped by the exact published shop label. The model stays the plain list of existing option ids (so
// URL / apply / reset / discard are unchanged); choosing a group expands to that group's existing ids. The shown groups
// are derived from the actual ids, so bookmarks and a discarded draft always display what they really contain.
import { computed } from 'vue'
import type { OptionSet } from '../../types/common'
import OptionSelect from './OptionSelect.vue'
import { chosenGroupKeys, groupedShopSet, shopGroups, shopIdsAfterChange } from './shopScope'

const props = withDefaults(
  defineProps<{ id?: string; modelValue: string[]; optionSet: OptionSet | null; loading?: boolean; failed?: boolean }>(),
  { id: undefined, loading: false, failed: false },
)
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()

const groups = computed(() => shopGroups(props.optionSet))
const groupSet = computed(() => groupedShopSet(props.optionSet))
const chosen = computed(() => chosenGroupKeys(groups.value, props.modelValue))

function onChange(keys: string[]): void {
  emit('update:modelValue', shopIdsAfterChange(groups.value, props.modelValue, keys))
}
</script>

<template>
  <OptionSelect :id="id" :model-value="chosen" :option-set="groupSet" :loading="loading" :failed="failed" @update:model-value="onChange" />
</template>
