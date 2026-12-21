<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ElImage as epImage } from 'element-plus/es/components/image/index'
import { t } from '../../../i18n'
import { toApiError } from '../../../api/http'
import { registerLocalElementPlus } from '../../../plugins/elementPlus'
import { loadRankExport, RankExportError, type KeywordExportRequest } from './rankExport'
import { downloadExportImage, exportFileName, renderRankExport, type ExportImage } from './rankExportPng'
import 'element-plus/theme-chalk/el-image-viewer.css'
import 'element-plus/theme-chalk/el-image.css'

registerLocalElementPlus(epImage)

const props = defineProps<{ request: KeywordExportRequest }>()
const emit = defineEmits<{ close: [] }>()
const controller = new AbortController()
const busy = ref(true)
const status = ref(t('km.exportPreparing'))
const summary = ref('')
const error = ref('')
const images = shallowRef<(ExportImage & { url: string; name: string })[]>([])
const urls = new Set<string>()
function release() { for (const url of urls) URL.revokeObjectURL(url); urls.clear() }
function close() { controller.abort(); emit('close') }
function visibilityChanged(visible: boolean) { if (!visible) close() }
function download(image: ExportImage & { name: string }) {
  try { downloadExportImage(image.blob, image.name) }
  catch { error.value = t('km.exportImageError') }
}
async function prepare() {
  const signal = controller.signal
  try {
    const sheet = await loadRankExport(props.request, signal, (done, total) => { status.value = t('km.exportLoading', { done, total }) })
    signal.throwIfAborted()
    summary.value = t('km.exportSummary', { keywords: sheet.groups.length, rows: sheet.groups.reduce((n, group) => n + group.rows.length, 0),
      from: sheet.dates[0] ?? sheet.snapshot.from, to: sheet.dates[sheet.dates.length - 1] ?? sheet.snapshot.to })
    if (sheet.siteSnapshots) summary.value = t('km.exportSitesSummary', { sites: sheet.siteSnapshots.map(snapshot => snapshot.scope.siteCode).join(' / ') }) + ' · ' + summary.value
    const generated = await renderRankExport(sheet, {
      title: t('km.exportImageTitle', { project: sheet.snapshot.projectName || sheet.snapshot.scope.projectId,
        site: sheet.siteSnapshots ? t('km.exportAllSites') : sheet.snapshot.scope.siteCode, position: t(sheet.snapshot.position === 'or' ? 'km.organic' : 'km.video') }),
      subtitle: summary.value, keyword: t('km.keywords'), asin: 'ASIN', noDates: t('km.exportNoDates'), failed: t('km.fetchFailed'),
      noData: t('km.cellNoData'), notSent: t('km.cellNotSent'),
      page: (index, total) => t('km.exportPage', { index, total }),
      site: site => t('km.exportSiteTitle', { site }),
    }, signal, (done, total) => { status.value = t('km.exportRendering', { done, total }) })
    signal.throwIfAborted()
    images.value = generated.map((image, index) => {
      const url = URL.createObjectURL(image.blob); urls.add(url)
      return { ...image, url, name: exportFileName(sheet, index, generated.length) }
    })
    status.value = images.value.length === 1 ? t('km.exportReadyOne') : t('km.exportReadyMany', { count: images.value.length })
    if (images.value.length === 1) download(images.value[0]!)
  } catch (caught) {
    if (signal.aborted) return
    release(); images.value = []
    if (caught instanceof RankExportError) {
      error.value = t(({ empty: props.request.siteCodes ? 'km.exportAllSitesEmpty' : 'km.exportEmpty', range: 'km.rangeError', changed: 'km.exportChanged', image: 'km.exportImageError', size: props.request.siteCodes ? 'km.exportSingleSizeError' : 'km.exportSizeError' } as const)[caught.code])
    } else {
      const value = toApiError(caught)
      error.value = t('km.exportError', { reason: value.reason ?? value.message })
    }
  } finally { if (!signal.aborted) busy.value = false }
}
watch(() => props.request, close, { flush: 'sync' })
onMounted(() => { void prepare() })
onBeforeUnmount(() => { controller.abort(); release() })
</script>

<template>
  <el-dialog :model-value="true" :title="t('km.exportTitle')" width="min(1080px, 96vw)" :close-on-click-modal="false" @update:model-value="visibilityChanged">
    <div class="km-exp">
      <div class="km-exp__meta">
        <p class="km-export-note">{{ t('km.exportScopeHint') }}</p>
        <p v-if="request.siteCodes" class="km-export-note">{{ t('km.exportAllSitesHint') }}</p>
      </div>
      <p v-if="busy || images.length" class="km-exp__status" role="status" aria-live="polite">{{ status }}</p>
      <el-alert v-if="error" type="error" :title="error" :closable="false" />
      <template v-if="images.length">
        <div class="km-exp__bar">
          <strong class="km-export-summary">{{ summary }}</strong>
          <span class="km-export-note">{{ t(request.siteCodes ? 'km.exportSinglePreviewHint' : 'km.exportPreviewHint') }}</span>
        </div>
        <div class="km-export-preview">
          <figure v-for="(image, index) in images" :key="image.url" class="km-exp__card">
            <figcaption>
              <span class="yfn-num">{{ t('km.exportPage', { index: index + 1, total: images.length }) }} · {{ image.width }} × {{ image.height }}</span>
              <el-button size="small" type="primary" plain @click="download(image)">{{ t('km.exportDownload') }}</el-button>
            </figcaption>
            <el-image :src="image.url" :alt="t('km.exportPreviewAlt', { index: index + 1 })" :preview-src-list="images.map(item => item.url)" :initial-index="index" preview-teleported lazy />
          </figure>
        </div>
      </template>
    </div>
    <template #footer><el-button size="small" @click="close">{{ busy ? t('km.exportCancel') : t('km.exportClose') }}</el-button></template>
  </el-dialog>
</template>

<style scoped>
.km-exp { display: flex; flex-direction: column; gap: 8px; }
.km-exp__meta { display: flex; flex-direction: column; gap: 2px; padding: 6px 10px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); }
.km-export-note { margin: 0; color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); line-height: 1.45; }
.km-exp__status { margin: 0; padding: 4px 8px; border-left: 3px solid var(--yfn-brand-600); border-radius: var(--yfn-radius-sm); background: var(--yfn-brand-50); color: var(--yfn-brand-700); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); }
.km-exp__bar { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; }
.km-export-summary { font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); }
.km-export-preview { max-height: 60vh; overflow: auto; background: var(--yfn-surface-sunken); padding: 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md); }
.km-exp__card { margin: 0 0 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); overflow: hidden; }
.km-exp__card:last-child { margin-bottom: 0; }
figcaption { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; padding: 6px 10px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border-subtle); color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); }
.km-export-preview :deep(.el-image) { display: block; width: 100%; background: var(--yfn-surface-panel); }
.km-export-preview :deep(.el-image__inner) { display: block; width: 100%; height: auto; }
</style>
