<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { fmt } from '../baFormat'
import type { BaSortState, BaTableColumn } from '../baUiTypes'
import BaNote from './BaNote.vue'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRow = Record<string, any>

const props = withDefaults(
  defineProps<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    columns: ReadonlyArray<BaTableColumn<any>>
    rows: readonly AnyRow[]
    pageSize?: number
    query?: string
    sort?: string | BaSortState
    defaultView?: 'card' | 'table'
    isMobile?: boolean
    placeholder?: string
    rowClickable?: boolean
  }>(),
  {
    pageSize: 15,
    placeholder: '搜索 ASIN / SKU / 标题 / 站点',
    rowClickable: false,
  },
)

const emit = defineEmits<{
  rowClick: [row: AnyRow, event: MouseEvent]
  'update:query': [value: string]
}>()

const wrapEl = ref<HTMLDivElement | null>(null)
const searchText = ref(props.query ?? '')
const page = ref(1)
const userChoseView = ref(false)
const viewMode = ref<'card' | 'table'>(props.defaultView ?? (props.isMobile ? 'card' : 'table'))
const sortState = ref<BaSortState | null>(
  typeof props.sort === 'string'
    ? { key: props.sort, dir: 'desc' }
    : props.sort?.key
      ? { key: props.sort.key, dir: props.sort.dir }
      : null,
)
let ro: ResizeObserver | null = null

onMounted(() => {
  const el = wrapEl.value
  if (!el || typeof ResizeObserver === 'undefined') return
  ro = new ResizeObserver((entries) => {
    const w = entries[0]?.contentRect.width ?? el.clientWidth
    if (!props.defaultView && !userChoseView.value && w > 0) {
      viewMode.value = w <= 620 ? 'card' : 'table'
    }
  })
  ro.observe(el)
})

onBeforeUnmount(() => {
  ro?.disconnect()
  ro = null
})

watch(() => props.query, (q) => {
  if (q !== undefined && q !== searchText.value) { searchText.value = q; page.value = 1 }
})
watch(() => props.isMobile, (mobile) => {
  if (!props.defaultView && !userChoseView.value && mobile !== undefined) viewMode.value = mobile ? 'card' : 'table'
})
watch(() => props.rows, () => { page.value = 1 })

const filteredRows = computed<AnyRow[]>(() => {
  const q = searchText.value.trim().toLowerCase()
  let list = props.rows as AnyRow[]
  if (q) {
    list = list.filter((r) =>
      Object.values(r).some((rv) => rv !== null && rv !== undefined && (typeof rv === 'string' || typeof rv === 'number') && String(rv).toLowerCase().includes(q)),
    )
  }
  if (sortState.value?.key) {
    const k = sortState.value.key
    const mul = sortState.value.dir === 'asc' ? 1 : -1
    list = [...list].sort((a, b) => {
      const va = a[k]
      const vb = b[k]
      const na = va === null || va === undefined || Number.isNaN(va)
      const nb = vb === null || vb === undefined || Number.isNaN(vb)
      if (na && nb) return 0
      if (na) return 1
      if (nb) return -1
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mul
      return String(va).localeCompare(String(vb), 'zh-CN') * mul
    })
  }
  return list
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredRows.value.length / props.pageSize)))
const safePage = computed(() => Math.min(page.value, totalPages.value))
const pagedRows = computed(() => {
  const start = (safePage.value - 1) * props.pageSize
  return filteredRows.value.slice(start, start + props.pageSize)
})

function formatCell(col: BaTableColumn<AnyRow>, row: AnyRow): string {
  const raw = row[col.key]
  if (col.format) return col.format(raw, row)
  return raw === null || raw === undefined ? '—' : String(raw)
}
function toggleSort(col: BaTableColumn<AnyRow>): void {
  if (!col.sortable) return
  if (sortState.value?.key === col.key) sortState.value = { key: col.key, dir: sortState.value.dir === 'desc' ? 'asc' : 'desc' }
  else sortState.value = { key: col.key, dir: 'desc' }
  page.value = 1
}
function pickView(mode: 'card' | 'table'): void { userChoseView.value = true; viewMode.value = mode }
function onSearchInput(ev: Event): void {
  searchText.value = (ev.target as HTMLInputElement).value
  page.value = 1
  emit('update:query', searchText.value)
}
</script>

