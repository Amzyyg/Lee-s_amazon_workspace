<script setup lang="ts">
import { computed } from 'vue'
import ValueText from '../../components/value/ValueText.vue'

const props = defineProps<{ value: string | null }>()
// These are decimal strings. Format the published digits rather than rounding a small nonzero balance to 0.
const digits = computed(() => {
  if (props.value === null) return null
  const [whole = '', fraction = ''] = props.value.split('.')
  const decimals = fraction.replace(/0+$/, '')
  if (!decimals && /^[-+]?0+$/.test(whole)) return '0'
  const integer = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return decimals ? `${integer}.${decimals}` : integer
})
</script>

<template>
  <ValueText v-if="digits === null" state="null" />
  <span v-else class="dw-qty" :class="{ 'dw-qty--zero': digits === '0' }" :title="value ?? undefined">{{ digits }}</span>
</template>
