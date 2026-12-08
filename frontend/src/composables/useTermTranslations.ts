import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { toApiError } from '../api/http'
import { lookupTranslations, translateTexts, translationBatches, translatableTermTexts, type TranslationItem } from '../api/translations'
import { t } from '../i18n'

export function useTermTranslations(source: () => readonly (string | null)[]) {
  const texts = computed(() => translatableTermTexts(source()))
  const items = shallowRef<ReadonlyMap<string, TranslationItem>>(new Map())
  const loading = ref(false)
  const busy = ref(false)
  const error = ref('')
  const uncertain = ref(false)
  let controller: AbortController | null = null
  const pending = computed(() => texts.value.filter(text => text.length <= 500 && !items.value.get(text)?.translation))
  const tooLong = computed(() => texts.value.filter(text => text.length > 500).length)
  const failed = computed(() => [...items.value.values()].filter(item => item.status === 'failed'))
  const status = computed(() => {
    if (error.value) return error.value
    if (loading.value) return t('translate.lookup')
    if (busy.value) return t('translate.busy')
    const notes: string[] = []
    if (tooLong.value) notes.push(t('translate.tooLong', { count: tooLong.value }))
    if (failed.value.length) {
      notes.push(t('translate.partial', { count: failed.value.length }))
      if (failed.value.some(item => item.errorCode === 'noModelsConfigured')) notes.push(t('translate.noModels'))
      else if (failed.value.some(item => item.errorCode === 'modelsExhausted')) notes.push(t('translate.exhausted'))
    } else if (texts.value.length && pending.value.length === 0 && !tooLong.value) notes.push(t('translate.done'))
    return notes.join(' ')
  })
  function merge(result: TranslationItem[]) {
    const next = new Map(items.value)
    for (const item of result) next.set(item.text, item)
    items.value = next
  }
  async function lookup() {
    controller?.abort()
    const active = new AbortController()
    controller = active
    items.value = new Map()
    error.value = ''
    busy.value = false
    loading.value = true
    try {
      for (const batch of translationBatches(texts.value)) {
        const result = await lookupTranslations(batch, active.signal)
        if (active.signal.aborted) return
        merge(result)
      }
      if (!active.signal.aborted) uncertain.value = false
    } catch (caught) {
      if (!active.signal.aborted) error.value = `${t('translate.lookupFailed')} ${toApiError(caught).reason ?? ''}`
    } finally { if (controller === active) loading.value = false }
  }
  async function translate() {
    if (busy.value || loading.value || uncertain.value || !pending.value.length) return
    controller?.abort()
    const active = new AbortController()
    controller = active
    const batches = translationBatches(pending.value)
    busy.value = true
    error.value = ''
    try {
      for (const batch of batches) {
        const result = await translateTexts(batch, active.signal)
        if (active.signal.aborted) return
        merge(result)
        // A failed batch needs user attention; don't blindly charge through all remaining pages/batches.
        if (result.some(item => item.status === 'failed')) break
      }
    } catch (caught) {
      if (active.signal.aborted) return
      const api = toApiError(caught)
      uncertain.value = api.kind === 'network' || api.kind === 'timeout' || api.kind === 'invalid'
      error.value = uncertain.value ? t('translate.unknown') : `${t('translate.failed')} ${api.reason ?? api.message}`
    } finally { if (controller === active) busy.value = false }
  }
  watch(() => JSON.stringify(texts.value), () => { void lookup() }, { immediate: true })
  onBeforeUnmount(() => controller?.abort())
  return { items, loading, busy, error, uncertain, status, pending, lookup, translate,
    text: (source: string | null) => source ? items.value.get(source.trim())?.translation ?? null : null }
}
export type TermTranslations = ReturnType<typeof useTermTranslations>
