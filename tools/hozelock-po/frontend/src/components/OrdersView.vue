<template>
  <section class="card">
    <div class="section-bar">
      <span>订单记录</span>
      <span class="section-bar-sub">
        {{ loading ? '加载中...' : `共 ${orders.length} 条记录 · 每张单保存生成时价格快照` }}
      </span>
    </div>

    <form class="filter-bar" @submit.prevent="loadOrders">
      <div class="filter-item">
        <label for="searchPo">PO No.</label>
        <input id="searchPo" v-model="filters.po_no" class="input" style="width: 160px;" placeholder="如 Y2612-01" />
      </div>
      <div class="filter-item">
        <label for="searchSku">SKU</label>
        <input id="searchSku" v-model="filters.sku" class="input" style="width: 170px;" placeholder="如 sku001860-1" />
      </div>
      <div class="filter-item">
        <label for="searchDateFrom">开始日期</label>
        <input id="searchDateFrom" v-model="filters.date_from" type="date" class="input" style="width: 150px;" />
      </div>
      <div class="filter-item">
        <label for="searchDateTo">结束日期</label>
        <input id="searchDateTo" v-model="filters.date_to" type="date" class="input" style="width: 150px;" />
      </div>
      <div class="filter-item" style="flex-direction: row; gap: 8px; align-items: center;">
        <button type="submit" class="btn btn-primary btn-sm" style="height: 32px; padding: 0 14px;" :disabled="loading">
          查询
        </button>
        <button type="button" class="btn btn-sm" style="height: 32px; padding: 0 12px;" @click="resetFilters">
          重置
        </button>
      </div>
    </form>

    <div class="table-scroll">
      <table class="std-table">
        <thead>
          <tr>
            <th style="width: 120px;">日期</th>
            <th style="width: 130px;">PO No.</th>
            <th>明细数量</th>
            <th style="width: 220px; text-align: right;">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="o in orders" :key="o.id">
            <td class="mono">{{ o.date }}</td>
            <td class="mono" style="font-weight: 700; color: var(--navy);">{{ o.po_no }}</td>
            <td>
              <div class="sku-chips">
                <span v-for="ln in o.lines" :key="ln.sku" class="sku-chip mono">
                  {{ ln.sku }} × {{ fmtThousands(ln.qty) }}
                </span>
                <span class="badge-blue mono">合计 {{ fmtThousands(o.total_qty) }}</span>
              </div>
            </td>
            <td>
              <div class="row-actions">
                <button type="button" class="btn btn-soft btn-sm" @click="openDetail(o.id)">查看</button>
                <button type="button" class="btn btn-sm" @click="downloadXlsx(o.id, o.po_no)">重新导出</button>
                <button type="button" class="btn btn-danger btn-sm" @click="openDelete(o)">删除</button>
              </div>
            </td>
          </tr>
          <tr v-if="!loading && !orders.length">
            <td colspan="4" style="text-align: center; padding: 28px; color: var(--text-muted);">
              暂无符合条件的订单记录
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <!-- Read-Only Full PO Modal -->
  <div v-if="detailOrder" class="modal-backdrop" @click.self="detailOrder = null">
    <div class="modal modal-xl">
      <div class="modal-head">
        <h3>采购订单详情（只读快照）· {{ detailOrder.po_no }}</h3>
        <button type="button" class="modal-close" @click="detailOrder = null">×</button>
      </div>
      <div class="modal-body">
        <div class="po-header-grid" style="margin-bottom: 16px;">
          <div class="po-meta-label">Company (CN)</div>
          <div class="po-meta-val cn-name">{{ detailOrder.company_cn }}</div>
          <div class="po-meta-label">PO No.</div>
          <div class="po-meta-val po-no mono">{{ detailOrder.po_no }}</div>

          <div class="po-meta-label">Company (EN)</div>
          <div class="po-meta-val">{{ detailOrder.company_en }}</div>
          <div class="po-meta-label">Date</div>
          <div class="po-meta-val mono">{{ detailOrder.date }}</div>

          <div class="po-meta-label">Brand</div>
          <div class="po-meta-val">{{ detailOrder.brand }}</div>
          <div class="po-meta-label">Unified Social Credit Code</div>
          <div class="po-meta-val mono">{{ detailOrder.credit_code }}</div>
        </div>

        <div class="table-scroll">
          <table class="po-table">
            <thead>
              <tr>
                <th>Pack<br />Configuration</th>
                <th>CBX-Item No.</th>
                <th>Item Description</th>
                <th>Pcs. /<br />Qrt.</th>
                <th>Assortment<br />Structure</th>
                <th>Sales Type</th>
                <th>Quantity</th>
                <th>Unit<br />Price</th>
                <th>Amount</th>
                <th>No. of<br />Cartons</th>
                <th>Price per<br />Carton</th>
                <th>Instructions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="ln in detailOrder.lines" :key="ln.sku">
                <td class="pack-cell">
                  <div style="font-size: 11.5px; line-height: 1.45; word-break: break-word; color: var(--text-sec);">
                    {{ ln.pack_configuration }}
                  </div>
                </td>
                <td class="mono" style="font-weight: 600;">{{ ln.sku }}</td>
                <td>{{ ln.item_description }}</td>
                <td class="num mono" style="text-align: center;">{{ ln.carton_qty }}</td>
                <td>{{ ln.assortment_structure }}</td>
                <td>{{ ln.sales_type }}</td>
                <td class="num mono">{{ fmtThousands(ln.qty) }}</td>
                <td class="num mono">{{ fmtThousands(ln.unit_price) }}</td>
                <td class="num mono" style="font-weight: 600; color: var(--navy);">{{ fmtThousands(ln.amount) }}</td>
                <td class="num mono">{{ fmtThousands(ln.cartons) }}</td>
                <td class="num mono">{{ fmtThousands(ln.price_per_carton) }}</td>
                <td class="inst-cell">{{ ln.instructions }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="summary-grid" style="margin-top: 14px;">
          <div class="card">
            <div class="section-bar"><span>Quantity Summary</span></div>
            <table class="sum-table">
              <thead>
                <tr>
                  <th>Country Block</th>
                  <th class="num">Quantity</th>
                  <th class="num">No. of Cartons</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="font-weight: 600;">{{ detailOrder.country_block }}</td>
                  <td class="num mono">{{ fmtThousands(detailOrder.total_qty) }}</td>
                  <td class="num mono">{{ fmtThousands(detailOrder.total_cartons) }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="card">
            <div class="section-bar"><span>Style Summary</span></div>
            <table class="sum-table">
              <thead>
                <tr>
                  <th>Style Name</th>
                  <th class="num">Quantity</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="st in detailOrder.style_summary" :key="st.style_name">
                  <td>{{ st.style_name }}</td>
                  <td class="num mono">{{ fmtThousands(st.qty) }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="card">
            <div class="section-bar"><span>Totals</span></div>
            <table class="sum-table">
              <tbody>
                <tr>
                  <td class="label-cell">Total Amount:</td>
                  <td class="num mono total-val">{{ fmtThousands(detailOrder.total_amount) }}</td>
                </tr>
                <tr>
                  <td class="label-cell">Currency:</td>
                  <td class="mono" style="font-weight: 600;">{{ detailOrder.currency }}</td>
                </tr>
                <tr>
                  <td class="label-cell">Total Quantity:</td>
                  <td class="num mono total-val">{{ fmtThousands(detailOrder.total_qty) }}</td>
                </tr>
                <tr>
                  <td class="label-cell">Total No. of Cartons:</td>
                  <td class="num mono total-val">{{ fmtThousands(detailOrder.total_cartons) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-soft" @click="downloadXlsx(detailOrder.id, detailOrder.po_no)">
          重新导出 Excel
        </button>
        <button type="button" class="btn btn-primary" @click="detailOrder = null">关闭</button>
      </div>
    </div>
  </div>

  <!-- Delete Order Dialog (Carbon item 8) -->
  <div v-if="deleteTarget" class="modal-backdrop" @click.self="deleteTarget = null">
    <div class="modal modal-sm">
      <div class="modal-head">
        <h3>删除订单确认</h3>
        <button type="button" class="modal-close" @click="deleteTarget = null">×</button>
      </div>
      <form @submit.prevent="confirmDelete">
        <div class="modal-body">
          <p style="margin: 0 0 12px; color: var(--text);">
            确定要删除订单 <strong class="mono">{{ deleteTarget.po_no }}</strong> 吗？删除后不可恢复。
          </p>
          <template v-if="!session.admin">
            <label class="field-label" for="delAdminPwd">管理员密码</label>
            <input
              id="delAdminPwd"
              v-model="adminPwd"
              type="password"
              class="input"
              style="width: 100%;"
              placeholder="请输入管理员密码"
              autocomplete="off"
              :disabled="deleting"
            />
            <div style="margin-top: 6px; font-size: 11.5px; color: var(--text-sec);">
              验证通过后管理员权限将保持解锁 30 分钟，随后可直接在「价格表」中手动锁定。
            </div>
          </template>
          <div v-if="deleteErr" class="err-tag" style="margin-top: 10px; display: block;">{{ deleteErr }}</div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" :disabled="deleting" @click="deleteTarget = null">取消</button>
          <button type="submit" class="btn btn-danger" :disabled="deleting">
            {{ deleting ? '正在删除...' : '确认删除' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { api, fmtThousands } from '../api.js'

const props = defineProps({
  session: { type: Object, required: true },
  notify: { type: Function, required: true }
})
const emit = defineEmits(['update-session'])

const filters = reactive({ po_no: '', sku: '', date_from: '', date_to: '' })
const orders = ref([])
const loading = ref(false)
const detailOrder = ref(null)
const deleteTarget = ref(null)
const adminPwd = ref('')
const deleteErr = ref('')
const deleting = ref(false)

async function loadOrders() {
  loading.value = true
  try {
    const data = await api.listOrders(filters)
    orders.value = Array.isArray(data) ? data : []
  } catch (err) {
    props.notify(err.detail || '加载订单记录失败', 'danger')
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.po_no = ''
  filters.sku = ''
  filters.date_from = ''
  filters.date_to = ''
  loadOrders()
}

async function openDetail(id) {
  try {
    detailOrder.value = await api.getOrder(id)
  } catch (err) {
    props.notify(err.detail || '获取订单详情失败', 'danger')
  }
}

function downloadXlsx(id, poNo) {
  const a = document.createElement('a')
  a.href = api.orderXlsxUrl(id)
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  props.notify(`正在下载 Hozelock PO ${poNo}.xlsx`)
}

function openDelete(order) {
  deleteTarget.value = order
  adminPwd.value = ''
  deleteErr.value = ''
}

async function confirmDelete() {
  if (!deleteTarget.value) return
  deleteErr.value = ''
  deleting.value = true
  try {
    if (!props.session.admin) {
      if (!adminPwd.value) {
        deleteErr.value = '请输入管理员密码'
        deleting.value = false
        return
      }
      const nextSession = await api.unlockAdmin(adminPwd.value)
      emit('update-session', nextSession)
      props.notify('管理员已解锁（有效期 30 分钟）')
    }
    const targetPo = deleteTarget.value.po_no
    await api.deleteOrder(deleteTarget.value.id)
    deleteTarget.value = null
    props.notify(`已删除订单 ${targetPo}`)
    await loadOrders()
  } catch (err) {
    deleteErr.value = err.detail || '删除订单失败'
  } finally {
    deleting.value = false
  }
}

onMounted(loadOrders)
</script>
