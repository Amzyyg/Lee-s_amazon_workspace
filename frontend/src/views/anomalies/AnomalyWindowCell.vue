<script setup lang="ts">
// Evaluation window of a row: only "7 days" / "14 days". The server's start ~ end dates are not repeated per row: they are
// shown once in the toolbar context, the Window column header title and the help.
import { t } from '../../i18n'
import './anomalies.css'

defineProps<{ periodDays: 7 | 14 | null }>()
</script>

<template>
  <span class="an-win">{{ t(periodDays === 14 ? 'anomalies.window.d14' : 'anomalies.window.d7') }}</span>
</template>
