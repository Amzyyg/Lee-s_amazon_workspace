<script setup lang="ts">
// Presets are just selections of published column groups. They do not submit a query,
// reset sorting/paging, change identity columns or prevent a custom group selection.
import { computed } from 'vue'
import ColumnGroupChooser from '../../components/table/ColumnGroupChooser.vue'
import { t, type MessageKey } from '../../i18n'
import { defaultGroupKeys, type FbaGroupDef } from './fbaColumns'

type Mode = 'current' | 'daily'
const props = defineProps<{ mode: Mode; groups: readonly FbaGroupDef[]; modelValue: string[] }>()
const emit = defineEmits<{ 'update:modelValue': [keys: string[]] }>()
type Focus = { label: MessageKey; keys: string[] }
const presets: Record<Mode, Focus[]> = {
  current: [
    { label: 'fbw.focus.standard', keys: defaultGroupKeys('current') },
    { label: 'fbw.focus.stages', keys: ['stock', 'erp', 'shipment'] },
    { label: 'fbw.focus.position', keys: ['stock', 'stockDetail'] },
    { label: 'fba.group.aging', keys: ['aging'] },
    { label: 'fbw.focus.catalog', keys: ['classification', 'snapshot'] },
  ],
  daily: [
    { label: 'fbw.focus.day', keys: defaultGroupKeys('daily') },
    { label: 'fbw.focus.flow', keys: ['balance', 'movement'] },
    { label: 'fbw.focus.adjust', keys: ['balance', 'adjustment', 'other'] },
  ],
}
const available = computed(() => new Set(props.groups.map(({ key }) => key)))
const selection = computed(() => props.modelValue.filter((key) => available.value.has(key)))
const choices = computed(() => {
  const seen = new Set<string>()
  return presets[props.mode].map(({ label, keys }) => ({ label, keys: keys.filter((key) => available.value.has(key)) }))
    .filter(({ keys }) => {
      const id = keys.join('/')
      if (!id || seen.has(id)) return false
      seen.add(id)
      return true
    })
})
function active(keys: string[]): boolean {
  return selection.value.length === keys.length && keys.every((key) => selection.value.includes(key))
}
</script>

<template>
  <div class="fbw-tools">
    <div class="fbw-picks" role="group" :aria-label="t('fbw.focus')">
      <span class="fbw-kicker">{{ t('fbw.focus') }}</span>
      <button v-for="choice in choices" :key="choice.label" type="button" :aria-pressed="active(choice.keys)" @click="emit('update:modelValue', [...choice.keys])">{{ t(choice.label) }}</button>
    </div>
    <div class="fbw-tools__right">
      <slot />
      <ColumnGroupChooser :groups="groups" :model-value="selection" @update:model-value="emit('update:modelValue', $event)" />
    </div>
  </div>
</template>
