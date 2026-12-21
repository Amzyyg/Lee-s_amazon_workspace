<script setup lang="ts">
// Accessible responsive dialog for active administrator sessions (/api/auth/devices).
// Shows only fields returned by backend/Modules/AdminAuthQueries.cs; revokes only non-current sessions.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { fetchAuthDevices, revokeAuthDevice, type AuthDeviceSession } from '../../api/devices'
import { LOGIN_REQUIRED, toApiError, type ApiError } from '../../api/http'

const props = withDefaults(defineProps<{ open?: boolean }>(), { open: true })
const emit = defineEmits<{ close: [] }>()

const canTeleport = typeof document !== 'undefined' && document.body !== null
const dialogRef = ref<HTMLElement | null>(null)
const devices = ref<AuthDeviceSession[]>([])
const loaded = ref(false)
const loading = ref(false)
const loadError = ref<string | null>(null)
const confirmRevokeId = ref<string | null>(null)
const revokingId = ref<string | null>(null)
const actionError = ref<string | null>(null)
const actionNotice = ref<string | null>(null)

let loadController: AbortController | null = null
let revokeController: AbortController | null = null
let keydownBound = false

const orderedDevices = computed(() => [
  ...devices.value.filter((item) => item.current),
  ...devices.value.filter((item) => !item.current),
])
const otherDevicesCount = computed(() => devices.value.filter((item) => !item.current).length)
const busy = computed(() => loading.value || revokingId.value !== null)

function deviceLabel(item: AuthDeviceSession): string {
  return item.device.trim() || '其他系统 · 其他浏览器'
}

