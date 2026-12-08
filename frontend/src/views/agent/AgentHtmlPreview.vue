<script setup lang="ts">
// Explicit, isolated preview of ONE assistant html block. It is mounted only after the user clicks "Preview" (never while text
// streams) and unmounted on close, so nothing renders by itself. The model's HTML is only ever the escaped `srcdoc` of an iframe
// with an opaque origin (see agentPreview.ts); this component adds no message listener and passes nothing to the frame.
import { computed, ref } from 'vue'
import { t } from '../../i18n'
import { buildPreviewDocument, PREVIEW_WIDTHS, previewSandbox, type PreviewWidth } from './agentPreview'
import './agentPrototype.css'

const props = defineProps<{ source: string }>()
const emit = defineEmits<{ close: [] }>()

/** Scripts are an explicit per-preview switch (always off for a new preview); they only ever run inside the opaque-origin frame. */
const scripts = ref(false)
const width = ref<PreviewWidth>('fit')
const tall = ref(false)
const nonce = ref(0)

const widths: Array<{ id: PreviewWidth; label: () => string }> = [
  { id: 'fit', label: () => t('agent.preview.wFit') },
  { id: 'tablet', label: () => t('agent.preview.wTablet') },
  { id: 'phone', label: () => t('agent.preview.wPhone') },
]

const sandbox = computed(() => previewSandbox(scripts.value))
const doc = computed(() => buildPreviewDocument(props.source, scripts.value))
const frameStyle = computed(() => ({ maxWidth: PREVIEW_WIDTHS[width.value] }))
</script>

<template>
  <div class="html-preview" data-agent="html-preview">
    <div class="toolbar"><div class="seg" role="group" :aria-label="t('agent.preview.width')"><button v-for="item in widths" :key="item.id" type="button" :aria-pressed="width===item.id" :class="{on:width===item.id}" @click="width=item.id">{{ item.label() }}</button></div><label class="check-row" :title="t('agent.preview.scriptsHint')"><input type="checkbox" data-agent="html-preview-scripts" :checked="scripts" @change="scripts=($event.target as HTMLInputElement).checked"/><span>{{ t('agent.preview.scripts') }}</span></label><span class="grow"/><button type="button" class="btn xs" data-agent="html-preview-refresh" @click="nonce+=1">{{ t('agent.preview.refresh') }}</button><button type="button" class="btn xs" :aria-pressed="tall" @click="tall=!tall">{{ tall ? t('agent.preview.smaller') : t('agent.preview.larger') }}</button><button type="button" class="btn xs" data-agent="html-preview-close" @click="emit('close')">{{ t('agent.preview.close') }}</button></div>
    <p class="fine" role="note">{{ t('agent.preview.note') }}</p><p v-if="scripts" class="banner">{{ t('agent.preview.scriptsOn') }}</p>
    <div class="html-preview-stage" :class="{tall}"><iframe :key="`${nonce}:${scripts}`" data-agent="html-preview-frame" :style="frameStyle" :title="t('agent.preview.canvas')" :sandbox="sandbox" referrerpolicy="no-referrer" :srcdoc="doc"/></div>
  </div>
</template>
