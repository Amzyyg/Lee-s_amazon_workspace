<template>
  <section>
    <div class="card po-header-card">
      <div class="po-title-row">
        <div>
          <h2 class="po-title-main">Purchasing Order to Hozelock</h2>
          <div class="po-title-sub">
            表头公司信息来自管理员设置（只读），PO No. 将在保存导出时由服务端按当月最大批次 +1 锁定
          </div>
        </div>
        <span class="badge-blue">{{ loadingPreview ? '正在计算预览...' : '所有金额与汇总均由服务端实时计算' }}</span>
      </div>

      <div class="po-header-grid">
        <div class="po-meta-label">Company (CN)</div>
        <div class="po-meta-val cn-name">{{ header.company_cn || '-' }}</div>
        <div class="po-meta-label">PO No.</div>
        <div class="po-meta-val po-no mono">{{ displayPoNo || '-' }}</div>

        <div class="po-meta-label">Company (EN)</div>
        <div class="po-meta-val">{{ header.company_en || '-' }}</div>
        <div class="po-meta-label">Date</div>
        <div class="po-meta-val mono">{{ displayDate || '-' }}</div>

        <div class="po-meta-label">Brand</div>
        <div class="po-meta-val">{{ header.brand || '-' }}</div>
        <div class="po-meta-label">Unified Social Credit Code</div>
        <div class="po-meta-val mono">{{ header.credit_code || '-' }}</div>
      </div>
    </div>

    <div class="card">
      <div class="section-bar">
        <span>Items &amp; Prices</span>
        <span class="section-bar-sub">
          共 {{ rows.length }} 行 · 有效 {{ completeLines.length }} 行 · 相同 SKU 不可重复
        </span>
      </div>

      <div class="table-scroll-sticky">
        <table class="po-table">
          <thead>
            <tr>
              <th style="width: 230px;">Pack<br />Configuration</th>
              <th style="width: 215px;">CBX-Item No.</th>
              <th style="width: 155px;">Item Description</th>
              <th style="width: 66px;">Pcs. /<br />Qrt.</th>
              <th style="width: 136px;">Assortment<br />Structure</th>
              <th style="width: 88px;">Sales Type</th>
              <th style="width: 128px;">Quantity</th>
              <th style="width: 88px;">Unit<br />Price</th>
              <th style="width: 102px;">Amount</th>
              <th style="width: 82px;">No. of<br />Cartons</th>
              <th style="width: 94px;">Price per<br />Carton</th>
              <th style="width: 225px;">Instructions</th>
              <th style="width: 46px;">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in rows"
              :key="row.uid"
              :class="{ 'row-warn': previewBySku[row.sku] && previewBySku[row.sku].warning }"
            >
              <td class="pack-cell">
                <template v-if="rowMeta(row.sku)">
                  <div
                    class="pack-preview"
                    :class="{ expanded: expandedRows.has(row.uid) }"
                    :title="rowMeta(row.sku).pack_configuration"
                  >
                    {{ rowMeta(row.sku).pack_configuration }}
                  </div>
                  <div class="pack-meta">
                    <button type="button" class="link-btn" @click="togglePack(row.uid)">
                      {{ expandedRows.has(row.uid) ? '收起' : '展开全部' }}
                    </button>
                  </div>
                </template>
                <span v-else style="color: var(--text-muted);">请先选择 SKU</span>
              </td>

              <td>
                <div class="sku-cell-wrap">
                  <div
                    v-if="productBySku[row.sku]"
                    class="thumb-box sku-thumb"
                    @mouseenter="showHoverPic($event, productBySku[row.sku].pic_url)"
                    @mouseleave="hideHoverPic"
                  >
                    <img
                      v-if="productBySku[row.sku].pic_url"
                      :src="productBySku[row.sku].pic_url"
                      :alt="row.sku"
                    />
                    <span v-else class="thumb-placeholder">无图</span>
                  </div>
                  <select
                    v-model="row.sku"
                    class="select input-sm sku-select"
                    @change="schedulePreview"
                  >
                    <option value="">-- 选择 SKU --</option>
                    <option
                      v-for="p in products"
                      :key="p.sku"
                      :value="p.sku"
                      :disabled="usedSkus.has(p.sku) && p.sku !== row.sku"
                    >
                      {{ p.sku }} ({{ p.color }} {{ p.size_ft }}FT)
                    </option>
                  </select>
                </div>
              </td>

              <td>{{ rowMeta(row.sku) ? rowMeta(row.sku).item_description : '-' }}</td>
              <td class="num mono" style="text-align: center;">
                {{ rowMeta(row.sku) ? rowMeta(row.sku).carton_qty : '-' }}
              </td>
              <td>{{ rowMeta(row.sku) ? rowMeta(row.sku).assortment_structure : '-' }}</td>
              <td>{{ rowMeta(row.sku) ? rowMeta(row.sku).sales_type : '-' }}</td>

              <td>
                <div class="qty-wrap">
                  <input
                    v-model="row.qty"
                    type="number"
                    min="1"
                    step="1"
                    class="input input-sm qty-input mono"
                    placeholder="数量"
                    @input="schedulePreview"
                  />
                  <span
                    v-if="previewBySku[row.sku] && previewBySku[row.sku].warning"
                    class="warn-tag"
                  >
                    {{ previewBySku[row.sku].warning }}
                  </span>
                </div>
              </td>

              <td class="num mono">{{ previewBySku[row.sku] ? previewBySku[row.sku].unit_price : '-' }}</td>
              <td class="num mono" style="font-weight: 600; color: var(--navy);">
                {{ previewBySku[row.sku] ? previewBySku[row.sku].amount : '-' }}
              </td>
              <td class="num mono">{{ previewBySku[row.sku] ? previewBySku[row.sku].cartons : '-' }}</td>
              <td class="num mono">{{ previewBySku[row.sku] ? previewBySku[row.sku].price_per_carton : '-' }}</td>
              <td class="inst-cell">{{ previewBySku[row.sku] ? previewBySku[row.sku].instructions : '-' }}</td>
              <td style="text-align: center;">
                <button
                  type="button"
                  class="btn btn-danger btn-icon"
                  title="删除此行"
                  @click="removeRow(row.uid)"
                >
                  ×
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="table-toolbar">
        <div style="display: flex; align-items: center; gap: 10px;">
          <button
            type="button"
            class="btn btn-soft btn-sm"
            :disabled="allSkusUsed"
            @click="addRow"
          >
            + 添加行
          </button>
          <span class="action-note">
            {{ allSkusUsed ? '全部 SKU 已添加' : '若数量不是箱规整数倍，行内将出现黄色提醒但不拦截导出。' }}
          </span>
        </div>
        <span v-if="previewError" class="err-tag">{{ previewError }}</span>
      </div>
    </div>

    <div class="summary-grid">
      <div class="card">
        <div class="section-bar">
          <span>Quantity Summary</span>
          <span class="section-bar-sub">Country Block 可编辑</span>
        </div>
        <table class="sum-table">
          <thead>
            <tr>
              <th style="width: 42%;">Country Block</th>
              <th class="num">Quantity</th>
              <th class="num">No. of Cartons</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <input
                  v-model="countryBlock"
                  type="text"
                  class="input input-sm"
                  style="width: 92px; font-weight: 600;"
                  :placeholder="defaultCountryBlock"
                  @input="schedulePreview"
                />
              </td>
              <td class="num mono">{{ preview ? preview.total_qty : '-' }}</td>
              <td class="num mono">{{ preview ? preview.total_cartons : '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="card">
        <div class="section-bar">
          <span>Style Summary</span>
          <span class="section-bar-sub">按首次出现顺序汇总</span>
        </div>
        <table class="sum-table">
          <thead>
            <tr>
              <th>Style Name</th>
              <th class="num" style="width: 36%;">Quantity</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="st in styleSummary" :key="st.style_name">
              <td>{{ st.style_name }}</td>
              <td class="num mono">{{ st.qty }}</td>
            </tr>
            <tr v-if="!styleSummary.length">
              <td colspan="2" style="color: var(--text-muted); text-align: center;">暂无有效明细行</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="card">
        <div class="section-bar">
          <span>Totals</span>
          <span class="section-bar-sub">单价取小规则（对我方有利）</span>
        </div>
        <table class="sum-table">
          <tbody>
            <tr>
              <td class="label-cell">Total Amount:</td>
              <td class="num mono total-val">{{ preview ? preview.total_amount : '-' }}</td>
            </tr>
            <tr>
              <td class="label-cell">Currency:</td>
              <td class="mono" style="font-weight: 600;">{{ displayCurrency || '-' }}</td>
            </tr>
            <tr>
              <td class="label-cell">Total Quantity:</td>
              <td class="num mono total-val">{{ preview ? preview.total_qty : '-' }}</td>
            </tr>
            <tr>
              <td class="label-cell">Total No. of Cartons:</td>
              <td class="num mono total-val">{{ preview ? preview.total_cartons : '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="sticky-footer">
      <div class="sticky-footer-inner">
        <div class="sticky-metrics">
          <div class="sticky-metric">
            <span class="sticky-metric-label">Total Quantity:</span>
            <span class="sticky-metric-val mono">{{ preview ? preview.total_qty : '-' }}</span>
          </div>
          <div class="sticky-metric">
            <span class="sticky-metric-label">Total No. of Cartons:</span>
            <span class="sticky-metric-val mono">{{ preview ? preview.total_cartons : '-' }}</span>
          </div>
          <div class="sticky-metric">
            <span class="sticky-metric-label">Total Amount:</span>
            <span class="sticky-metric-val mono">
              {{ preview ? preview.total_amount : '-' }} {{ displayCurrency }}
            </span>
          </div>
        </div>
        <button
          type="button"
          class="btn btn-primary"
          style="height: 38px; padding: 0 22px; font-size: 14px;"
          :disabled="saving || !completeLines.length"
          @click="saveAndExport"
        >
          {{ saving ? '正在保存导出...' : '保存并导出 Excel' }}
        </button>
      </div>
    </div>
    <div v-if="hoverPic.url" class="pic-hover-pop" :style="hoverPicStyle">
      <img :src="hoverPic.url" alt="产品大图预览" />
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { api } from '../api.js'

const props = defineProps({
  notify: { type: Function, required: true }
})

const header = reactive({
  company_cn: '',
  company_en: '',
  brand: '',
  credit_code: '',
  po_no: '',
  date: '',
  currency: ''
})
const defaultCountryBlock = ref('')
const countryBlock = ref('')
const products = ref([])
const rows = ref([{ uid: 1, sku: '', qty: '' }])
const expandedRows = ref(new Set())
const preview = ref(null)
const previewError = ref('')
const loadingPreview = ref(false)
const saving = ref(false)

let rowSeq = 1
let debounceTimer = null
let previewReqSeq = 0

const usedSkus = computed(() => {
  const s = new Set()
  for (const r of rows.value) {
    if (r.sku) s.add(r.sku)
  }
  return s
})

const allSkusUsed = computed(() =>
  products.value.length > 0 && usedSkus.value.size >= products.value.length
)

const completeLines = computed(() => {
  const out = []
  for (const r of rows.value) {
    if (!r.sku) continue
    const n = Number(r.qty)
    if (Number.isInteger(n) && n > 0) {
      out.push({ sku: r.sku, qty: n })
    }
  }
  return out
})

const previewBySku = computed(() => {
  const map = {}
  if (preview.value && Array.isArray(preview.value.lines)) {
    for (const ln of preview.value.lines) {
      map[ln.sku] = ln
    }
  }
  return map
})

const productBySku = computed(() => {
  const map = {}
  for (const p of products.value) {
    map[p.sku] = p
  }
  return map
})

function rowMeta(sku) {
  if (!sku) return null
  return previewBySku.value[sku] || productBySku.value[sku] || null
}

const hoverPic = reactive({ url: '', top: 0, left: 0 })
const hoverPicStyle = computed(() => ({
  top: `${hoverPic.top}px`,
  left: `${hoverPic.left}px`
}))

function showHoverPic(event, url) {
  if (!url) return
  const rect = event.currentTarget.getBoundingClientRect()
  const size = 248
  const top = Math.min(Math.max(12, rect.top - 40), window.innerHeight - size - 12)
  const left = rect.right + 10 + size <= window.innerWidth
    ? rect.right + 10
    : Math.max(12, rect.left - size - 10)
  hoverPic.url = url
  hoverPic.top = top
  hoverPic.left = left
}

function hideHoverPic() {
  hoverPic.url = ''
}

const styleSummary = computed(() =>
  preview.value && Array.isArray(preview.value.style_summary) ? preview.value.style_summary : []
)

const displayPoNo = computed(() => (preview.value && preview.value.po_no) || header.po_no)
const displayDate = computed(() => (preview.value && preview.value.date) || header.date)
const displayCurrency = computed(() => (preview.value && preview.value.currency) || header.currency)

function effectiveCountryBlock() {
  return countryBlock.value.trim() || defaultCountryBlock.value
}

function togglePack(uid) {
  const next = new Set(expandedRows.value)
  if (next.has(uid)) next.delete(uid)
  else next.add(uid)
  expandedRows.value = next
}

function addRow() {
  rows.value.push({ uid: ++rowSeq, sku: '', qty: '' })
}

function removeRow(uid) {
  rows.value = rows.value.filter((r) => r.uid !== uid)
  if (!rows.value.length) {
    rows.value.push({ uid: ++rowSeq, sku: '', qty: '' })
  }
  schedulePreview()
}

async function runPreview() {
  const lines = completeLines.value
  if (!lines.length) {
    preview.value = null
    previewError.value = ''
    return
  }
  const seq = ++previewReqSeq
  loadingPreview.value = true
  previewError.value = ''
  try {
    const res = await api.previewOrder({
      country_block: effectiveCountryBlock(),
      lines
    })
    if (seq === previewReqSeq) {
      preview.value = res
    }
  } catch (err) {
    if (seq === previewReqSeq) {
      previewError.value = err.detail || '预览计算失败'
    }
  } finally {
    if (seq === previewReqSeq) {
      loadingPreview.value = false
    }
  }
}

function schedulePreview() {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(runPreview, 300)
}

async function loadGenerator() {
  try {
    const data = await api.getGenerator()
    header.company_cn = data.company_cn || ''
    header.company_en = data.company_en || ''
    header.brand = data.brand || ''
    header.credit_code = data.credit_code || ''
    header.po_no = data.po_no || ''
    header.date = data.date || ''
    header.currency = data.currency || ''
    defaultCountryBlock.value = data.default_country_block || ''
    countryBlock.value = defaultCountryBlock.value
    products.value = Array.isArray(data.products) ? data.products : []
  } catch (err) {
    props.notify(err.detail || '加载生成器数据失败', 'danger')
  }
}

function triggerDownload(url) {
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

async function saveAndExport() {
  const lines = completeLines.value
  if (!lines.length) return
  saving.value = true
  try {
    const saved = await api.createOrder({
      country_block: effectiveCountryBlock(),
      lines,
      expected_fingerprint: preview.value ? preview.value.fingerprint : undefined
    })
    triggerDownload(api.orderXlsxUrl(saved.id))
    props.notify(`订单 ${saved.po_no} 已保存，正在下载 Excel`)
    rows.value = [{ uid: ++rowSeq, sku: '', qty: '' }]
    expandedRows.value = new Set()
    preview.value = null
    previewError.value = ''
    await loadGenerator()
  } catch (err) {
    props.notify(err.detail || '保存并导出失败', 'danger')
    if (err.status === 409) runPreview()
  } finally {
    saving.value = false
  }
}

onMounted(loadGenerator)
onBeforeUnmount(() => clearTimeout(debounceTimer))
</script>

<style scoped>
.sku-cell-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sku-thumb {
  width: 40px;
  height: 40px;
  cursor: zoom-in;
}
.sku-select {
  flex: 1;
  min-width: 0;
}
.pic-hover-pop {
  position: fixed;
  z-index: 95;
  width: 248px;
  height: 248px;
  padding: 6px;
  background: #FFFFFF;
  border: 2px solid var(--navy);
  border-radius: 8px;
  box-shadow: var(--shadow-lg);
  pointer-events: none;
  display: flex;
  align-items: center;
  justify-content: center;
}
.pic-hover-pop img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  border-radius: 4px;
}
</style>