function isMobileDevice(label: string): boolean {
  return /\b(Android|iOS)\b/i.test(label)
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function describeError(error: ApiError): string {
  if (error.kind === 'network') return '无法连接服务器，请检查网络后重试。'
  if (error.kind === 'timeout') return '请求超时，请稍后重试。'
  if (error.kind === 'unavailable') return error.reason || '设备服务暂时不可用，请稍后重试。'
  if (error.kind === 'invalid') return '服务端返回了无法识别的设备数据，请稍后重试。'
  return error.reason || `操作失败${error.status === null ? '' : `（HTTP ${error.status}）`}，请稍后重试。`
}

function abortAll(): void {
  loadController?.abort()
  loadController = null
  revokeController?.abort()
  revokeController = null
}

async function loadDevices(): Promise<void> {
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  loading.value = true
  loadError.value = null
  try {
    const list = await fetchAuthDevices(controller.signal)
    if (loadController !== controller) return
    devices.value = list
    loaded.value = true
    if (confirmRevokeId.value !== null && !list.some((item) => item.id === confirmRevokeId.value && !item.current)) {
      confirmRevokeId.value = null
    }
  } catch (caught: unknown) {
    if (loadController !== controller) return
    const error = toApiError(caught)
    if (error.kind === 'aborted' || error.code === LOGIN_REQUIRED) return
    loadError.value = describeError(error)
  } finally {
    if (loadController === controller) {
      loadController = null
      loading.value = false
    }
  }
}

function askRevoke(item: AuthDeviceSession): void {
  if (item.current || revokingId.value !== null) return
  actionError.value = null
  actionNotice.value = null
  confirmRevokeId.value = item.id
}

function cancelRevoke(): void {
  if (revokingId.value !== null) return
  confirmRevokeId.value = null
}

async function confirmRevoke(item: AuthDeviceSession): Promise<void> {
  if (item.current || revokingId.value !== null) return
  revokeController?.abort()
  const controller = new AbortController()
  revokeController = controller
  revokingId.value = item.id
  actionError.value = null
  actionNotice.value = null
  const label = deviceLabel(item)
  try {
    await revokeAuthDevice(item.id, controller.signal)
    if (revokeController !== controller) return
    confirmRevokeId.value = null
    actionNotice.value = `已撤销设备「${label}」`
    await loadDevices()
  } catch (caught: unknown) {
    if (revokeController !== controller) return
    const error = toApiError(caught)
    if (error.kind === 'aborted' || error.code === LOGIN_REQUIRED) return
    actionError.value = describeError(error)
    if (error.status === 404) {
      confirmRevokeId.value = null
      await loadDevices()
    }
  } finally {
    if (revokeController === controller) {
      revokeController = null
      revokingId.value = null
    }
  }
}

function closePanel(): void {
  emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (!props.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closePanel()
    return
  }
  if (event.key !== 'Tab' || dialogRef.value === null) return
  const focusable = Array.from(
    dialogRef.value.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'),
  )
  if (focusable.length === 0) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  const active = document.activeElement
  if (event.shiftKey && (active === first || active === dialogRef.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

function bindKeydown(active: boolean): void {
  if (typeof document === 'undefined') return
  if (active && !keydownBound) {
    document.addEventListener('keydown', onKeydown)
    keydownBound = true
  } else if (!active && keydownBound) {
    document.removeEventListener('keydown', onKeydown)
    keydownBound = false
  }
}

watch(
  () => props.open,
  (isOpen) => {
    bindKeydown(isOpen)
    if (isOpen) {
      confirmRevokeId.value = null
      actionError.value = null
      actionNotice.value = null
      void nextTick(() => dialogRef.value?.focus?.())
      void loadDevices()
    } else {
      abortAll()
      loading.value = false
      revokingId.value = null
      confirmRevokeId.value = null
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  bindKeydown(false)
  abortAll()
})
</script>

<template>
  <Teleport to="body" :disabled="!canTeleport">
    <div v-if="open" class="dev-backdrop" data-auth="devices-backdrop" @click.self="closePanel">
      <div
        ref="dialogRef"
        class="dev-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dev-dialog-title"
        tabindex="-1"
        data-auth="devices-dialog"
      >
        <header class="dev-head">
          <div class="dev-head__text">
            <h2 id="dev-dialog-title" class="dev-title">
              <span>我的设备</span>
              <span v-if="loaded && devices.length > 0" class="dev-badge" data-auth="devices-count">{{ devices.length }} 台有效</span>
            </h2>
          </div>
          <div class="dev-head__actions">
            <button type="button" class="dev-btn dev-btn--neutral" data-auth="devices-refresh" :disabled="busy" :aria-busy="loading ? 'true' : 'false'" aria-label="刷新设备列表" @click="loadDevices">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
              <span>{{ loading ? '刷新中…' : '刷新' }}</span>
            </button>
            <button type="button" class="dev-close" data-auth="devices-close" aria-label="关闭我的设备" @click="closePanel">×</button>
          </div>
        </header>

        <div class="dev-body" :aria-busy="loading ? 'true' : 'false'">

          <div v-if="actionNotice" class="dev-notice dev-notice--blue" role="status" aria-live="polite" data-auth="devices-status">
            <span>{{ actionNotice }}</span>
          </div>

          <div v-if="actionError" class="dev-notice dev-notice--danger" role="alert" data-auth="devices-action-error">
            <span>{{ actionError }}</span>
          </div>

          <div v-if="loadError && devices.length > 0" class="dev-notice dev-notice--danger" role="alert" data-auth="devices-error">
            <span>{{ loadError }}</span>
            <button type="button" class="dev-btn dev-btn--neutral" :disabled="busy" @click="loadDevices">重试</button>
          </div>

          <div v-if="loading && devices.length === 0" class="dev-skeleton-list" role="status" aria-live="polite" data-auth="devices-loading">
            <p class="dev-loading-text">正在加载已登录设备…</p>
            <div v-for="n in 3" :key="n" class="dev-skeleton-card" aria-hidden="true">
              <div class="dev-skeleton-bar dev-skeleton-bar--title" />
              <div class="dev-skeleton-bar dev-skeleton-bar--meta" />
            </div>
          </div>

          <div v-else-if="loadError && devices.length === 0" class="dev-state-box dev-state-box--error" role="alert" data-auth="devices-error">
            <p class="dev-state-text">{{ loadError }}</p>
            <button type="button" class="dev-btn dev-btn--primary" :disabled="busy" @click="loadDevices">重试</button>
          </div>

          <div v-else-if="loaded && devices.length === 0" class="dev-state-box" data-auth="devices-empty">
            <p class="dev-state-text">暂无已登录设备记录。</p>
          </div>

          <template v-else-if="orderedDevices.length > 0">
            <ul class="dev-list" data-auth="devices-list">
              <li v-for="item in orderedDevices" :key="item.id" class="dev-card" :class="{ 'dev-card--current': item.current }" data-auth="device-item">
                <div class="dev-card__row">
                  <span class="dev-name">
                    <svg v-if="isMobileDevice(deviceLabel(item))" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <rect x="7" y="2" width="10" height="20" rx="2" />
                      <line x1="12" y1="18" x2="12" y2="18.01" />
                    </svg>
                    <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <rect x="2" y="3" width="20" height="14" rx="2" />
                      <line x1="8" y1="21" x2="16" y2="21" />
                      <line x1="12" y1="17" x2="12" y2="21" />
                    </svg>
                    <span>{{ deviceLabel(item) }}</span>
                  </span>
                  <span v-if="item.current" class="dev-badge" data-auth="device-current">当前设备</span>
                  <button
                    v-else
                    type="button"
                    class="dev-btn dev-btn--danger-outline"
                    data-auth="device-revoke"
                    :disabled="revokingId !== null"
                    @click="askRevoke(item)"
                  >
                    {{ revokingId === item.id ? '撤销中…' : '撤销下线' }}
                  </button>
                </div>

                <div class="dev-times">
                  <span>登录时间：<time class="dev-mono" :datetime="item.createdAt">{{ formatDateTime(item.createdAt) }}</time></span>
                  <span>到期时间：<time class="dev-mono" :datetime="item.expiresAt">{{ formatDateTime(item.expiresAt) }}</time></span>
                </div>

                <div v-if="!item.current && confirmRevokeId === item.id" class="dev-confirm" role="region" aria-label="确认撤销设备" data-auth="device-confirm">
                  <span>确定撤销「{{ deviceLabel(item) }}」？撤销后该设备会立即退出登录。</span>
                  <div class="dev-confirm__actions">
                    <button type="button" class="dev-btn dev-btn--neutral" data-auth="device-cancel-revoke" :disabled="revokingId !== null" @click="cancelRevoke">取消</button>
                    <button type="button" class="dev-btn dev-btn--danger-solid" data-auth="device-confirm-revoke" :disabled="revokingId !== null" :aria-busy="revokingId === item.id ? 'true' : 'false'" @click="confirmRevoke(item)">
                      {{ revokingId === item.id ? '撤销中…' : '确认撤销' }}
                    </button>
                  </div>
                </div>
              </li>
            </ul>

            <div v-if="otherDevicesCount === 0" class="dev-state-box" data-auth="devices-empty-others">
              <p class="dev-state-text">暂无其他已登录设备。</p>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.dev-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--yfn-scrim);
}

.dev-dialog {
  display: flex;
  flex-direction: column;
  width: min(640px, 94vw);
  max-height: 86vh;
  background: var(--yfn-surface-overlay);
  border: 1px solid var(--yfn-border);
  border-radius: 10px;
  box-shadow: var(--yfn-shadow-2);
  color: var(--yfn-text-body);
  font-family: var(--yfn-font-sans);
  font-size: var(--yfn-fs-md);
  line-height: 1.45;
  overflow: hidden;
}

.dev-dialog:focus {
  outline: none;
}

.dev-head {
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border);
}

.dev-head__text {
  min-width: 0;
}

.dev-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0;
  font-size: 15px;
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.dev-sub {
  margin: 4px 0 0;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-muted);
}

.dev-head__actions {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

.dev-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-pure);
  color: var(--yfn-text-secondary);
  font: inherit;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.dev-close:hover {
  background: var(--yfn-gray-75);
  border-color: var(--yfn-border-strong);
  color: var(--yfn-text-primary);
}

.dev-close:focus-visible,
.dev-btn:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: 1px;
}

