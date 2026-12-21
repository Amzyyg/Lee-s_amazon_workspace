<template>
  <!-- Locked State: NO price data loaded or rendered -->
  <section v-if="!session.admin" class="card">
    <div class="lock-stage">
      <div class="lock-card">
        <div class="lock-icon">锁</div>
        <h2>价格表已锁定（仅管理员可见）</h2>
        <p>请输入管理员密码以查看和维护产品价格表、配件清单及公司表头设置。未解锁前不会加载任何价格数据。</p>
        <form class="lock-form" @submit.prevent="handleUnlock">
          <input
            v-model="adminPwd"
            type="password"
            class="input"
            placeholder="请输入管理员密码"
            autocomplete="off"
            :disabled="unlocking"
          />
          <button type="submit" class="btn btn-primary" :disabled="unlocking">
            {{ unlocking ? '验证中...' : '解锁' }}
          </button>
        </form>
        <div v-if="unlockErr" class="err-tag" style="margin-top: 10px; display: block;">
          {{ unlockErr }}
        </div>
      </div>
    </div>
  </section>

  <!-- Unlocked State -->
  <section v-else class="card">
    <div class="section-bar">
      <span>价格表与系统维护（管理员模式）</span>
      <div style="display: flex; align-items: center; gap: 12px;">
        <span v-if="adminExpiryText" class="section-bar-sub mono">
          解锁有效期至：{{ adminExpiryText }}
        </span>
        <button type="button" class="btn btn-soft btn-sm" @click="handleLock">锁定</button>
      </div>
    </div>

    <div class="sub-tabs">
      <div class="sub-tab-group">
        <button
          type="button"
          class="sub-tab"
          :class="{ active: subTab === 'products' }"
          @click="subTab = 'products'"
        >
          产品价格表
        </button>
        <button
          type="button"
          class="sub-tab"
          :class="{ active: subTab === 'accessories' }"
          @click="subTab = 'accessories'"
        >
          配件清单
        </button>
        <button
          type="button"
          class="sub-tab"
          :class="{ active: subTab === 'settings' }"
          @click="subTab = 'settings'"
        >
          表头与参数设置
        </button>
      </div>
      <div v-if="subTab === 'products'">
        <button type="button" class="btn btn-primary btn-sm" @click="openProductModal(null)">
          + 新增产品
        </button>
      </div>
    </div>

    <!-- Sub-tab 1: Products Table -->
    <div v-if="subTab === 'products'">
      <div class="table-scroll">
        <table class="price-table">
          <thead>
            <tr>
              <th style="width: 56px;">Pic</th>
              <th style="width: 98px;">Color</th>
              <th style="width: 112px;">SKU</th>
              <th style="width: 58px;">Size<br />(FT)</th>
              <th style="width: 66px;">箱规</th>
              <th style="width: 82px;">采购价<br />RMB ¥</th>
              <th style="width: 82px;">采购价<br />USD $</th>
              <th style="width: 102px;">授权费 $</th>
              <th style="width: 86px;">总价 $<br /><span style="font-weight: 400;">(只读)</span></th>
              <th
                v-for="a in accessories"
                :key="a.id"
                class="acc-th"
                :title="`${a.name} × ${a.qty}`"
              >
                {{ a.name }}<br /><span class="mono">× {{ a.qty }}</span>
              </th>
              <th style="width: 108px;">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in products" :key="p.id">
              <td>
                <div class="thumb-box">
                  <img v-if="p.pic_url" :src="p.pic_url" :alt="p.sku" />
                  <span v-else class="thumb-placeholder">{{ p.size_ft }}FT</span>
                </div>
              </td>
              <td>{{ p.color }}</td>
              <td class="mono" style="font-weight: 700; color: var(--navy);">{{ p.sku }}</td>
              <td class="num mono" style="text-align: center;">{{ p.size_ft }}</td>
              <td class="num">
                <input
                  v-model.trim="inlineDrafts[p.id].carton_qty"
                  type="text"
                  inputmode="numeric"
                  class="input input-sm mono inline-num inline-carton"
                  @blur="saveInlineProduct(p)"
                  @keydown.enter="$event.target.blur()"
                />
              </td>
              <td class="num">
                <input
                  v-model.trim="inlineDrafts[p.id].purchase_rmb"
                  type="text"
                  inputmode="decimal"
                  class="input input-sm mono inline-num"
                  @blur="saveInlineProduct(p)"
                  @keydown.enter="$event.target.blur()"
                />
              </td>
              <td class="num">
                <input
                  v-model.trim="inlineDrafts[p.id].purchase_usd"
                  type="text"
                  inputmode="decimal"
                  class="input input-sm mono inline-num"
                  @blur="saveInlineProduct(p)"
                  @keydown.enter="$event.target.blur()"
                />
              </td>
              <td class="num">
                <div class="fee-cell-box">
                  <input
                    v-model.trim="inlineDrafts[p.id].license_fee_usd"
                    type="text"
                    inputmode="decimal"
                    class="input input-sm mono inline-num"
                    :class="{ 'inline-fee-manual': p.license_fee_manual }"
                    @input="inlineDrafts[p.id].feeDirty = true"
                    @blur="saveInlineFee(p)"
                    @keydown.enter="$event.target.blur()"
                  />
                  <div v-if="p.license_fee_manual" class="fee-meta-row">
                    <span class="fee-manual-tag">手动</span>
                    <button
                      type="button"
                      class="fee-restore-btn"
                      title="恢复按费率自动计算"
                      :disabled="restoringFeeIds.has(p.id)"
                      @mousedown.prevent
                      @click="restoreLicenseFee(p)"
                    >
                      恢复比例
                    </button>
                  </div>
                </div>
              </td>
              <td class="num mono"><span class="ro-pill">{{ fmtThousands(p.total_price_usd) }}</span></td>
              <td v-for="a in accessories" :key="a.id" class="acc-col">
                <div class="acc-cell-box">
                  <input
                    type="checkbox"
                    class="acc-check"
                    :checked="p.accessory_ids.includes(a.id)"
                    @change="toggleProductAccessory(p, a.id, $event.target.checked)"
                  />
                  <template v-if="p.accessory_ids.includes(a.id)">
                    <div v-if="getCellPic(p, a.id)" class="acc-pic-wrap">
                      <div
                        class="thumb-box acc-thumb"
                        title="点击替换配件图"
                        @click="pickAccessoryPic(p.id, a.id)"
                        @mouseenter="showHoverPic($event, getCellPic(p, a.id))"
                        @mouseleave="hideHoverPic"
                      >
                        <img :src="getCellPic(p, a.id)" :alt="`${p.sku}-${a.name}`" />
                      </div>
                      <button
                        type="button"
                        class="acc-pic-clear"
                        title="清除配件图"
                        @click.stop="clearAccessoryPic(p.id, a.id)"
                      >
                        ×
                      </button>
                    </div>
                    <button
                      v-else
                      type="button"
                      class="acc-add-pic"
                      title="上传该 SKU 配件图"
                      @click="pickAccessoryPic(p.id, a.id)"
                    >
                      +图
                    </button>
                  </template>
                </div>
              </td>
              <td>
                <div style="display: flex; gap: 4px; justify-content: center;">
                  <button type="button" class="btn btn-soft btn-sm" @click="openProductModal(p)">编辑</button>
                  <button type="button" class="btn btn-danger btn-sm" @click="confirmDeleteProduct = p">删</button>
                </div>
              </td>
            </tr>
            <tr v-if="!loading && !products.length">
              <td :colspan="10 + accessories.length" style="text-align: center; padding: 24px; color: var(--text-muted);">
                暂无产品记录
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="table-toolbar">
        <span class="action-note">
          箱规、采购价 RMB/USD 与授权费 $ 均支持表内直接修改（失焦或回车保存）；手动固定授权费的行不受费率比例影响，可点「恢复比例」恢复按比例计算；勾选的配件格可上传或清除配件图。
        </span>
        <input
          ref="accPicInput"
          type="file"
          accept="image/*"
          style="display: none;"
          @change="onAccessoryPicSelected"
        />
      </div>
    </div>

    <!-- Sub-tab 2: Accessories Editor -->
    <div v-else-if="subTab === 'accessories'">
      <form
        style="padding: 14px 16px; display: flex; gap: 10px; align-items: flex-end; border-bottom: 1px solid var(--border); background: #F9FBFE;"
        @submit.prevent="addAccessory"
      >
        <div class="filter-item">
          <label for="newAccName">新配件英文名称</label>
          <input id="newAccName" v-model.trim="newAcc.name" class="input" style="width: 280px;" placeholder="例如：Storage Bag" />
        </div>
        <div class="filter-item">
          <label for="newAccQty">默认数量</label>
          <input id="newAccQty" v-model.number="newAcc.qty" type="number" min="1" step="1" class="input mono" style="width: 90px;" />
        </div>
        <button type="submit" class="btn btn-primary btn-sm" style="height: 32px; padding: 0 14px;">+ 添加配件</button>
        <span class="action-note" style="margin-left: auto;">
          顺序即 Pack Configuration 拼接顺序（格式：name × qty）
        </span>
      </form>

      <div class="table-scroll">
        <table class="std-table">
          <thead>
            <tr>
              <th style="width: 70px;">顺序</th>
              <th>配件名称 (Name)</th>
              <th style="width: 110px;">数量 (Qty)</th>
              <th style="width: 180px;">图片</th>
              <th style="width: 240px;">显示标签预览</th>
              <th style="width: 250px; text-align: right;">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(a, idx) in accessories" :key="a.id">
              <td class="mono" style="font-weight: 600;">#{{ a.position }}</td>
              <td>
                <input
                  v-model.trim="a.name"
                  type="text"
                  class="input input-sm"
                  style="width: 100%;"
                  @change="saveAccessory(a)"
                />
              </td>
              <td>
                <input
                  v-model.number="a.qty"
                  type="number"
                  min="1"
                  step="1"
                  class="input input-sm mono"
                  style="width: 82px;"
                  @change="saveAccessory(a)"
                />
              </td>
              <td>
                <div v-if="distinctAccessoryPics(a.id).length" class="acc-pics-strip">
                  <div
                    v-for="url in distinctAccessoryPics(a.id)"
                    :key="url"
                    class="thumb-box acc-strip-thumb"
                    @mouseenter="showHoverPic($event, url)"
                    @mouseleave="hideHoverPic"
                  >
                    <img :src="url" :alt="a.name" />
                  </div>
                </div>
                <span v-else style="color: var(--text-muted);">-</span>
              </td>
              <td class="mono" style="color: var(--navy);">{{ a.name }} × {{ a.qty }}</td>
              <td>
                <div class="row-actions">
                  <button type="button" class="btn btn-sm" :disabled="idx === 0" @click="moveAccessory(a, -1)">上移</button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="idx === accessories.length - 1"
                    @click="moveAccessory(a, 1)"
                  >
                    下移
                  </button>
                  <button type="button" class="btn btn-danger btn-sm" @click="confirmDeleteAccessory = a">删除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Sub-tab 3: Settings Form -->
    <div v-else>
      <form @submit.prevent="saveSettings">
        <div class="settings-grid">
          <div class="form-field">
            <label for="setCompanyCn">公司中文名 (Company CN · 模板 C2)</label>
            <input id="setCompanyCn" v-model.trim="settings.company_cn" class="input" required />
          </div>
          <div class="form-field">
            <label for="setCompanyEn">公司英文名 (Company EN · 模板 C3)</label>
            <input id="setCompanyEn" v-model.trim="settings.company_en" class="input" required />
          </div>
          <div class="form-field">
            <label for="setBrand">品牌 (Brand · 模板 C4)</label>
            <input id="setBrand" v-model.trim="settings.brand" class="input" required />
          </div>
          <div class="form-field">
            <label for="setCreditCode">统一社会信用代码 (Unified Social Credit Code · 模板 I4)</label>
            <input id="setCreditCode" v-model.trim="settings.credit_code" class="input mono" required />
          </div>
          <div class="form-field">
            <label for="setDescPrefix">Item Description 前缀</label>
            <input id="setDescPrefix" v-model.trim="settings.description_prefix" class="input" required />
            <small>拼接示例：Flexible Garden Hose 50FT</small>
          </div>
          <div class="form-field">
            <label for="setLicenseRate">授权费比例 (License Rate)</label>
            <input
              id="setLicenseRate"
              v-model.trim="settings.license_rate"
              type="text"
              inputmode="decimal"
              class="input mono"
              required
              placeholder="例如：0.275"
            />
            <small>十进制小数（如 0.275 表示 27.5%），无步进限制；修改后服务端自动重算未手动固定授权费的产品，手动固定授权费的行保持不变。</small>
          </div>
          <div class="form-field">
            <label for="setCountryBlock">默认 Country Block</label>
            <input id="setCountryBlock" v-model.trim="settings.default_country_block" class="input" required />
          </div>
          <div class="form-field">
            <label for="setCurrency">币种 (Currency)</label>
            <input id="setCurrency" v-model.trim="settings.currency" class="input mono" required />
          </div>
        </div>
        <div v-if="settingsErr" style="padding: 0 20px 12px;">
          <span class="err-tag">{{ settingsErr }}</span>
        </div>
        <div class="table-toolbar">
          <span class="action-note">保存后不影响历史订单快照，新生成订单及产品价格表立即生效。</span>
          <button type="submit" class="btn btn-primary btn-sm" style="height: 34px; padding: 0 18px;" :disabled="savingSettings">
            {{ savingSettings ? '保存中...' : '保存设置' }}
          </button>
        </div>
      </form>
    </div>
  </section>

  <ProductModal
    v-if="showProductModal"
    :product="editingProduct"
    :accessories="accessories"
    @close="showProductModal = false"
    @saved="onProductSaved"
  />

  <!-- Delete Product Confirmation (Carbon item 7) -->
  <div v-if="confirmDeleteProduct" class="modal-backdrop" @click.self="confirmDeleteProduct = null">
    <div class="modal modal-sm">
      <div class="modal-head">
        <h3>删除产品确认</h3>
        <button type="button" class="modal-close" @click="confirmDeleteProduct = null">×</button>
      </div>
      <div class="modal-body">
        <p style="margin: 0; color: var(--text);">
          确定要删除产品 <strong class="mono">{{ confirmDeleteProduct.sku }}</strong> 吗？历史订单快照不受影响，但新订单将无法再选择该 SKU。
        </p>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn" @click="confirmDeleteProduct = null">取消</button>
        <button type="button" class="btn btn-danger" @click="doDeleteProduct">确认删除</button>
      </div>
    </div>
  </div>

  <!-- Delete Accessory Confirmation (Carbon item 7) -->
  <div v-if="confirmDeleteAccessory" class="modal-backdrop" @click.self="confirmDeleteAccessory = null">
    <div class="modal modal-sm">
      <div class="modal-head">
        <h3>删除配件确认</h3>
        <button type="button" class="modal-close" @click="confirmDeleteAccessory = null">×</button>
      </div>
      <div class="modal-body">
        <p style="margin: 0; color: var(--text);">
          确定要删除配件 <strong class="mono">{{ confirmDeleteAccessory.name }} × {{ confirmDeleteAccessory.qty }}</strong> 吗？
          删除后将改变新生成订单的 Pack Configuration 内容（不影响历史订单快照）。
        </p>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn" @click="confirmDeleteAccessory = null">取消</button>
        <button type="button" class="btn btn-danger" @click="doDeleteAccessory">确认删除</button>
      </div>
    </div>
  </div>
  <div v-if="hoverPic.url" class="pic-hover-pop" :style="hoverPicStyle">
    <img :src="hoverPic.url" alt="图片大图预览" />
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { api, fmtThousands } from '../api.js'
import ProductModal from './ProductModal.vue'

