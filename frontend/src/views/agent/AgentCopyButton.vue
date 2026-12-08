<script setup lang="ts">
// Copies a piece of text (a code block's source or a whole reply) to the clipboard. Plain text only; reports the outcome.
import { onBeforeUnmount, ref } from 'vue'
import { t } from '../../i18n'
import AgentNextIcon from './AgentNextIcon.vue'

const props = defineProps<{ text: string; label?: string }>()

const state = ref<'idle' | 'copied' | 'failed'>('idle')
let timer: ReturnType<typeof setTimeout> | null = null

function legacyCopy(text: string): boolean {
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

async function copy(): Promise<void> {
  let ok = false
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(props.text)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) ok = legacyCopy(props.text)
  state.value = ok ? 'copied' : 'failed'
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => (state.value = 'idle'), 1800)
}

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
})
</script>

<template>
  <button type="button" class="act" :class="{ 't-good':state==='copied','t-bad':state==='failed' }" data-agent="copy" :aria-label="label ?? t('agent.md.copy')" @click="copy"><AgentNextIcon :name="state==='copied' ? 'check' : 'copy'" class="sm"/><span>{{ state==='copied' ? t('agent.md.copied') : state==='failed' ? t('agent.md.copyFailed') : (label ?? t('agent.md.copy')) }}</span><span class="sr-only" role="status" aria-live="polite">{{ state==='copied' ? t('agent.md.copied') : state==='failed' ? t('agent.md.copyFailed') : '' }}</span></button>
</template>