.dev-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 14px 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dev-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--yfn-brand-50);
  border: 1px solid var(--yfn-brand-200);
  color: var(--yfn-brand-700);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
}

.dev-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 11px;
  border-radius: var(--yfn-radius-lg);
  border: 1px solid var(--yfn-border);
  font-size: var(--yfn-fs-base);
}

.dev-notice--amber {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-border);
  color: var(--yfn-warning-600);
}

.dev-notice--blue {
  background: var(--yfn-brand-50);
  border-color: var(--yfn-brand-200);
  color: var(--yfn-brand-700);
}

.dev-notice--danger {
  background: var(--yfn-danger-50);
  border-color: var(--yfn-danger-border);
  color: var(--yfn-danger-600);
}

.dev-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dev-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--yfn-border);
  border-radius: 8px;
  background: var(--yfn-surface-pure);
}

.dev-card--current {
  background: var(--yfn-brand-50);
  border-color: var(--yfn-brand-200);
}

.dev-card__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.dev-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: var(--yfn-fs-lg);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.dev-name svg {
  flex: none;
  color: var(--yfn-brand-600);
}

.dev-times {
  display: flex;
  align-items: center;
  gap: 6px 16px;
  flex-wrap: wrap;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-secondary);
}

.dev-mono {
  font-family: var(--yfn-font-mono);
  font-variant-numeric: tabular-nums;
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.dev-confirm {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: var(--yfn-radius-lg);
  background: var(--yfn-danger-50);
  border: 1px solid var(--yfn-danger-border);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-base);
}