<template>
  <div ref="wrapEl" class="yfn-table-wrap">
    <div class="yfn-table-bar">
      <input
        type="search"
        class="yfn-input yfn-table-search"
        :placeholder="placeholder"
        :value="searchText"
        @input="onSearchInput"
      />
      <div class="yfn-table-ctrls">
        <span class="yfn-note">共 {{ fmt.int(filteredRows.length) }} 条</span>
        <div class="yfn-seg">
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': viewMode === 'card' }" @click="pickView('card')">卡片</button>
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': viewMode === 'table' }" @click="pickView('table')">表格</button>
        </div>
      </div>
    </div>

    <BaNote v-if="pagedRows.length === 0" class="yfn-table-empty" text="当前筛选条件下无匹配数据" />

    <div v-else-if="viewMode === 'card'" class="yfn-mcards">
      <template v-for="(row, rIdx) in pagedRows" :key="rIdx">
        <slot name="card" :row="row" :index="(safePage - 1) * pageSize + rIdx + 1">
          <div
            class="yfn-mcard"
            :class="{ 'is-clickable': rowClickable }"
            @click="rowClickable ? emit('rowClick', row, $event) : undefined"
          >
            <div v-if="columns[0]" class="yfn-mcard-head">
              <div class="yfn-mcard-title">
                <slot name="cell" :col="columns[0]" :row="row" :value="row[columns[0].key]" :formatted="formatCell(columns[0], row)">
                  {{ formatCell(columns[0], row) }}
                </slot>
              </div>
              <div v-if="columns[1]" class="yfn-flags">
                <slot name="cell" :col="columns[1]" :row="row" :value="row[columns[1].key]" :formatted="formatCell(columns[1], row)">
                  {{ formatCell(columns[1], row) }}
                </slot>
              </div>
            </div>
            <div class="yfn-mcard-grid">
              <div v-for="col in columns.slice(2)" :key="col.key" class="yfn-mcard-kv">
                <span class="yfn-mcard-k">{{ col.label }}</span>
                <span class="yfn-mcard-v" :class="{ 'is-wrap': col.wrapCard || typeof row[col.key] !== 'number' }">
                  <slot name="cell" :col="col" :row="row" :value="row[col.key]" :formatted="formatCell(col, row)">
                    {{ formatCell(col, row) }}
                  </slot>
                </span>
              </div>
            </div>
          </div>
        </slot>
      </template>
    </div>

    <div v-else class="yfn-table-scroll">
      <table class="yfn-table">
        <thead>
          <tr>
            <th
              v-for="col in columns"
              :key="col.key"
              :class="[
                col.align === 'right' ? 'is-right' : '',
                col.align === 'center' ? 'is-center' : '',
                col.sortable ? 'is-sortable' : '',
              ]"
              @click="toggleSort(col)"
            >
              {{ col.label }}{{ sortState?.key === col.key ? (sortState.dir === 'asc' ? ' ▲' : ' ▼') : '' }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, rIdx) in pagedRows"
            :key="rIdx"
            :class="{ 'is-clickable': rowClickable }"
            @click="rowClickable ? emit('rowClick', row, $event) : undefined"
          >
            <td
              v-for="col in columns"
              :key="col.key"
              :class="[col.align === 'right' ? 'is-right' : '', col.align === 'center' ? 'is-center' : '']"
            >
              <slot name="cell" :col="col" :row="row" :value="row[col.key]" :formatted="formatCell(col, row)">
                {{ formatCell(col, row) }}
              </slot>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="yfn-pager">
      <span>第 {{ safePage }}/{{ totalPages }} 页</span>
      <div class="yfn-pager-btns">
        <button type="button" class="yfn-btn" :disabled="safePage <= 1" @click="page = Math.max(1, safePage - 1)">上一页</button>
        <button type="button" class="yfn-btn" :disabled="safePage >= totalPages" @click="page = Math.min(totalPages, safePage + 1)">下一页</button>
      </div>
    </div>
  </div>
</template>
