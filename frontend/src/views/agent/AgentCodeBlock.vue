<script setup lang="ts">
// A fenced code block of an assistant reply: language label, copy action and, for html/htm, a Source <-> Preview switch.
// The source is always shown and copied exactly as written (text node inside <pre>; never interpreted). Preview is opt-in
// (button click), unavailable while the reply is still streaming or the block is unfinished/too large, and per block instance.
import { computed, ref, watch } from 'vue'
import { t, type MessageKey } from '../../i18n'
import AgentCopyButton from './AgentCopyButton.vue'
import AgentHtmlPreview from './AgentHtmlPreview.vue'
import { canPreview, isHtmlLang } from './agentPreview'
import './agentPrototype.css'

const props = defineProps<{ code: string; lang: string; closed: boolean; live: boolean }>()

const mode = ref<'source' | 'preview'>('source')
const isHtml = computed(() => isHtmlLang(props.lang))
const label = computed(() => (props.lang !== '' ? props.lang : t('agent.md.code')))
/** Why the preview cannot be opened right now (null = it can). */
const blocked = computed<MessageKey | null>(() => {
  if (!props.closed) return 'agent.preview.unfinished'
  if (props.live) return 'agent.preview.live'
  if (!canPreview(props.code)) return props.code === '' ? 'agent.preview.empty' : 'agent.preview.tooLarge'
  return null
})

watch(blocked, (reason) => {
  if (reason !== null) mode.value = 'source'
})
</script>

<template>
  <div class="code-block" data-agent="code-block" :data-lang="lang || 'text'">
    <div class="code-head"><span>{{ label }}</span><span class="sp"/><div v-if="isHtml" class="actions" role="group" :aria-label="t('agent.preview.tabs')"><button type="button" class="act" :aria-pressed="mode==='source'" @click="mode='source'">{{ t('agent.preview.source') }}</button><button type="button" class="act" data-agent="html-preview-open" :aria-pressed="mode==='preview'" :disabled="blocked!==null" :title="blocked ? t(blocked) : undefined" @click="mode='preview'">{{ t('agent.preview.preview') }}</button></div><AgentCopyButton :text="code" :label="t('agent.md.copyCode')"/></div>
    <p v-if="isHtml && blocked && mode==='source'" class="fine code-note">{{ t(blocked) }}</p>
    <pre v-if="mode==='source'" tabindex="0" :aria-label="label"><code>{{ code }}</code></pre>
    <AgentHtmlPreview v-else :source="code" @close="mode='source'"/>
  </div>
</template>
