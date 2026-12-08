<script setup lang="ts">
// Priority advertising objects built ONLY from the campaign roots the ASIN reply already returned (no extra request, no
// cross-account search). An object is listed when it spent in the recent 7 days without a single attributed order: an
// observation, not proof of avoidable loss (attribution may still be maturing). The list is explicitly based on the returned
// roots, never an exhaustive ranking. A shared campaign (several ASINs) is labelled and its spend is never allocated here.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { BdCampaignRoot } from '../../types/businessDiagnostics'
import { priorityRoots } from './asinDiagnosis'
import { amountCurrency, fmt } from './diagnosticsFormat'
import type { Conversion } from '../../types/currency'

const props = defineProps<{ roots: readonly BdCampaignRoot[]; conversion: Conversion | null }>()
const emit = defineEmits<{ open: [root: BdCampaignRoot] }>()

const view = computed(() => priorityRoots(props.roots))
</script>

<template>
  <section class="bd-adp" :aria-label="t('bd.adx.priority.title')" data-section="ad-priority">
    <header class="bd-adp__head">
      <h4 class="bd-subtitle">{{ t('bd.adx.priority.title') }}</h4>
      <span class="bd-muted">{{ t('bd.adx.priority.scope', { count: view.considered }) }}</span>
    </header>
    <p v-if="view.items.length === 0" class="bd-muted">{{ t('bd.adx.priority.none') }}</p>
    <ul v-else class="bd-adp__list">
      <li v-for="item in view.items" :key="item.key" class="bd-adp__item" :class="{ 'bd-adp__item--shared': item.shared }">
        <div class="bd-adp__main">
          <span class="bd-adp__name" :title="item.name">{{ item.name }}</span>
          <span class="bd-chip">{{ item.adType }}</span>
          <span v-if="item.shared" class="bd-chip bd-chip--warn">{{ t('bd.ads.assoc.mixed', { count: item.sharedCount }) }}</span>
          <span class="bd-adp__spend">{{ t('bd.metric.adSpend') }} {{ fmt(item.spend, 'money') }} <small>{{ amountCurrency(conversion, item.currency) }}</small></span>
        </div>
        <p class="bd-adp__why">{{ item.reasons.join('；') }}</p>
        <p v-if="item.shared" class="bd-adp__why bd-adp__why--warn">{{ t('bd.adx.sharedNote') }}</p>
        <el-button size="small" type="primary" plain :aria-label="t('bd.ads.drillAria', { name: item.name })" @click="emit('open', item.root)">{{ t('bd.ads.drill') }}</el-button>
      </li>
    </ul>
  </section>
</template>
