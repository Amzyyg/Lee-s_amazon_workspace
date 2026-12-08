<script setup lang="ts">
// One server state as a chip: node states use their own tone; any other code is shown verbatim and neutral.
import { computed } from 'vue'
import { nodeStateText, rowStateText, stateTone } from './drFormat'

const props = withDefaults(defineProps<{ state: string; kind?: 'node' | 'row' }>(), { kind: 'node' })
const tone = computed(() => stateTone(props.state))
const text = computed(() => (props.kind === 'node' ? nodeStateText(props.state) : rowStateText(props.state)))
</script>

<template>
  <span class="dr-state" :class="`dr-state--${tone}`">{{ text }}</span>
</template>
