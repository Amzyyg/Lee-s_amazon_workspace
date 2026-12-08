<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import './agentPrototype.css'
const props = withDefaults(defineProps<{ open: boolean; title: string; wide?: boolean; busy?: boolean }>(), { wide: false, busy: false })
const emit = defineEmits<{ close: [] }>()
const element = ref<HTMLDialogElement | null>(null)
const titleId = useId()
function close(): void { if (!props.busy) emit('close') }
watch(() => props.open, async open => {
  await nextTick()
  const dialog = element.value
  if (!dialog) return
  if (open && !dialog.open) dialog.showModal()
  else if (!open && dialog.open) dialog.close()
}, { immediate: true, flush: 'post' })
onBeforeUnmount(() => element.value?.close())
</script>
<template>
  <dialog ref="element" class="dlg" :class="{wide}" :aria-labelledby="titleId" @cancel.prevent="close">
    <div class="dlg-form">
      <header class="dlg-h"><h2 :id="titleId">{{ title }}</h2><button type="button" class="icon-btn" aria-label="关闭" :disabled="busy" @click="close"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
      <div class="dlg-b"><slot/></div>
      <footer v-if="$slots.footer" class="dlg-f"><slot name="footer"/></footer>
    </div>
  </dialog>
</template>
