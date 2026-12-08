<script setup lang="ts">
// One published quantity: a decimal string, a visibly distinct zero, or the missing dash.
// The value is never re-derived and never summed with another row.
import { computed } from 'vue'
import ValueText from '../../components/value/ValueText.vue'
import { formatDecimal } from '../../utils/format'

const props = withDefaults(defineProps<{ value: string | null }>(), { value: null })

const zero = computed(() => props.value !== null && /^-?0+(\.0+)?$/.test(props.value))
const text = computed(() => (props.value === null ? null : formatDecimal(props.value, 'decimal')))
</script>

<template>
  <span v-if="value === null"><ValueText state="null" /></span>
  <span v-else class="yfn-num" :class="{ 'fba-q--zero': zero }">{{ text }}</span>
</template>

<style scoped>
.fba-q--zero {
  color: var(--yfn-text-secondary);
}
</style>
