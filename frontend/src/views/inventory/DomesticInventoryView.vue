<script setup lang="ts">
// Domestic inventory page: one published snapshot, two views over the same filters. The view is a route param,
// so a link always names the view it opens; an unknown value normalises to the SKU view instead of rendering a
// page that describes something else.
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageFrame from '../../components/layout/PageFrame.vue'
import { t } from '../../i18n'
import './domesticWorkspace.css'
import DomesticTransitPanel from './DomesticTransitPanel.vue'
import { DOMESTIC_VIEWS, type DomesticView } from './domesticCodec'

const route = useRoute()
const router = useRouter()

function viewOf(value: unknown): DomesticView {
  const single = Array.isArray(value) ? value[0] : value
  return DOMESTIC_VIEWS.includes(single as DomesticView) ? (single as DomesticView) : 'sku'
}

const view = computed(() => viewOf(route.params.view))

watch(
  () => route.params.view,
  (value) => {
    if (value !== undefined && viewOf(value) !== value) {
      void router.replace({ name: 'domestic-inventory', params: { view: view.value }, query: route.query })
    }
  },
  { immediate: true },
)

/**
 * Switching view keeps the applied filters and drops the page, the sort and the open row: the server sortable
 * fields differ between the two groupings, a page index counts different things, and a row key belongs to one
 * view. Unapplied draft edits are not carried over, because each view mounts its own query state.
 */
function onView(next: string | number | boolean): void {
  const target = String(next) as DomesticView
  if (target === view.value) return
  const query = { ...route.query }
  delete query['t.page']
  delete query['t.sort']
  delete query['t.dir']
  delete query['t.row']
  void router.push({ name: 'domestic-inventory', params: { view: target }, query })
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame class="dw-frame" dense layout="data" :title="t('nav.domesticInventory')">
      <template #tabs>
        <nav class="dw-modes" :aria-label="t('domestic.view.switch')">
          <button v-for="entry in DOMESTIC_VIEWS" :key="entry" type="button" class="dw-mode"
            :aria-current="view === entry ? 'page' : undefined" @click="onView(entry)">
            {{ t(entry === 'sku' ? 'domestic.ws.skuBook' : 'domestic.ws.register') }}
          </button>
        </nav>
      </template>
      <DomesticTransitPanel :view="view" />
    </PageFrame>
  </el-config-provider>
</template>
