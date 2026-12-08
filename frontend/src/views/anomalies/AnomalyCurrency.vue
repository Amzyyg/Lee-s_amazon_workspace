<script setup lang="ts">
// Currency code of a row's money columns (regional GBP/EUR for ASIN rows, original currency for campaign rows). A null
// currency is shown as "no data": the amounts beside it are then unknown, never silently in some default currency.
import AnomalyValue from './AnomalyValue.vue'
import './anomalies.css'

defineProps<{ code: string | null }>()
</script>

<template>
  <span v-if="code !== null" class="yfn-mono">{{ code }}</span>
  <AnomalyValue v-else :value="null" format="decimal" />
</template>