const props = defineProps({
  session: { type: Object, required: true },
  notify: { type: Function, required: true }
})
const emit = defineEmits(['update-session'])

const subTab = ref('products')
const adminPwd = ref('')
const unlockErr = ref('')
const unlocking = ref(false)
const loading = ref(false)

const products = ref([])
const accessories = ref([])
const settings = reactive({
  company_cn: '',
  company_en: '',
  brand: '',
  credit_code: '',
  description_prefix: '',
  license_rate: '',
  default_country_block: '',
  currency: ''
})
const settingsErr = ref('')
const savingSettings = ref(false)

const newAcc = reactive({ name: '', qty: 1 })
const inlineDrafts = reactive({})
const restoringFeeIds = ref(new Set())
const accPicInput = ref(null)
const accPicTarget = ref(null)
const hoverPic = reactive({ url: '', top: 0, left: 0 })
const hoverPicStyle = computed(() => ({
  top: `${hoverPic.top}px`,
  left: `${hoverPic.left}px`
}))
const showProductModal = ref(false)
const editingProduct = ref(null)
const confirmDeleteProduct = ref(null)
const confirmDeleteAccessory = ref(null)

function syncInlineDraft(p) {
  inlineDrafts[p.id] = {
    carton_qty: String(p.carton_qty),
    purchase_rmb: String(p.purchase_rmb),
    purchase_usd: String(p.purchase_usd),
    license_fee_usd: String(p.license_fee_usd),
    feeDirty: false
  }
}

