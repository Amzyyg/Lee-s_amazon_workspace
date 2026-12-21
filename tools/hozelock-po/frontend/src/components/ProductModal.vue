<template>
  <div class="modal-backdrop" @click.self="$emit('close')">
    <div class="modal modal-md">
      <div class="modal-head">
        <h3>{{ product ? `编辑产品 · ${product.sku}` : '新增产品' }}</h3>
        <button type="button" class="modal-close" @click="$emit('close')">×</button>
      </div>
      <form @submit.prevent="onSubmit">
        <div class="modal-body">
          <div class="settings-grid" style="padding: 0;">
            <div class="form-field">
              <label for="prodSku">SKU</label>
              <input id="prodSku" v-model.trim="form.sku" class="input mono" required placeholder="例如：sku001860-1" />
            </div>
            <div class="form-field">
              <label for="prodColor">Color</label>
              <input id="prodColor" v-model.trim="form.color" class="input" required placeholder="例如：Black/Orange" />
            </div>
            <div class="form-field">
              <label for="prodSize">Size (FT)</label>
              <input id="prodSize" v-model.number="form.size_ft" type="number" min="1" step="1" class="input mono" required />
            </div>
            <div class="form-field">
              <label for="prodCartonQty">箱规 (Pcs./Qrt.)</label>
              <input id="prodCartonQty" v-model.number="form.carton_qty" type="number" min="1" step="1" class="input mono" required />
            </div>
            <div class="form-field">
              <label for="prodRmb">采购价 RMB (¥)</label>
              <input id="prodRmb" v-model.trim="form.purchase_rmb" type="text" class="input mono" required placeholder="例如：48.00" />
            </div>
            <div class="form-field">
              <label for="prodUsd">采购价 USD ($)</label>
              <input id="prodUsd" v-model.trim="form.purchase_usd" type="text" class="input mono" required placeholder="例如：6.98" />
            </div>
            <div class="form-field">
              <label>授权费 USD（只读）</label>
              <input :value="product ? product.license_fee_usd : '保存后由服务端计算'" class="input input-readonly mono" readonly />
            </div>
            <div class="form-field">
              <label>总价 USD（只读）</label>
              <input :value="product ? product.total_price_usd : '保存后由服务端计算'" class="input input-readonly mono" readonly />
            </div>
          </div>

          <div style="margin-top: 14px; display: flex; align-items: center; gap: 12px;">
            <div class="thumb-box" style="width: 56px; height: 56px;">
              <img v-if="previewSrc" :src="previewSrc" alt="产品图预览" />
              <span v-else class="thumb-placeholder">无图</span>
            </div>
            <div style="display: flex; flex-direction: column; gap: 6px;">
              <div style="display: flex; gap: 8px; align-items: center;">
                <button type="button" class="btn btn-soft btn-sm" @click="fileInput.click()">上传图片</button>
                <button
                  v-if="previewSrc"
                  type="button"
                  class="btn btn-danger btn-sm"
                  @click="clearPicture"
                >
                  清除图片
                </button>
              </div>
              <span class="action-note">支持常见图片格式，保存后由服务端压缩至长边 800 px。</span>
              <input ref="fileInput" type="file" accept="image/*" style="display: none;" @change="onFileChange" />
            </div>
          </div>

          <div v-if="errMsg" class="err-tag" style="margin-top: 12px; display: block;">{{ errMsg }}</div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" :disabled="saving" @click="$emit('close')">取消</button>
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? '保存中...' : '保存产品' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { api } from '../api.js'

const props = defineProps({
  product: { type: Object, default: null },
  accessories: { type: Array, required: true }
})
const emit = defineEmits(['close', 'saved'])

const fileInput = ref(null)
const saving = ref(false)
const errMsg = ref('')

// picState: 'keep' (omit pic_data_url), 'set' (send data URL), 'clear' (send null)
const picState = ref('keep')
const picDataUrl = ref('')

const form = reactive({
  sku: props.product ? props.product.sku : '',
  color: props.product ? props.product.color : '',
  size_ft: props.product ? props.product.size_ft : 50,
  carton_qty: props.product ? props.product.carton_qty : 16,
  purchase_rmb: props.product ? String(props.product.purchase_rmb) : '',
  purchase_usd: props.product ? String(props.product.purchase_usd) : '',
  accessory_ids: props.product ? [...props.product.accessory_ids] : props.accessories.map((a) => a.id)
})

const previewSrc = computed(() => {
  if (picState.value === 'set') return picDataUrl.value
  if (picState.value === 'clear') return ''
  return props.product && props.product.pic_url ? props.product.pic_url : ''
})

function onFileChange(e) {
  const file = e.target.files && e.target.files[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    picDataUrl.value = String(reader.result || '')
    picState.value = 'set'
    e.target.value = ''
  }
  reader.readAsDataURL(file)
}

function clearPicture() {
  picDataUrl.value = ''
  picState.value = 'clear'
}

async function onSubmit() {
  errMsg.value = ''
  if (!/^\d+(\.\d+)?$/.test(form.purchase_rmb) || !/^\d+(\.\d+)?$/.test(form.purchase_usd)) {
    errMsg.value = '采购价必须为有效非负数字'
    return
  }
  const payload = {
    sku: form.sku,
    color: form.color,
    size_ft: Number(form.size_ft),
    carton_qty: Number(form.carton_qty),
    purchase_rmb: form.purchase_rmb,
    purchase_usd: form.purchase_usd,
    accessory_ids: form.accessory_ids
  }
  if (picState.value === 'set') payload.pic_data_url = picDataUrl.value
  else if (picState.value === 'clear') payload.pic_data_url = null

  saving.value = true
  try {
    if (props.product) {
      await api.updateProduct(props.product.id, payload)
    } else {
      await api.createProduct(payload)
    }
    emit('saved', form.sku)
  } catch (err) {
    errMsg.value = err.detail || '保存产品失败'
  } finally {
    saving.value = false
  }
}
</script>
