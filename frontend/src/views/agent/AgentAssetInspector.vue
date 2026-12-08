<script setup lang="ts">
// The approved prototype's non-modal inspector. Business state stays in the caller.
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import AgentNextIcon from './AgentNextIcon.vue'
const props = defineProps<{ open: boolean; title: string; busy?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const titleId = useId(), panel = ref<HTMLElement | null>(null)
let previous: HTMLElement | null = null
watch(() => props.open, async (open) => {
  if (open) {
    previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await nextTick()
    if (props.open) panel.value?.focus()
  } else if (previous?.isConnected) previous.focus()
})
function close(): void { if (!props.busy) emit('close') }
onBeforeUnmount(() => { if (props.open && previous?.isConnected) previous.focus() })
</script>
<template>
  <aside v-show="open" ref="panel" class="inspector" role="region" tabindex="-1" :aria-labelledby="titleId" @keydown.esc.stop.prevent="close">
    <header class="insp-h"><h2 :id="titleId">{{ title }}</h2><button type="button" class="icon-btn" aria-label="关闭详情" :disabled="busy" @click="close"><AgentNextIcon name="x"/></button></header>
    <div class="insp-b"><slot/></div>
    <footer v-if="$slots.footer" class="insp-f"><slot name="footer"/></footer>
  </aside>
</template>