function replaceProductRow(updated) {
  const prev = inlineDrafts[updated.id]
  const keepFee = Boolean(prev && prev.feeDirty)
  const idx = products.value.findIndex((p) => p.id === updated.id)
  if (idx >= 0) products.value[idx] = updated
  syncInlineDraft(updated)
  if (keepFee) {
    inlineDrafts[updated.id].license_fee_usd = prev.license_fee_usd
    inlineDrafts[updated.id].feeDirty = true
  }
}

function getCellPic(prod, accId) {
  return (prod.accessory_pics && prod.accessory_pics[String(accId)]) || ''
}

function distinctAccessoryPics(accId) {
  const seen = new Set()
  const key = String(accId)
  for (const p of products.value) {
    const url = p.accessory_pics && p.accessory_pics[key]
    if (url) seen.add(url)
  }
  return Array.from(seen)
}

function showHoverPic(event, url) {
  if (!url) return
  const rect = event.currentTarget.getBoundingClientRect()
  const size = 228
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

const adminExpiryText = computed(() => {
  if (!props.session.admin_until) return ''
  const d = new Date(props.session.admin_until * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
})

function clearLoadedData() {
  products.value = []
  accessories.value = []
  showProductModal.value = false
  confirmDeleteProduct.value = null
  confirmDeleteAccessory.value = null
}

async function loadAllAdminData() {
  if (!props.session.admin) return
  loading.value = true
  try {
    const [prods, accs, sets] = await Promise.all([
      api.listProducts(),
      api.listAccessories(),
      api.getSettings()
    ])
    const list = Array.isArray(prods) ? prods : []
    list.forEach(syncInlineDraft)
    products.value = list
    accessories.value = Array.isArray(accs) ? accs : []
    Object.assign(settings, sets || {})
  } catch (err) {
    if (err.status !== 403) {
      props.notify(err.detail || '加载价格表数据失败', 'danger')
    }
  } finally {
    loading.value = false
  }
}

watch(
  () => props.session.admin,
  (isAdmin) => {
    if (isAdmin) loadAllAdminData()
    else clearLoadedData()
  },
  { immediate: true }
)

async function handleUnlock() {
  if (!adminPwd.value) {
    unlockErr.value = '请输入管理员密码'
    return
  }
  unlockErr.value = ''
  unlocking.value = true
  try {
    const nextSession = await api.unlockAdmin(adminPwd.value)
    adminPwd.value = ''
    emit('update-session', nextSession)
    props.notify('价格表已解锁（管理员模式）')
  } catch (err) {
    unlockErr.value = err.detail || '管理员密码验证失败'
  } finally {
    unlocking.value = false
  }
}

async function handleLock() {
  try {
    const nextSession = await api.lockAdmin()
    clearLoadedData()
    emit('update-session', nextSession)
    props.notify('价格表已锁定')
  } catch (err) {
    props.notify(err.detail || '锁定失败', 'danger')
  }
}

function openProductModal(prod) {
  editingProduct.value = prod
  showProductModal.value = true
}

async function onProductSaved(sku) {
  showProductModal.value = false
  props.notify(`已保存产品 ${sku}`)
  await loadAllAdminData()
}

async function saveInlineProduct(prod) {
  const d = inlineDrafts[prod.id]
  if (!d) return
  if (
    d.carton_qty === String(prod.carton_qty) &&
    d.purchase_rmb === String(prod.purchase_rmb) &&
    d.purchase_usd === String(prod.purchase_usd)
  ) {
    return
  }
  if (!/^[1-9]\d*$/.test(d.carton_qty)) {
    props.notify('箱规必须为正整数', 'warn')
    syncInlineDraft(prod)
    return
  }
  if (!/^\d+(\.\d+)?$/.test(d.purchase_rmb) || !/^\d+(\.\d+)?$/.test(d.purchase_usd)) {
    props.notify('采购价必须为有效非负数字', 'warn')
    syncInlineDraft(prod)
    return
  }
  try {
    const updated = await api.updateProduct(prod.id, {
      sku: prod.sku,
      color: prod.color,
      size_ft: prod.size_ft,
      carton_qty: Number(d.carton_qty),
      purchase_rmb: d.purchase_rmb,
      purchase_usd: d.purchase_usd,
      accessory_ids: prod.accessory_ids
    })
    replaceProductRow(updated)
    props.notify(`已更新 ${prod.sku}`)
  } catch (err) {
    if (err.status !== 403) props.notify(err.detail || '更新产品失败', 'danger')
    await loadAllAdminData()
  }
}

const feeQueues = new Map()

function enqueueFeeOp(productId, task) {
  const prev = feeQueues.get(productId) || Promise.resolve()
  const run = prev.then(task, task)
  feeQueues.set(productId, run)
  run.finally(() => {
    if (feeQueues.get(productId) === run) feeQueues.delete(productId)
  })
  return run
}

function saveInlineFee(prod) {
  const d = inlineDrafts[prod.id]
  if (!d || !d.feeDirty) return
  const feeValue = d.license_fee_usd
  d.feeDirty = false
  return enqueueFeeOp(prod.id, async () => {
    try {
      const updated = await api.setProductLicenseFee(prod.id, feeValue)
      replaceProductRow(updated)
      props.notify(`已手动设置 ${prod.sku} 授权费`)
    } catch (err) {
      if (err.status !== 403) props.notify(err.detail || '更新授权费失败', 'danger')
      await loadAllAdminData()
    }
  })
}

function restoreLicenseFee(prod) {
  if (!prod.license_fee_manual || restoringFeeIds.value.has(prod.id)) return
  if (inlineDrafts[prod.id]) inlineDrafts[prod.id].feeDirty = false
  const next = new Set(restoringFeeIds.value)
  next.add(prod.id)
  restoringFeeIds.value = next
  return enqueueFeeOp(prod.id, async () => {
    try {
      const updated = await api.setProductLicenseFee(prod.id, null)
      replaceProductRow(updated)
      props.notify(`已恢复 ${prod.sku} 按比例计算授权费`)
    } catch (err) {
      if (err.status !== 403) props.notify(err.detail || '恢复比例失败', 'danger')
      await loadAllAdminData()
    } finally {
      const done = new Set(restoringFeeIds.value)
      done.delete(prod.id)
      restoringFeeIds.value = done
    }
  })
}

function pickAccessoryPic(productId, accessoryId) {
  accPicTarget.value = { productId, accessoryId }
  if (accPicInput.value) accPicInput.value.click()
}

function onAccessoryPicSelected(e) {
  const file = e.target.files && e.target.files[0]
  const target = accPicTarget.value
  if (!file || !target) return
  const reader = new FileReader()
  reader.onload = async () => {
    const dataUrl = String(reader.result || '')
    e.target.value = ''
    try {
      const updated = await api.setProductAccessoryPic(target.productId, target.accessoryId, dataUrl)
      replaceProductRow(updated)
      props.notify('配件图片已更新')
    } catch (err) {
      if (err.status !== 403) props.notify(err.detail || '上传配件图片失败', 'danger')
      await loadAllAdminData()
    }
  }
  reader.readAsDataURL(file)
}

async function clearAccessoryPic(productId, accessoryId) {
  hideHoverPic()
  try {
    const updated = await api.setProductAccessoryPic(productId, accessoryId, null)
    replaceProductRow(updated)
    props.notify('配件图片已清除')
  } catch (err) {
    if (err.status !== 403) props.notify(err.detail || '清除配件图片失败', 'danger')
    await loadAllAdminData()
  }
}

async function toggleProductAccessory(prod, accId, checked) {
  const nextIds = checked
    ? Array.from(new Set([...prod.accessory_ids, accId]))
    : prod.accessory_ids.filter((id) => id !== accId)
  try {
    const updated = await api.updateProduct(prod.id, {
      sku: prod.sku,
      color: prod.color,
      size_ft: prod.size_ft,
      carton_qty: prod.carton_qty,
      purchase_rmb: prod.purchase_rmb,
      purchase_usd: prod.purchase_usd,
      accessory_ids: nextIds
    })
    replaceProductRow(updated)
  } catch (err) {
    if (err.status !== 403) props.notify(err.detail || '更新配件勾选失败', 'danger')
    await loadAllAdminData()
  }
}

async function doDeleteProduct() {
  const target = confirmDeleteProduct.value
  if (!target) return
  try {
    await api.deleteProduct(target.id)
    confirmDeleteProduct.value = null
    props.notify(`已删除产品 ${target.sku}`)
    await loadAllAdminData()
  } catch (err) {
    if (err.status !== 403) props.notify(err.detail || '删除产品失败', 'danger')
  }
}

async function addAccessory() {
  if (!newAcc.name) {
    props.notify('请输入配件英文名称', 'warn')
    return
  }
  try {
    await api.createAccessory({
      name: newAcc.name,
      qty: Number(newAcc.qty) || 1,
      position: accessories.value.length + 1
    })
    newAcc.name = ''
    newAcc.qty = 1
    props.notify('已新增配件')
    await loadAllAdminData()
  } catch (err) {
    if (err.status !== 403) props.notify(err.detail || '新增配件失败', 'danger')
  }
}

async function saveAccessory(acc) {
  if (!acc.name) return
  try {
    await api.updateAccessory(acc.id, {
      name: acc.name,
      qty: Math.max(1, Number(acc.qty) || 1),
      position: acc.position
    })
    props.notify(`已保存配件 ${acc.name}`)
    await loadAllAdminData()
  } catch (err) {
    if (err.status !== 403) props.notify(err.detail || '更新配件失败', 'danger')
    await loadAllAdminData()
  }
}

async function moveAccessory(acc, delta) {
  const targetPos = acc.position + delta
  if (targetPos < 1 || targetPos > accessories.value.length) return
  try {
    await api.updateAccessory(acc.id, {
      name: acc.name,
      qty: acc.qty,
      position: targetPos
    })
    await loadAllAdminData()
  } catch (err) {
    if (err.status !== 403) props.notify(err.detail || '调整顺序失败', 'danger')
  }
}

async function doDeleteAccessory() {
  const target = confirmDeleteAccessory.value
  if (!target) return
  try {
    await api.deleteAccessory(target.id)
    confirmDeleteAccessory.value = null
    props.notify(`已删除配件 ${target.name}`)
    await loadAllAdminData()
  } catch (err) {
    if (err.status !== 403) props.notify(err.detail || '删除配件失败', 'danger')
  }
}

async function saveSettings() {
  settingsErr.value = ''
  if (!/^\d+(\.\d+)?$/.test(settings.license_rate)) {
    settingsErr.value = '授权费比例必须为有效的十进制小数（如 0.275）'
    return
  }
  savingSettings.value = true
  try {
    const updated = await api.updateSettings({ ...settings })
    Object.assign(settings, updated)
    props.notify('表头与参数设置已保存')
    await loadAllAdminData()
  } catch (err) {
    if (err.status !== 403) settingsErr.value = err.detail || '保存设置失败'
  } finally {
    savingSettings.value = false
  }
}
</script>

<style scoped>
.inline-num {
  width: 72px;
  text-align: right;
  padding: 0 6px;
}
.inline-carton {
  width: 54px;
  text-align: center;
}
.fee-cell-box {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
}
.inline-fee-manual {
  border-color: var(--navy-soft);
  background: var(--blue-tint);
}
.fee-meta-row {
  display: flex;
  align-items: center;
  gap: 4px;
  justify-content: flex-end;
}
.fee-manual-tag {
  font-size: 10.5px;
  line-height: 1.2;
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--blue-header);
  color: var(--navy);
  font-weight: 600;
}
.fee-restore-btn {
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--navy-soft);
  font-size: 10.5px;
  line-height: 1.2;
  cursor: pointer;
  text-decoration: underline;
}
.fee-restore-btn:hover:not(:disabled) {
  color: var(--navy-dark);
}
.fee-restore-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.acc-cell-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.acc-pic-wrap {
  position: relative;
  display: inline-flex;
}
.acc-thumb {
  width: 30px;
  height: 30px;
  cursor: pointer;
}
.acc-pic-clear {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 15px;
  height: 15px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--danger-border);
  background: var(--danger-bg);
  color: var(--danger-text);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
.acc-pic-clear:hover {
  background: var(--danger-text);
  color: #FFFFFF;
}
.acc-add-pic {
  height: 20px;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px dashed var(--border-strong);
  background: var(--blue-tint);
  color: var(--navy);
  font-size: 11px;
  cursor: pointer;
}
.acc-add-pic:hover {
  border-color: var(--navy);
  background: var(--blue-header);
}
.acc-pics-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.acc-strip-thumb {
  width: 32px;
  height: 32px;
  cursor: zoom-in;
}
.pic-hover-pop {
  position: fixed;
  z-index: 95;
  width: 228px;
  height: 228px;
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