.dev-confirm__actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.dev-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--yfn-radius-md);
  border: 1px solid var(--yfn-border);
  background: var(--yfn-surface-pure);
  color: var(--yfn-text-secondary);
  font: inherit;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.dev-btn:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.dev-btn--neutral:hover:not(:disabled) {
  background: var(--yfn-gray-75);
  border-color: var(--yfn-border-strong);
  color: var(--yfn-text-primary);
}

.dev-btn--tip {
  padding: 2px 8px;
  font-size: var(--yfn-fs-xs);
}

.dev-btn--primary {
  border-color: var(--yfn-primary-fill);
  background: var(--yfn-primary-fill);
  color: var(--yfn-text-inverse);
}

.dev-btn--primary:hover:not(:disabled) {
  border-color: var(--yfn-primary-fill-hover);
  background: var(--yfn-primary-fill-hover);
}

.dev-btn--danger-outline {
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-weight: var(--yfn-fw-bold);
}

.dev-btn--danger-outline:hover:not(:disabled) {
  border-color: var(--yfn-danger-fill);
  background: var(--yfn-danger-fill);
  color: var(--yfn-text-inverse);
}

.dev-btn--danger-solid {
  border-color: var(--yfn-danger-fill);
  background: var(--yfn-danger-fill);
  color: var(--yfn-text-inverse);
  font-weight: var(--yfn-fw-bold);
}

.dev-btn--danger-solid:hover:not(:disabled) {
  border-color: var(--yfn-danger-fill-hover);
  background: var(--yfn-danger-fill-hover);
}

.dev-skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dev-loading-text {
  margin: 0;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-muted);
}

.dev-skeleton-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: 8px;
  background: var(--yfn-surface-pure);
}

.dev-skeleton-bar {
  height: 12px;
  border-radius: 4px;
  background: var(--yfn-skel-base);
}

.dev-skeleton-bar--title {
  width: 42%;
  height: 14px;
}

.dev-skeleton-bar--meta {
  width: 78%;
}

.dev-state-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 20px 14px;
  text-align: center;
  border: 1px dashed var(--yfn-border-strong);
  border-radius: 8px;
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-muted);
}

.dev-state-box--error {
  border-style: solid;
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
}

.dev-state-text {
  margin: 0;
  font-size: var(--yfn-fs-md);
}

@media (max-width: 767px) {
  .dev-backdrop {
    align-items: flex-end;
    padding: 0;
  }

  .dev-dialog {
    width: 100%;
    max-height: 88vh;
    border-radius: 14px 14px 0 0;
    border-bottom: 0;
  }

  .dev-head {
    padding: 12px 14px;
  }

  .dev-body {
    padding: 12px 14px 18px;
  }

  .dev-close {
    min-width: 44px;
    min-height: 44px;
  }

  .dev-btn {
    min-height: 44px;
    padding: 0 12px;
  }

  .dev-confirm__actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
