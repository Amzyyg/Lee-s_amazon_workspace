<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElInputNumber as epInputNumber } from 'element-plus/es/components/input-number/index'
import { t } from '../../../i18n'
import { registerLocalElementPlus } from '../../../plugins/elementPlus'
import type { AmzCreateTarget, AmzTargetConfig, AmzTargetType } from '../../../types/amazonMonitor'
import 'element-plus/theme-chalk/el-input-number.css'

registerLocalElementPlus(epInputNumber)

// Mount only after the editor has its initial values. Fields have no API or dialog of their own.
const props = defineProps<{ type: AmzTargetType; sites: string[]; locked: boolean; globalEnabled: boolean | null; initial?: AmzTargetConfig }>()
const emit = defineEmits<{ submit: [] }>()
const original = props.initial?.target
const originalIdentity = (props.type === 'shop' ? original?.sellerId : props.type === 'asin' ? original?.asin : original?.keyword) ?? ''
const site = ref(original?.site ?? ''), identity = ref(originalIdentity), name = ref(original?.name ?? ''), enabled = ref(original?.enabled ?? true)
const focus = ref(props.initial?.targetAsins?.join(', ') ?? ''), maxPages = ref<number | undefined>(original ? props.initial?.maxPages ?? undefined : 3)
const confirmed = ref(false), error = ref('')
const sellerPattern = /^[a-z0-9]{1,32}$/i
const shopLink = ref(''), linkUnrecognized = ref(false)
function fillSellerFromLink(text: string) {
  shopLink.value = text
  linkUnrecognized.value = false
  if (!text.trim()) return
  try {
    const url = new URL(text.trim().replaceAll('\\&', '&'))
    const host = url.hostname.replace(/^www\./, '')
    const sellers = url.searchParams.getAll('me'), id = sellers[0] ?? ''
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && props.sites.some(s => s.toLowerCase() === host) && sellers.length === 1 && sellerPattern.test(id)) {
      identity.value = id.toUpperCase()
      if (error.value === t('amz.add.sellerInvalid')) error.value = ''
      return
    }
  } catch { /* The optional link may be incomplete while typing. */ }
  linkUnrecognized.value = true
}
const normalize = (v: string) => props.type === 'keyword' ? v.trim() : v.trim().toUpperCase()
const replacing = computed(() => !!original && (site.value !== original.site || normalize(identity.value) !== normalize(originalIdentity)))
const needsConfirmation = computed(() => replacing.value && !confirmed.value)
watch([site, identity], () => { confirmed.value = false }, { flush: 'sync' })
const identityLabel = computed(() => t(props.type === 'shop' ? 'amz.target.seller' : props.type === 'asin' ? 'amz.target.asinId' : 'amz.target.keyword'))
function payload(): AmzCreateTarget | null {
  if (props.locked || needsConfirmation.value) return null
  error.value = ''
  function invalid(key: 'amz.add.siteRequired' | 'amz.add.sellerInvalid' | 'amz.add.asinInvalid' | 'amz.add.wordInvalid' | 'amz.add.focusInvalid' | 'amz.add.pagesInvalid'): null { error.value = t(key); return null }
  if (!props.sites.includes(site.value)) return invalid('amz.add.siteRequired')
  const value = normalize(identity.value), base = { site: site.value, name: name.value.trim(), enabled: enabled.value }
  if (props.type === 'shop') return sellerPattern.test(value) ? { ...base, type: 'shop', sellerId: value } : invalid('amz.add.sellerInvalid')
  if (props.type === 'asin') return /^[a-z0-9]{10}$/i.test(value) ? { ...base, type: 'asin', asin: value } : invalid('amz.add.asinInvalid')
  if (!value || value.length > 200) return invalid('amz.add.wordInvalid')
  const entries = focus.value.trim().split(/[\s,，;；]+/).filter(Boolean)
  if (entries.length > 100 || entries.some(a => !/^[A-Za-z0-9]{10}$/.test(a))) return invalid('amz.add.focusInvalid')
  const asins = [...new Set(entries.map(a => a.toUpperCase()))], pages = maxPages.value
  if ((pages !== undefined || !original || props.initial?.maxPages != null) && (pages === undefined || !Number.isInteger(pages) || pages < 1 || pages > 3)) return invalid('amz.add.pagesInvalid')
  return { ...base, type: 'keyword', keyword: value, ...(props.initial?.targetAsins === null && !asins.length ? {} : { targetAsins: asins }), ...(pages === undefined ? {} : { maxPages: pages }) }
}
defineExpose({ payload, enabled, needsConfirmation })
</script>

<template>
  <form class="target-form" @submit.prevent="emit('submit')">
    <label><span>{{ t('amz.target.site') }}</span><el-select v-model="site" data-amz="add-site" :aria-label="t('amz.target.site')" :placeholder="t('amz.add.selectSite')" :disabled="locked"><el-option v-for="item in sites" :key="item" :value="item" :label="item" /></el-select></label>
    <template v-if="type === 'shop' && !original">
      <label><span>{{ t('amz.add.shopLink') }}</span><el-input :model-value="shopLink" data-amz="add-shop-link" :aria-label="t('amz.add.shopLink')" :placeholder="t('amz.add.shopLinkHint')" :disabled="locked" @update:model-value="fillSellerFromLink" /></label>
      <p v-if="linkUnrecognized" role="status">{{ t('amz.add.shopLinkInvalid') }}</p>
    </template>
    <label><span>{{ identityLabel }}</span><el-input v-model="identity" data-amz="add-identity" :aria-label="identityLabel" :maxlength="200" :disabled="locked" /></label>
    <label><span>{{ t('amz.add.name') }}</span><el-input v-model="name" :aria-label="t('amz.add.name')" maxlength="200" :disabled="locked" /></label>
    <template v-if="type === 'keyword'">
      <label><span>{{ t('amz.add.focus') }}</span><el-input v-model="focus" data-amz="add-focus" type="textarea" :rows="2" :aria-label="t('amz.add.focus')" :placeholder="t('amz.add.focusHint')" :disabled="locked" /></label>
      <label><span>{{ t('amz.add.pages') }}</span><el-input-number v-model="maxPages" data-amz="add-pages" :min="1" :max="3" :step="1" :precision="0" :aria-label="t('amz.add.pages')" :disabled="locked" /></label>
    </template>
    <label class="check"><input type="checkbox" :checked="enabled" data-amz="add-enabled" :disabled="locked" @change="enabled = ($event.target as HTMLInputElement).checked" />{{ t('amz.add.enabled') }}</label>
    <p v-if="enabled" class="note">{{ t(globalEnabled === true ? 'amz.add.scheduled' : globalEnabled === false ? 'amz.add.globalOff' : 'amz.add.globalUnknown') }}</p>
    <label v-if="replacing" class="check"><input type="checkbox" data-amz="confirm-replace" :checked="confirmed" :disabled="locked" @change="confirmed = ($event.target as HTMLInputElement).checked" />{{ t('amz.manage.replace') }}</label>
    <p v-if="error" role="alert">{{ error }}</p>
  </form>
</template>
<style scoped>
.target-form { display: grid; gap: 8px; }
.target-form label { display: grid; gap: 3px; min-width: 0; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary); }
.target-form .check { display: flex; align-items: center; gap: 6px; padding: 5px 8px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); color: var(--yfn-text-body); font-weight: var(--yfn-fw-medium); cursor: pointer; }
.target-form p { margin: 0; font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); }
.target-form [role=alert] { padding: 5px 8px; border: 1px solid var(--yfn-danger-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-danger-50); color: var(--yfn-danger-600); }
</style>
